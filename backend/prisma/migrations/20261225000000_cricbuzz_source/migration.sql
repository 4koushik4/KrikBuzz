-- Replace CricketData.org as the real-data source with the normalized Cricbuzz data service.
-- Every match now records its origin (sourceType/sourceMatchId/dataType) and persisted
-- source deliveries carry their own identity, original description and timestamp.

-- Legacy CricketData.org provider rows cannot be represented as Cricbuzz data.
DELETE FROM "matches" WHERE "kind" = 'provider';

-- AlterTable: source identification on matches
ALTER TABLE "matches"
  ADD COLUMN "sourceType" TEXT NOT NULL DEFAULT 'SIMULATOR',
  ADD COLUMN "sourceMatchId" TEXT,
  ADD COLUMN "dataType" TEXT NOT NULL DEFAULT 'DELIVERY',
  ADD COLUMN "providerScorecard" JSONB;

UPDATE "matches" SET "sourceType" = 'SIMULATOR', "dataType" = 'DELIVERY' WHERE "id" = 'demo';

DROP INDEX IF EXISTS "matches_providerId_key";
ALTER TABLE "matches" DROP COLUMN "provider";
ALTER TABLE "matches" DROP COLUMN "providerId";

CREATE UNIQUE INDEX "matches_sourceMatchId_key" ON "matches"("sourceMatchId");
CREATE INDEX "matches_sourceType_idx" ON "matches"("sourceType");

-- AlterTable: delivery provenance on balls
ALTER TABLE "balls"
  ADD COLUMN "sourceRecordKey" TEXT,
  ADD COLUMN "sourceDescription" TEXT,
  ADD COLUMN "sourceTimestamp" TIMESTAMP(3),
  ADD COLUMN "dataType" TEXT NOT NULL DEFAULT 'DELIVERY';

CREATE UNIQUE INDEX "balls_matchId_sourceRecordKey_key" ON "balls"("matchId", "sourceRecordKey");

-- Sync accounting no longer tracks CricketData.org API quota hits.
DELETE FROM "provider_sync_runs" WHERE "provider" = 'cricketdata';
DELETE FROM "provider_status" WHERE "provider" = 'cricketdata';

ALTER TABLE "provider_sync_runs"
  ALTER COLUMN "provider" SET DEFAULT 'cricbuzz',
  DROP COLUMN "hitsToday",
  DROP COLUMN "hitsLimit",
  ADD COLUMN "requestsMade" INTEGER,
  ADD COLUMN "cacheHits" INTEGER,
  ADD COLUMN "deliveriesNew" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "deliveriesSkipped" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "provider_status"
  DROP COLUMN "hitsToday",
  DROP COLUMN "hitsLimit",
  DROP COLUMN "hitsDate",
  DROP COLUMN "quotaExceeded",
  ADD COLUMN "scraperState" TEXT,
  ADD COLUMN "scraperLimitation" TEXT,
  ADD COLUMN "discoveredActive" INTEGER,
  ADD COLUMN "requestsMade" INTEGER,
  ADD COLUMN "cacheHits" INTEGER;
