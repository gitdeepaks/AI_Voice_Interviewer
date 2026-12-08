// Per-user rate limit on the token route (Upstash Redis token bucket): abuse
// protection, short-lived and allowed to be lost. The durable daily quota lives
// in Postgres (lib/sessions.server.ts).
//
// Fails OPEN when Redis is unreachable: the DB quota still caps spend, so a
// Redis outage shouldn't take interviews down. Missing Redis env vars are a
// deploy error and still throw (fail closed).

import "server-only";

import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { serverEnv } from "./env.server";

// 5 tokens per minute, bucket size 5.
const REFILL_PER_INTERVAL = 5;
const INTERVAL = "1 m";
const BUCKET_SIZE = 5;

export type RateLimitResult = { ok: true } | { ok: false; retryAfterSec: number };

let limiter: Ratelimit | undefined;

function getLimiter(): Ratelimit {
  if (!limiter) {
    const env = serverEnv();
    limiter = new Ratelimit({
      redis: new Redis({ url: env.UPSTASH_REDIS_REST_URL, token: env.UPSTASH_REDIS_REST_TOKEN }),
      limiter: Ratelimit.tokenBucket(REFILL_PER_INTERVAL, INTERVAL, BUCKET_SIZE),
      prefix: "ratelimit:conversation-token",
    });
  }
  return limiter;
}

export async function checkTokenRateLimit(userId: string): Promise<RateLimitResult> {
  const rl = getLimiter();
  try {
    const { success, reset } = await rl.limit(userId);
    if (success) return { ok: true };
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((reset - Date.now()) / 1000)) };
  } catch (error) {
    console.error("[rate-limit] Redis unavailable, failing open:", error);
    return { ok: true };
  }
}
