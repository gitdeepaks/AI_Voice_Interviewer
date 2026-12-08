// Interview session lifecycle and the daily quota (the durable business rule).
//
//   reserved --/start--> active --/end--> completed
//      |                    \--stale 15 min--> completed (duration unknown)
//      |--ElevenLabs error or /end before connect--> failed
//      \--not started within 10 min--> expired
//
// `failed` and `expired` don't count toward the quota. A partial unique index
// (see prisma/migrations) allows at most one reserved/active session per user.

import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { db } from "./db.server";

export const DAILY_SESSION_LIMIT = 3;
const QUOTA_WINDOW_MS = 24 * 60 * 60 * 1000; // rolling 24 hours
export const RESERVATION_TTL_MS = 10 * 60 * 1000;
// The agent's max call length is 10 min; 5 more for slow /end calls.
export const ACTIVE_STALE_MS = 15 * 60 * 1000;

export type ReserveResult =
  | { kind: "reserved"; sessionId: string }
  | { kind: "busy" } // a reserved or active session already exists
  | { kind: "quota" }; // daily limit reached

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export async function reserveSession(userId: string, category: string): Promise<ReserveResult> {
  const now = Date.now();
  try {
    return await db().$transaction(async (tx): Promise<ReserveResult> => {
      // Serialize this user's reservations, so two parallel requests can't
      // both pass the count below. Released at commit or rollback.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;

      // Lazy expiry, so a closed tab or an unused token doesn't block the user.
      await tx.interviewSession.updateMany({
        where: { userId, status: "reserved", createdAt: { lt: new Date(now - RESERVATION_TTL_MS) } },
        data: { status: "expired" },
      });
      await tx.interviewSession.updateMany({
        where: { userId, status: "active", startedAt: { lt: new Date(now - ACTIVE_STALE_MS) } },
        data: { status: "completed" },
      });

      const live = await tx.interviewSession.count({
        where: { userId, status: { in: ["reserved", "active"] } },
      });
      if (live > 0) return { kind: "busy" };

      const used = await tx.interviewSession.count({
        where: {
          userId,
          status: { in: ["reserved", "active", "completed"] },
          createdAt: { gte: new Date(now - QUOTA_WINDOW_MS) },
        },
      });
      if (used >= DAILY_SESSION_LIMIT) return { kind: "quota" };

      const session = await tx.interviewSession.create({
        data: { userId, category },
        select: { id: true },
      });
      return { kind: "reserved", sessionId: session.id };
    });
  } catch (error) {
    // Backstop: the partial unique index rejected a second live session.
    if (isUniqueViolation(error)) return { kind: "busy" };
    throw error;
  }
}

// The token couldn't be issued: release the reservation (doesn't count).
export async function markFailed(sessionId: string): Promise<void> {
  await db().interviewSession.updateMany({
    where: { id: sessionId, status: "reserved" },
    data: { status: "failed" },
  });
}

// reserved -> active. Only the owner, only while the reservation is fresh.
export async function markStarted(
  sessionId: string,
  userId: string,
  conversationId: string,
): Promise<boolean> {
  const now = Date.now();
  try {
    const { count } = await db().interviewSession.updateMany({
      where: {
        id: sessionId,
        userId,
        status: "reserved",
        createdAt: { gte: new Date(now - RESERVATION_TTL_MS) },
      },
      data: { status: "active", startedAt: new Date(now), elevenlabsConversationId: conversationId },
    });
    return count === 1;
  } catch (error) {
    // The conversation id already belongs to another session.
    if (isUniqueViolation(error)) return false;
    throw error;
  }
}

export type EndResult = "completed" | "failed" | "not_found";

// active -> completed (with duration), or reserved -> failed when the call
// never connected, so the quota is released at once. Only the owner.
export async function markEnded(sessionId: string, userId: string): Promise<EndResult> {
  const session = await db().interviewSession.findFirst({
    where: { id: sessionId, userId, status: { in: ["reserved", "active"] } },
    select: { status: true, startedAt: true },
  });
  if (!session) return "not_found";

  if (session.status === "reserved") {
    const { count } = await db().interviewSession.updateMany({
      where: { id: sessionId, userId, status: "reserved" },
      data: { status: "failed" },
    });
    return count === 1 ? "failed" : "not_found";
  }

  const endedAt = new Date();
  const durationSec = session.startedAt
    ? Math.max(0, Math.round((endedAt.getTime() - session.startedAt.getTime()) / 1000))
    : null;
  const { count } = await db().interviewSession.updateMany({
    where: { id: sessionId, userId, status: "active" },
    data: { status: "completed", endedAt, durationSec },
  });
  return count === 1 ? "completed" : "not_found";
}
