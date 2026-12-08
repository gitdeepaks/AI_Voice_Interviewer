// Resolves TEST_DATABASE_URL from .env.local and refuses to return it if it
// points at the app's real database: tests and the test migration TRUNCATE
// and rewrite tables.
import { config } from "dotenv";

export function testDatabaseUrl(): string {
  config({ path: ".env.local", quiet: true });
  const testUrl = process.env.TEST_DATABASE_URL?.trim();
  if (!testUrl) {
    throw new Error(
      "TEST_DATABASE_URL is not set. Add a Neon *test branch* URL to .env.local, then run `bun run db:test:migrate`.",
    );
  }
  const real = [process.env.DATABASE_URL, process.env.DIRECT_URL].map((u) => u?.trim());
  if (real.includes(testUrl)) {
    throw new Error("TEST_DATABASE_URL must not equal DATABASE_URL or DIRECT_URL.");
  }
  return testUrl;
}
