
-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('reserved', 'active', 'completed', 'failed', 'expired');

-- CreateTable
CREATE TABLE "interview_sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "status" "SessionStatus" NOT NULL DEFAULT 'reserved',
    "elevenlabsConversationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "durationSec" INTEGER,

    CONSTRAINT "interview_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "interview_sessions_elevenlabsConversationId_key" ON "interview_sessions"("elevenlabsConversationId");

-- CreateIndex
CREATE INDEX "interview_sessions_userId_createdAt_idx" ON "interview_sessions"("userId", "createdAt");


-- Hand-written (Prisma can't express partial indexes): at most one live
-- session per user. Two parallel token requests can't both reserve; the
-- second insert fails with a unique violation (P2002 -> 409).
CREATE UNIQUE INDEX "interview_sessions_one_live_per_user"
    ON "interview_sessions" ("userId")
    WHERE "status" IN ('reserved', 'active');
