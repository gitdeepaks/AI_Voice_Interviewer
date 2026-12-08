// Applies prisma/migrations to the Neon test branch (TEST_DATABASE_URL).
import { testDatabaseUrl } from "../tests/test-db-url";

const proc = Bun.spawn(["bunx", "prisma", "migrate", "deploy"], {
  env: { ...process.env, DIRECT_URL: testDatabaseUrl() },
  stdout: "inherit",
  stderr: "inherit",
});
process.exit(await proc.exited);
