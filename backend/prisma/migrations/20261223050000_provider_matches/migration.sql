-- Provider-synced (CricketData.org) matches alongside the permanent demo match.

-- AlterTable
ALTER TABLE "matches"
  ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'demo',
  ADD COLUMN "provider" TEXT,
  ADD COLUMN "providerId" TEXT,
  ADD COLUMN "competition" TEXT,
  ADD COLUMN "matchType" TEXT,
  ADD COLUMN "startTime" TIMESTAMP(3),
  ADD COLUMN "statusText" TEXT,
  ADD COLUMN "teamAImage" TEXT,
  ADD COLUMN "teamBImage" TEXT,
  ADD COLUMN "providerSnapshot" JSONB,
  ADD COLUMN "lastSyncedAt" TIMESTAMP(3),
  ADD COLUMN "visible" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "provider_updates" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "state" TEXT NOT NULL,
    "statusText" TEXT NOT NULL,
    "scoreline" TEXT NOT NULL,

    CONSTRAINT "provider_updates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_sync_runs" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'cricketdata',
    "trigger" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "durationMs" INTEGER,
    "matchesSeen" INTEGER NOT NULL DEFAULT 0,
    "matchesCreated" INTEGER NOT NULL DEFAULT 0,
    "matchesUpdated" INTEGER NOT NULL DEFAULT 0,
    "hitsToday" INTEGER,
    "hitsLimit" INTEGER,
    "error" TEXT,

    CONSTRAINT "provider_sync_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_status" (
    "provider" TEXT NOT NULL,
    "lastAttemptAt" TIMESTAMP(3),
    "lastSuccessAt" TIMESTAMP(3),
    "lastError" TEXT,
    "lastErrorAt" TIMESTAMP(3),
    "hitsToday" INTEGER,
    "hitsLimit" INTEGER,
    "hitsDate" TEXT,
    "quotaExceeded" BOOLEAN NOT NULL DEFAULT false,
    "lockOwner" TEXT,
    "lockExpiresAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "provider_status_pkey" PRIMARY KEY ("provider")
);

-- CreateIndex
CREATE UNIQUE INDEX "matches_providerId_key" ON "matches"("providerId");
CREATE INDEX "matches_kind_status_idx" ON "matches"("kind", "status");
CREATE INDEX "provider_updates_matchId_at_idx" ON "provider_updates"("matchId", "at");
CREATE INDEX "provider_sync_runs_startedAt_idx" ON "provider_sync_runs"("startedAt");

-- AddForeignKey
ALTER TABLE "provider_updates" ADD CONSTRAINT "provider_updates_matchId_fkey"
  FOREIGN KEY ("matchId") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
