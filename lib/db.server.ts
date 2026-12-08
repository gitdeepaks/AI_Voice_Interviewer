// One PrismaClient per process. Created lazily so importing this module (for
// example during `next build`) doesn't need DATABASE_URL. In dev, the client is
// kept on globalThis so hot reloads don't open a new pool each time.

import "server-only";

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { serverEnv } from "./env.server";

declare global {
  var prismaClient: PrismaClient | undefined;
}

export function db(): PrismaClient {
  globalThis.prismaClient ??= new PrismaClient({
    adapter: new PrismaPg({ connectionString: serverEnv().DATABASE_URL }),
  });
  return globalThis.prismaClient;
}
