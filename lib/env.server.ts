// Server-only environment. Parsed lazily on first use (not at import), so
// `next build` doesn't need the secrets. A missing or malformed var throws an
// EnvError naming the variable, never its value.

import "server-only";

import * as z from "zod";

const ServerEnvSchema = z.object({
  ELEVENLABS_API_KEY: z.string().trim().min(1),
  ELEVENLABS_AGENT_ID: z.string().trim().min(1),
  DATABASE_URL: z.url(),
  UPSTASH_REDIS_REST_URL: z.url(),
  UPSTASH_REDIS_REST_TOKEN: z.string().trim().min(1),
});

export type ServerEnv = z.infer<typeof ServerEnvSchema>;

export class EnvError extends Error {
  override name = "EnvError";
}

let cached: ServerEnv | undefined;

export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = ServerEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((i) => i.path.join(".")))];
    throw new EnvError(`Missing or invalid server env vars: ${names.join(", ")}`);
  }
  cached = parsed.data;
  return cached;
}
