// Preloaded by bun test (bunfig.toml).
import { mock } from "bun:test";
import { testDatabaseUrl } from "./test-db-url";

// "server-only" throws outside Next.js; in tests it's a no-op.
mock.module("server-only", () => ({}));

// Tests run against the Neon test branch, never the app database.
process.env.DATABASE_URL = testDatabaseUrl();

// Fake secrets: fetch and the rate limiter are mocked, so these must never
// reach a real service.
process.env.ELEVENLABS_API_KEY = "test-elevenlabs-key";
process.env.ELEVENLABS_AGENT_ID = "test-agent-id";
process.env.UPSTASH_REDIS_REST_URL = "https://example.invalid";
process.env.UPSTASH_REDIS_REST_TOKEN = "test-upstash-token";
