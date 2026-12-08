// Shared test helpers: a mocked Clerk user, a mocked rate limiter, a mocked
// ElevenLabs fetch, and a clean interview_sessions table.
import { mock, spyOn } from "bun:test";
import type { RateLimitResult } from "../lib/rate-limit.server";

export const auth = { userId: null as string | null };
mock.module("@clerk/nextjs/server", () => ({
  auth: async () => ({ userId: auth.userId }),
}));

export const rateLimit = { result: { ok: true } as RateLimitResult };
mock.module("../lib/rate-limit.server", () => ({
  checkTokenRateLimit: async () => rateLimit.result,
}));

export const fetchMock = spyOn(globalThis, "fetch");

// A fetch stand-in (Bun's fetch type also carries `preconnect`).
export function fakeFetch(handler: () => Promise<Response>): typeof fetch {
  return Object.assign(() => handler(), { preconnect: () => {} });
}

export function elevenLabsReturns(status: number, body: unknown = { token: "el-token" }) {
  fetchMock.mockImplementation(fakeFetch(async () => Response.json(body, { status })));
}

// Imported after the mocks above are registered.
export const { db } = await import("../lib/db.server");

export async function resetDb() {
  await db().$executeRaw`TRUNCATE TABLE interview_sessions`;
}

export function post(url: string, body?: unknown): Request {
  return new Request(`http://localhost${url}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}

export function params(id: string) {
  return { params: Promise.resolve({ id }) };
}
