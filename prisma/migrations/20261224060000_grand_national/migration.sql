-- A second series (the Grand National series) keeps its own record book.
-- Every derived row now names its series; what is stored so far is all of
-- the premier series, so its series is taken from the season it belongs to
-- (or the premier series, for rows that span seasons).

-- DropIndex
DROP INDEX "RecordEntry_recordKey_trackId_layoutId_period_rank_idx";
DROP INDEX "SimRating_subjectType_subjectId_attribute_seasonFrom_key";

-- AlterTable
ALTER TABLE "EntryStat" ADD COLUMN "seriesId" TEXT;
ALTER TABLE "RaceStat" ADD COLUMN "seriesId" TEXT;
ALTER TABLE "EventAggregate" ADD COLUMN "seriesId" TEXT;
ALTER TABLE "RecordEntry" ADD COLUMN "seriesId" TEXT;
ALTER TABLE "SimRating" ADD COLUMN "seriesId" TEXT NOT NULL DEFAULT '';

UPDATE "EntryStat" x SET "seriesId" = s."seriesId" FROM "Season" s WHERE s."id" = x."seasonId";
UPDATE "RaceStat" x SET "seriesId" = s."seriesId" FROM "Season" s WHERE s."id" = x."seasonId";
UPDATE "EventAggregate" SET "seriesId" = (SELECT "id" FROM "Series" WHERE "isPremier" ORDER BY "sortOrder" LIMIT 1);
UPDATE "RecordEntry" SET "seriesId" = (SELECT "id" FROM "Series" WHERE "isPremier" ORDER BY "sortOrder" LIMIT 1);

-- Derived rows left behind by a season or series that no longer exists.
DELETE FROM "EntryStat" WHERE "seriesId" IS NULL;
DELETE FROM "RaceStat" WHERE "seriesId" IS NULL;
DELETE FROM "EventAggregate" WHERE "seriesId" IS NULL;
DELETE FROM "RecordEntry" WHERE "seriesId" IS NULL;
DELETE FROM "StatLine" WHERE "seriesId" NOT IN (SELECT "id" FROM "Series");

ALTER TABLE "EntryStat" ALTER COLUMN "seriesId" SET NOT NULL;
ALTER TABLE "RaceStat" ALTER COLUMN "seriesId" SET NOT NULL;
ALTER TABLE "EventAggregate" ALTER COLUMN "seriesId" SET NOT NULL;
ALTER TABLE "RecordEntry" ALTER COLUMN "seriesId" SET NOT NULL;

-- CreateIndex
CREATE INDEX "RecordEntry_seriesId_recordKey_trackId_layoutId_period_rank_idx" ON "RecordEntry"("seriesId", "recordKey", "trackId", "layoutId", "period", "rank");
CREATE UNIQUE INDEX "SimRating_subjectType_subjectId_attribute_seriesId_seasonFr_key" ON "SimRating"("subjectType", "subjectId", "attribute", "seriesId", "seasonFrom");

-- AddForeignKey
ALTER TABLE "EntryStat" ADD CONSTRAINT "EntryStat_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Series"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RaceStat" ADD CONSTRAINT "RaceStat_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Series"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StatLine" ADD CONSTRAINT "StatLine_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Series"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EventAggregate" ADD CONSTRAINT "EventAggregate_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Series"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RecordEntry" ADD CONSTRAINT "RecordEntry_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Series"("id") ON DELETE CASCADE ON UPDATE CASCADE;
