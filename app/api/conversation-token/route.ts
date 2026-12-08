// POST /api/conversation-token  { category } -> { token, sessionId }
//
// Issues a short-lived ElevenLabs WebRTC token for the private agent. Checks
// run cheapest first and return early, so the paid API is called last:
// auth (401) -> body (400) -> Redis rate limit (429) -> DB quota and
// one-live-session rule (403 / 409) -> ElevenLabs (502 releases the quota).

import { auth } from "@clerk/nextjs/server";
import * as z from "zod";
import { ElevenLabsError, getConversationToken } from "@/lib/elevenlabs.server";
import { jsonError, readJson } from "@/lib/http";
import { CategoryIdSchema } from "@/lib/questions.server";
import { checkTokenRateLimit } from "@/lib/rate-limit.server";
import { DAILY_SESSION_LIMIT, markFailed, reserveSession } from "@/lib/sessions.server";

// Runs on the Node.js runtime (the default). Next 16 rejects an explicit
// `export const runtime` when cacheComponents is on.

const BodySchema = z.strictObject({ category: CategoryIdSchema });

export async function POST(request: Request): Promise<Response> {
  const { userId } = await auth();
  if (!userId) return jsonError(401, "Sign in to start an interview.");

  const body = BodySchema.safeParse(await readJson(request));
  if (!body.success) return jsonError(400, "Send { category } with a known category id.");

  try {
    const limit = await checkTokenRateLimit(userId);
    if (!limit.ok) {
      return jsonError(429, "Too many requests. Try again shortly.", {
        "Retry-After": String(limit.retryAfterSec),
      });
    }

    const reservation = await reserveSession(userId, body.data.category);
    if (reservation.kind === "busy") {
      return jsonError(409, "You already have an interview in progress. End it first.");
    }
    if (reservation.kind === "quota") {
      return jsonError(
        403,
        `Daily limit reached: ${DAILY_SESSION_LIMIT} interviews per 24 hours. Try again later.`,
      );
    }

    let token: string;
    try {
      token = await getConversationToken();
    } catch (error) {
      if (!(error instanceof ElevenLabsError)) throw error;
      console.error("[conversation-token] ElevenLabs failed:", error.message);
      await markFailed(reservation.sessionId).catch((e: unknown) =>
        console.error("[conversation-token] could not release reservation:", e),
      );
      return jsonError(502, "The voice service is unavailable. Try again in a moment.");
    }

    return Response.json(
      { token, sessionId: reservation.sessionId },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[conversation-token] unexpected error:", error);
    return jsonError(500, "Something went wrong. Try again.");
  }
}
