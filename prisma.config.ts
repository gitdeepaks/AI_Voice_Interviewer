// Prisma CLI config. The CLI (migrate, studio) uses Neon's DIRECT connection;
// the app connects through the pooled DATABASE_URL (lib/db.server.ts).
//
// DIRECT_URL is optional here: `prisma generate` (run on postinstall, in CI and
// on Vercel) doesn't need a database. Commands that do will fail with a
// missing-datasource error until it is set.
import { config } from "dotenv";
import { defineConfig } from "prisma/config";

config({ path: ".env.local", quiet: true });

const directUrl = process.env.DIRECT_URL?.trim();

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  ...(directUrl ? { datasource: { url: directUrl } } : {}),
});
