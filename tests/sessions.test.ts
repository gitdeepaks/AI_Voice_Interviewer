import { afterAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { auth, db, params, post, resetDb } from "./helpers";

// These tests hit a real Postgres (the Neon test branch); network round
// trips can push a test past Bun's 5 s default.
setDefaultTimeout(20_000);

const start = await import("../app/api/sessions/[id]/start/route");
const end = await import("../app/api/sessions/[id]/end/route");

const OWNER = "user_owner";
const MINUTE = 60 * 1000;

async function reserved(overrides: { createdAt?: Date } = {}) {
  return db().interviewSession.create({
    data: { userId: OWNER, category: "javascript", ...overrides },
  });
}

function callStart(id: string, body: unknown = { conversationId: `conv_${id}` }) {
  return start.POST(post(`/api/sessions/${id}/start`, body), params(id));
}

function callEnd(id: string) {
  return end.POST(post(`/api/sessions/${id}/end`), params(id));
}

async function status(id: string) {
  return (await db().interviewSession.findUniqueOrThrow({ where: { id } })).status;
}

beforeEach(async () => {
  await resetDb();
  auth.userId = OWNER;
});

afterAll(async () => {
  await db().$disconnect();
});

describe("POST /api/sessions/[id]/start", () => {
  test("signed out -> 401", async () => {
    const s = await reserved();
    auth.userId = null;
    expect((await callStart(s.id)).status).toBe(401);
    expect(await status(s.id)).toBe("reserved");
  });

  test("bad id or body -> 400", async () => {
    const s = await reserved();
    expect((await callStart("not-a-uuid")).status).toBe(400);
    expect((await callStart(s.id, {})).status).toBe(400);
  });

  test("owner, fresh reservation -> active with conversation id", async () => {
    const s = await reserved();
    const res = await callStart(s.id, { conversationId: "conv_123" });
    expect(res.status).toBe(200);
    const row = await db().interviewSession.findUniqueOrThrow({ where: { id: s.id } });
    expect(row.status).toBe("active");
    expect(row.elevenlabsConversationId).toBe("conv_123");
    expect(row.startedAt).toBeInstanceOf(Date);
  });

  test("another user -> 404, session unchanged", async () => {
    const s = await reserved();
    auth.userId = "user_intruder";
    expect((await callStart(s.id)).status).toBe(404);
    expect(await status(s.id)).toBe("reserved");
  });

  test("already active, or reservation older than 10 min -> 404", async () => {
    const s = await reserved();
    expect((await callStart(s.id)).status).toBe(200);
    expect((await callStart(s.id)).status).toBe(404);

    await resetDb();
    const old = await reserved({ createdAt: new Date(Date.now() - 11 * MINUTE) });
    expect((await callStart(old.id)).status).toBe(404);
  });
});

describe("POST /api/sessions/[id]/end", () => {
  test("active -> completed with duration", async () => {
    const s = await db().interviewSession.create({
      data: {
        userId: OWNER,
        category: "javascript",
        status: "active",
        startedAt: new Date(Date.now() - 90 * 1000),
      },
    });
    const res = await callEnd(s.id);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "completed" });
    const row = await db().interviewSession.findUniqueOrThrow({ where: { id: s.id } });
    expect(row.status).toBe("completed");
    expect(row.endedAt).toBeInstanceOf(Date);
    expect(row.durationSec).toBeGreaterThanOrEqual(89);
    expect(row.durationSec).toBeLessThanOrEqual(95);
  });

  test("reserved (never connected) -> failed", async () => {
    const s = await reserved();
    const res = await callEnd(s.id);
    expect(await res.json()).toEqual({ status: "failed" });
    expect(await status(s.id)).toBe("failed");
  });

  test("another user -> 404; second /end -> 404", async () => {
    const s = await reserved();
    expect((await callStart(s.id)).status).toBe(200);
    auth.userId = "user_intruder";
    expect((await callEnd(s.id)).status).toBe(404);
    expect(await status(s.id)).toBe("active");
    auth.userId = OWNER;
    expect((await callEnd(s.id)).status).toBe(200);
    expect((await callEnd(s.id)).status).toBe(404);
  });

  test("signed out -> 401", async () => {
    const s = await reserved();
    auth.userId = null;
    expect((await callEnd(s.id)).status).toBe(401);
  });
});
