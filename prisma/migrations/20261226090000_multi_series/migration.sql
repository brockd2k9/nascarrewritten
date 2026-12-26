-- Multi-series support (Cup and Grand National), real-life reference data, content backups.
-- CreateEnum
CREATE TYPE "HistoricalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- DropIndex
DROP INDEX "RecordEntry_recordKey_trackId_layoutId_period_rank_idx";

-- AlterTable
ALTER TABLE "EventAggregate" ADD COLUMN     "seriesId" TEXT;
-- Every row written before this migration belongs to the premier series.
UPDATE "EventAggregate" SET "seriesId" = (SELECT "id" FROM "Series" WHERE "isPremier" ORDER BY "sortOrder" ASC LIMIT 1);
DELETE FROM "EventAggregate" WHERE "seriesId" IS NULL;
ALTER TABLE "EventAggregate" ALTER COLUMN "seriesId" SET NOT NULL;

-- AlterTable
ALTER TABLE "Race" ADD COLUMN     "weekendId" TEXT;

-- AlterTable
ALTER TABLE "RecordEntry" ADD COLUMN     "seriesId" TEXT;
-- Every row written before this migration belongs to the premier series.
UPDATE "RecordEntry" SET "seriesId" = (SELECT "id" FROM "Series" WHERE "isPremier" ORDER BY "sortOrder" ASC LIMIT 1);
DELETE FROM "RecordEntry" WHERE "seriesId" IS NULL;
ALTER TABLE "RecordEntry" ALTER COLUMN "seriesId" SET NOT NULL;

-- CreateTable
CREATE TABLE "RaceWeekend" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "trackId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RaceWeekend_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HistoricalStatLine" (
    "id" TEXT NOT NULL,
    "personId" TEXT,
    "driverName" TEXT NOT NULL,
    "seriesId" TEXT,
    "seriesLabel" TEXT NOT NULL,
    "year" INTEGER,
    "starts" INTEGER,
    "wins" INTEGER,
    "poles" INTEGER,
    "top5" INTEGER,
    "top10" INTEGER,
    "lapsLed" INTEGER,
    "dnf" INTEGER,
    "championships" INTEGER,
    "finalPosition" INTEGER,
    "points" INTEGER,
    "team" TEXT,
    "carNumber" TEXT,
    "manufacturer" TEXT,
    "sourceTitle" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "confidence" "ResearchConfidence" NOT NULL,
    "completeFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notes" TEXT,
    "lastVerifiedAt" DATE,
    "status" "HistoricalStatus" NOT NULL DEFAULT 'PENDING',
    "approvedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "importId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HistoricalStatLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HistoricalImport" (
    "id" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "report" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PREVIEWED',
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "changeSetId" TEXT,

    CONSTRAINT "HistoricalImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentBackup" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT,
    "batch" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedById" TEXT,
    "changeSetId" TEXT,
    "restoredAt" TIMESTAMP(3),

    CONSTRAINT "ContentBackup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RaceWeekend_slug_key" ON "RaceWeekend"("slug");

-- CreateIndex
CREATE INDEX "RaceWeekend_trackId_startDate_idx" ON "RaceWeekend"("trackId", "startDate");

-- CreateIndex
CREATE INDEX "HistoricalStatLine_personId_seriesId_year_idx" ON "HistoricalStatLine"("personId", "seriesId", "year");

-- CreateIndex
CREATE INDEX "HistoricalStatLine_status_idx" ON "HistoricalStatLine"("status");

-- CreateIndex
CREATE INDEX "ContentBackup_batch_idx" ON "ContentBackup"("batch");

-- CreateIndex
CREATE INDEX "Race_weekendId_idx" ON "Race"("weekendId");

-- CreateIndex
CREATE INDEX "RecordEntry_seriesId_recordKey_trackId_layoutId_period_rank_idx" ON "RecordEntry"("seriesId", "recordKey", "trackId", "layoutId", "period", "rank");

-- AddForeignKey
ALTER TABLE "RaceWeekend" ADD CONSTRAINT "RaceWeekend_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Race" ADD CONSTRAINT "Race_weekendId_fkey" FOREIGN KEY ("weekendId") REFERENCES "RaceWeekend"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HistoricalStatLine" ADD CONSTRAINT "HistoricalStatLine_importId_fkey" FOREIGN KEY ("importId") REFERENCES "HistoricalImport"("id") ON DELETE SET NULL ON UPDATE CASCADE;

