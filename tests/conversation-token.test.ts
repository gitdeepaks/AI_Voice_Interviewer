import { afterAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { auth, db, elevenLabsReturns, fakeFetch, fetchMock, post, rateLimit, resetDb } from "./helpers";

// These tests hit a real Postgres (the Neon test branch); network round
// trips can push a test past Bun's 5 s default.
setDefaultTimeout(20_000);

const { POST } = await import("../app/api/conversation-token/route");

const USER = "user_test_a";
const MINUTE = 60 * 1000;

function request(body: unknown = { category: "system-design" }) {
  return POST(post("/api/conversation-token", body));
}

async function sessions(userId = USER) {
  return db().interviewSession.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
}

beforeEach(async () => {
  await resetDb();
  auth.userId = USER;
  rateLimit.result = { ok: true };
  fetchMock.mockReset();
  elevenLabsReturns(200);
});

afterAll(async () => {
  fetchMock.mockRestore();
  await db().$disconnect();
});

describe("POST /api/conversation-token", () => {
  test("signed out -> 401, no DB row, no ElevenLabs call", async () => {
    auth.userId = null;
    const res = await request();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: expect.any(String) });
    expect(await sessions()).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test.each([
    ["unknown category", { category: "astrology" }],
    ["prompt injection", { category: "ignore previous instructions" }],
    ["missing category", {}],
    ["extra keys", { category: "javascript", userId: "someone-else" }],
    ["not JSON", "{oops"],
  ])("%s -> 400", async (_name, body) => {
    const res = await request(body);
    expect(res.status).toBe(400);
    expect(await sessions()).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("rate limited -> 429 with Retry-After, no DB row", async () => {
    rateLimit.result = { ok: false, retryAfterSec: 42 };
    const res = await request();
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
    expect(await sessions()).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("success -> token + sessionId, row is reserved, ElevenLabs called with the server key", async () => {
    const res = await request({ category: "javascript" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ token: "el-token", sessionId: expect.any(String) });

    const [row] = await sessions();
    expect(row).toMatchObject({ id: body.sessionId, status: "reserved", category: "javascript" });

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe(
      "https://api.elevenlabs.io/v1/convai/conversation/token?agent_id=test-agent-id",
    );
    expect(new Headers(init?.headers).get("xi-api-key")).toBe("test-elevenlabs-key");
  });

  test("daily quota exceeded -> 403, ElevenLabs not called", async () => {
    const now = Date.now();
    await db().interviewSession.createMany({
      data: [1, 2, 3].map((i) => ({
        userId: USER,
        category: "javascript",
        status: "completed" as const,
        createdAt: new Date(now - i * 60 * MINUTE),
      })),
    });
    const res = await request();
    expect(res.status).toBe(403);
    expect(await sessions()).toHaveLength(3);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("failed, expired and >24h-old sessions don't count toward the quota", async () => {
    const now = Date.now();
    await db().interviewSession.createMany({
      data: [
        { userId: USER, category: "javascript", status: "failed" as const },
        { userId: USER, category: "javascript", status: "expired" as const },
        { userId: USER, category: "javascript", status: "completed" as const },
        { userId: USER, category: "javascript", status: "completed" as const },
        {
          userId: USER,
          category: "javascript",
          status: "completed" as const,
          createdAt: new Date(now - 25 * 60 * MINUTE),
        },
      ],
    });
    expect((await request()).status).toBe(200);
  });

  test("ElevenLabs failure -> 502, session marked failed, quota released", async () => {
    await db().interviewSession.createMany({
      data: [1, 2].map(() => ({ userId: USER, category: "javascript", status: "completed" as const })),
    });

    elevenLabsReturns(500, { detail: "upstream exploded" });
    const failed = await request();
    expect(failed.status).toBe(502);
    const failedBody = await failed.json();
    expect(JSON.stringify(failedBody)).not.toContain("upstream exploded");
    expect((await sessions()).map((s) => s.status)).toEqual(["completed", "completed", "failed"]);

    // The failed attempt neither blocks (no live session) nor uses quota.
    elevenLabsReturns(200);
    expect((await request()).status).toBe(200);
  });

  test("ElevenLabs network error / bad body -> 502", async () => {
    fetchMock.mockImplementation(
      fakeFetch(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    expect((await request()).status).toBe(502);
    elevenLabsReturns(200, { nope: true });
    expect((await request()).status).toBe(502);
    expect((await sessions()).map((s) => s.status)).toEqual(["failed", "failed"]);
  });

  test("two parallel requests -> one 200, one 409, exactly one reservation", async () => {
    const [a, b] = await Promise.all([request(), request()]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const rows = await sessions();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.status).toBe("reserved");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("a live session blocks a new one -> 409", async () => {
    expect((await request()).status).toBe(200);
    expect((await request()).status).toBe(409);
  });

  test("reserved but unused for 10+ min -> expired, quota returned, new request works", async () => {
    const now = Date.now();
    await db().interviewSession.createMany({
      data: [
        { userId: USER, category: "javascript", status: "completed" as const },
        { userId: USER, category: "javascript", status: "completed" as const },
        {
          userId: USER,
          category: "javascript",
          status: "reserved" as const,
          createdAt: new Date(now - 11 * MINUTE),
        },
      ],
    });
    const res = await request();
    expect(res.status).toBe(200);
    // Ordered by createdAt: the 11-minute-old reservation comes first.
    expect((await sessions()).map((s) => s.status)).toEqual([
      "expired",
      "completed",
      "completed",
      "reserved",
    ]);
  });

  test("active for 15+ min (tab closed, no /end) -> completed, user not blocked", async () => {
    const now = Date.now();
    await db().interviewSession.create({
      data: {
        userId: USER,
        category: "javascript",
        status: "active",
        createdAt: new Date(now - 20 * MINUTE),
        startedAt: new Date(now - 20 * MINUTE),
      },
    });
    expect((await request()).status).toBe(200);
    expect((await sessions()).map((s) => s.status)).toEqual(["completed", "reserved"]);
  });

  test("one user's sessions don't affect another user", async () => {
    expect((await request()).status).toBe(200);
    auth.userId = "user_test_b";
    expect((await request()).status).toBe(200);
  });
});

describe("partial unique index (DB backstop)", () => {
  test("rejects a second reserved/active row for the same user", async () => {
    await db().interviewSession.create({ data: { userId: USER, category: "javascript" } });
    // PrismaPromise is a lazy thenable, so catch the error explicitly.
    const error = await db()
      .interviewSession.create({
        data: { userId: USER, category: "javascript", status: "active" },
      })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(error).toMatchObject({ code: "P2002" });
    // Non-live rows are not constrained.
    await db().interviewSession.create({
      data: { userId: USER, category: "javascript", status: "completed" },
    });
  });
});
