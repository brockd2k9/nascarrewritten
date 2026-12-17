-- CreateEnum
CREATE TYPE "ResultsState" AS ENUM ('NOT_ENTERED', 'DRAFT', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "WeatherOutcome" AS ENUM ('AS_SCHEDULED', 'DELAYED', 'SHORTENED', 'DELAYED_AND_SHORTENED', 'POSTPONED', 'CANCELLED', 'OTHER');

-- CreateEnum
CREATE TYPE "DataStatus" AS ENUM ('VERIFIED', 'PROVISIONAL', 'INCOMPLETE', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "DataCategory" AS ENUM ('RESULTS', 'QUALIFYING', 'LAPS_LED', 'CAUTIONS', 'RED_FLAGS', 'WEATHER', 'FASTEST_LAP', 'PRIZE_MONEY');

-- CreateEnum
CREATE TYPE "StatScope" AS ENUM ('CAREER', 'SEASON', 'TRACK');

-- CreateEnum
CREATE TYPE "StatSubject" AS ENUM ('DRIVER', 'TEAM', 'MANUFACTURER', 'OWNER_CAR');

-- CreateEnum
CREATE TYPE "StatsRunStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "EntryOutcome" ADD VALUE 'FINISHED';
ALTER TYPE "EntryOutcome" ADD VALUE 'DNF';

-- AlterEnum
ALTER TYPE "PointsRuleKind" ADD VALUE 'COMPOSITE';

-- AlterTable
ALTER TABLE "Race" ADD COLUMN     "countsForStats" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "fastestLapEntryId" TEXT,
ADD COLUMN     "fastestLapNumber" INTEGER,
ADD COLUMN     "fastestLapSpeedMph" DECIMAL(7,3),
ADD COLUMN     "fastestLapTimeSec" DECIMAL(8,3),
ADD COLUMN     "marginLaps" INTEGER,
ADD COLUMN     "marginSeconds" DECIMAL(8,3),
ADD COLUMN     "originalDate" DATE,
ADD COLUMN     "poleEntryId" TEXT,
ADD COLUMN     "poleNotAwarded" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "rain" BOOLEAN,
ADD COLUMN     "resultsPublishedAt" TIMESTAMP(3),
ADD COLUMN     "resultsState" "ResultsState" NOT NULL DEFAULT 'NOT_ENTERED',
ADD COLUMN     "temperatureF" INTEGER,
ADD COLUMN     "trackConditions" TEXT,
ADD COLUMN     "weatherDelayCount" INTEGER,
ADD COLUMN     "weatherDelayMinutes" INTEGER,
ADD COLUMN     "weatherNotes" TEXT,
ADD COLUMN     "weatherOutcome" "WeatherOutcome";

-- AlterTable
ALTER TABLE "RaceEntry" ADD COLUMN     "pointsEligible" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "WeatherDelay" (
    "id" TEXT NOT NULL,
    "raceId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "lap" INTEGER,
    "durationMinutes" INTEGER,
    "startedAt" TIMESTAMP(3),
    "resumedAt" TIMESTAMP(3),
    "reason" TEXT,
    "notes" TEXT,

    CONSTRAINT "WeatherDelay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Caution" (
    "id" TEXT NOT NULL,
    "raceId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "startLap" INTEGER,
    "greenLap" INTEGER,
    "laps" INTEGER,
    "reason" TEXT,
    "notes" TEXT,

    CONSTRAINT "Caution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CautionDriver" (
    "cautionId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,

    CONSTRAINT "CautionDriver_pkey" PRIMARY KEY ("cautionId","personId")
);

-- CreateTable
CREATE TABLE "RedFlag" (
    "id" TEXT NOT NULL,
    "raceId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "lap" INTEGER,
    "reason" TEXT,
    "durationMinutes" INTEGER,
    "startedAt" TIMESTAMP(3),
    "resumedAt" TIMESTAMP(3),
    "notes" TEXT,

    CONSTRAINT "RedFlag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadSegment" (
    "id" TEXT NOT NULL,
    "raceId" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "fromLap" INTEGER NOT NULL,
    "toLap" INTEGER NOT NULL,

    CONSTRAINT "LeadSegment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RaceDataStatus" (
    "raceId" TEXT NOT NULL,
    "category" "DataCategory" NOT NULL,
    "status" "DataStatus" NOT NULL,
    "notes" TEXT,

    CONSTRAINT "RaceDataStatus_pkey" PRIMARY KEY ("raceId","category")
);

-- CreateTable
CREATE TABLE "EntryStat" (
    "entryId" TEXT NOT NULL,
    "raceId" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "driverId" TEXT,
    "teamId" TEXT,
    "carNumber" TEXT,
    "manufacturerId" TEXT,
    "trackId" TEXT NOT NULL,
    "layoutId" TEXT,
    "isStart" BOOLEAN NOT NULL,
    "isWin" BOOLEAN NOT NULL,
    "isPole" BOOLEAN NOT NULL,
    "isTop5" BOOLEAN NOT NULL,
    "isTop10" BOOLEAN NOT NULL,
    "isDnf" BOOLEAN NOT NULL,
    "isDq" BOOLEAN NOT NULL,
    "countsForStats" BOOLEAN NOT NULL,
    "driverPoints" DECIMAL(9,2),
    "ownerPoints" DECIMAL(9,2),
    "pointsDetail" JSONB,

    CONSTRAINT "EntryStat_pkey" PRIMARY KEY ("entryId")
);

-- CreateTable
CREATE TABLE "RaceStat" (
    "raceId" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "trackId" TEXT NOT NULL,
    "layoutId" TEXT,
    "winnerEntryId" TEXT,
    "poleEntryId" TEXT,
    "starters" INTEGER NOT NULL,
    "cautions" INTEGER,
    "cautionLaps" INTEGER,
    "redFlags" INTEGER,
    "redFlagMinutes" INTEGER,
    "leaders" INTEGER,
    "leadChanges" INTEGER,
    "weatherDelays" INTEGER,
    "weatherMinutes" INTEGER,
    "isDelayed" BOOLEAN,
    "isShortened" BOOLEAN,
    "isPostponed" BOOLEAN,
    "isCancelled" BOOLEAN,
    "completeness" JSONB NOT NULL,
    "issues" JSONB NOT NULL,

    CONSTRAINT "RaceStat_pkey" PRIMARY KEY ("raceId")
);

-- CreateTable
CREATE TABLE "StatLine" (
    "key" TEXT NOT NULL,
    "scope" "StatScope" NOT NULL,
    "subjectType" "StatSubject" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "seriesId" TEXT NOT NULL,
    "seasonId" TEXT,
    "trackId" TEXT,
    "entries" INTEGER NOT NULL,
    "starts" INTEGER NOT NULL,
    "wins" INTEGER NOT NULL,
    "poles" INTEGER NOT NULL,
    "top5" INTEGER NOT NULL,
    "top10" INTEGER NOT NULL,
    "dnf" INTEGER NOT NULL,
    "dq" INTEGER NOT NULL,
    "dnq" INTEGER NOT NULL,
    "finishesKnown" INTEGER NOT NULL,
    "avgFinish" DECIMAL(6,2),
    "startsKnown" INTEGER NOT NULL,
    "avgStart" DECIMAL(6,2),
    "bestFinish" INTEGER,
    "lapsCompleted" INTEGER NOT NULL,
    "lapsCompletedKnown" INTEGER NOT NULL,
    "lapsLed" INTEGER NOT NULL,
    "lapsLedKnown" INTEGER NOT NULL,
    "racesLed" INTEGER NOT NULL,
    "prizeMoney" DECIMAL(14,2),
    "prizeMoneyKnown" INTEGER NOT NULL,
    "winPct" DECIMAL(6,2),
    "top5Pct" DECIMAL(6,2),
    "top10Pct" DECIMAL(6,2),
    "dnfPct" DECIMAL(6,2),
    "points" DECIMAL(10,2),
    "finalPosition" INTEGER,
    "behindLeader" DECIMAL(10,2),
    "championships" INTEGER NOT NULL,
    "winsFromPole" INTEGER NOT NULL,
    "winsOutsideTop10" INTEGER NOT NULL,
    "fastestLaps" INTEGER NOT NULL,
    "shortenedWins" INTEGER NOT NULL,
    "delayedWins" INTEGER NOT NULL,
    "longestWinStreak" INTEGER NOT NULL,
    "longestTop5Streak" INTEGER NOT NULL,
    "longestTop10Streak" INTEGER NOT NULL,
    "longestStartStreak" INTEGER NOT NULL,
    "winningSeasonStreak" INTEGER NOT NULL,
    "bestQualifyingSpeed" DECIMAL(7,3),
    "fastestRaceLapSpeed" DECIMAL(7,3),
    "extra" JSONB NOT NULL,

    CONSTRAINT "StatLine_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "StandingsRow" (
    "id" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "championship" "Championship" NOT NULL,
    "round" INTEGER NOT NULL,
    "raceId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "subjectKey" TEXT NOT NULL,
    "driverId" TEXT,
    "teamId" TEXT,
    "carNumber" TEXT,
    "points" DECIMAL(10,2) NOT NULL,
    "unknownPointsRaces" INTEGER NOT NULL,
    "starts" INTEGER NOT NULL,
    "wins" INTEGER NOT NULL,
    "poles" INTEGER NOT NULL,
    "top5" INTEGER NOT NULL,
    "top10" INTEGER NOT NULL,
    "dnf" INTEGER NOT NULL,
    "lapsLed" INTEGER NOT NULL,
    "behind" DECIMAL(10,2) NOT NULL,
    "change" INTEGER,
    "tied" BOOLEAN NOT NULL,
    "isFinal" BOOLEAN NOT NULL,
    "tiebreak" TEXT,

    CONSTRAINT "StandingsRow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventAggregate" (
    "key" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "scopeId" TEXT,
    "races" INTEGER NOT NULL,
    "delayed" INTEGER NOT NULL,
    "shortened" INTEGER NOT NULL,
    "postponed" INTEGER NOT NULL,
    "cancelled" INTEGER NOT NULL,
    "weatherKnown" INTEGER NOT NULL,
    "cautions" INTEGER NOT NULL,
    "cautionsKnown" INTEGER NOT NULL,
    "cautionLaps" INTEGER NOT NULL,
    "cautionLapsKnown" INTEGER NOT NULL,
    "redFlags" INTEGER NOT NULL,
    "redFlagsKnown" INTEGER NOT NULL,
    "redFlagMinutes" INTEGER NOT NULL,
    "redFlagMinutesKnown" INTEGER NOT NULL,
    "leadChanges" INTEGER NOT NULL,
    "leadChangesKnown" INTEGER NOT NULL,
    "extra" JSONB NOT NULL,

    CONSTRAINT "EventAggregate_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "RecordEntry" (
    "id" TEXT NOT NULL,
    "recordKey" TEXT NOT NULL,
    "period" TEXT NOT NULL DEFAULT 'ALL',
    "trackId" TEXT,
    "layoutId" TEXT,
    "rank" INTEGER NOT NULL,
    "value" DECIMAL(14,3) NOT NULL,
    "display" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "seasonId" TEXT,
    "raceId" TEXT,
    "detail" JSONB,

    CONSTRAINT "RecordEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StatsRun" (
    "id" TEXT NOT NULL,
    "status" "StatsRunStatus" NOT NULL,
    "trigger" TEXT NOT NULL,
    "engineVersion" TEXT NOT NULL,
    "inputChecksum" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "summary" JSONB,
    "error" TEXT,

    CONSTRAINT "StatsRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WeatherDelay_raceId_sequence_key" ON "WeatherDelay"("raceId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "Caution_raceId_number_key" ON "Caution"("raceId", "number");

-- CreateIndex
CREATE INDEX "CautionDriver_personId_idx" ON "CautionDriver"("personId");

-- CreateIndex
CREATE UNIQUE INDEX "RedFlag_raceId_number_key" ON "RedFlag"("raceId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "LeadSegment_raceId_fromLap_key" ON "LeadSegment"("raceId", "fromLap");

-- CreateIndex
CREATE INDEX "EntryStat_raceId_idx" ON "EntryStat"("raceId");

-- CreateIndex
CREATE INDEX "EntryStat_driverId_idx" ON "EntryStat"("driverId");

-- CreateIndex
CREATE INDEX "EntryStat_seasonId_idx" ON "EntryStat"("seasonId");

-- CreateIndex
CREATE INDEX "RaceStat_seasonId_idx" ON "RaceStat"("seasonId");

-- CreateIndex
CREATE INDEX "RaceStat_trackId_idx" ON "RaceStat"("trackId");

-- CreateIndex
CREATE INDEX "StatLine_scope_subjectType_subjectId_idx" ON "StatLine"("scope", "subjectType", "subjectId");

-- CreateIndex
CREATE INDEX "StatLine_scope_subjectType_seasonId_idx" ON "StatLine"("scope", "subjectType", "seasonId");

-- CreateIndex
CREATE INDEX "StatLine_scope_subjectType_trackId_idx" ON "StatLine"("scope", "subjectType", "trackId");

-- CreateIndex
CREATE INDEX "StandingsRow_seasonId_championship_round_position_idx" ON "StandingsRow"("seasonId", "championship", "round", "position");

-- CreateIndex
CREATE INDEX "StandingsRow_driverId_idx" ON "StandingsRow"("driverId");

-- CreateIndex
CREATE UNIQUE INDEX "StandingsRow_seasonId_championship_round_subjectKey_key" ON "StandingsRow"("seasonId", "championship", "round", "subjectKey");

-- CreateIndex
CREATE INDEX "EventAggregate_scope_scopeId_idx" ON "EventAggregate"("scope", "scopeId");

-- CreateIndex
CREATE INDEX "RecordEntry_recordKey_trackId_layoutId_period_rank_idx" ON "RecordEntry"("recordKey", "trackId", "layoutId", "period", "rank");

-- CreateIndex
CREATE INDEX "RecordEntry_subjectType_subjectId_idx" ON "RecordEntry"("subjectType", "subjectId");

-- CreateIndex
CREATE INDEX "StatsRun_startedAt_idx" ON "StatsRun"("startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Race_poleEntryId_key" ON "Race"("poleEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "Race_fastestLapEntryId_key" ON "Race"("fastestLapEntryId");

-- AddForeignKey
ALTER TABLE "Race" ADD CONSTRAINT "Race_poleEntryId_fkey" FOREIGN KEY ("poleEntryId") REFERENCES "RaceEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Race" ADD CONSTRAINT "Race_fastestLapEntryId_fkey" FOREIGN KEY ("fastestLapEntryId") REFERENCES "RaceEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeatherDelay" ADD CONSTRAINT "WeatherDelay_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Caution" ADD CONSTRAINT "Caution_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CautionDriver" ADD CONSTRAINT "CautionDriver_cautionId_fkey" FOREIGN KEY ("cautionId") REFERENCES "Caution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CautionDriver" ADD CONSTRAINT "CautionDriver_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RedFlag" ADD CONSTRAINT "RedFlag_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadSegment" ADD CONSTRAINT "LeadSegment_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadSegment" ADD CONSTRAINT "LeadSegment_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "RaceEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RaceDataStatus" ADD CONSTRAINT "RaceDataStatus_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ───────────── Phase 2 integrity rules (not expressible in Prisma) ─────────────
-- Exhibitions did not count toward statistics by default.
UPDATE "Race" SET "countsForStats" = false WHERE "type" = 'EXHIBITION';
-- Races that already have entries are treated as draft results until published.
UPDATE "Race" r SET "resultsState" = 'DRAFT' WHERE EXISTS (SELECT 1 FROM "RaceEntry" e WHERE e."raceId" = r."id");

ALTER TABLE "Race" ADD CONSTRAINT "Race_weather_nonneg" CHECK (
  ("weatherDelayCount" IS NULL OR "weatherDelayCount" >= 0) AND
  ("weatherDelayMinutes" IS NULL OR "weatherDelayMinutes" >= 0) AND
  ("temperatureF" IS NULL OR "temperatureF" BETWEEN -40 AND 140));
ALTER TABLE "Race" ADD CONSTRAINT "Race_margin_nonneg" CHECK (
  ("marginLaps" IS NULL OR "marginLaps" >= 0) AND ("marginSeconds" IS NULL OR "marginSeconds" >= 0));
ALTER TABLE "Race" ADD CONSTRAINT "Race_fastest_lap_positive" CHECK (
  ("fastestLapNumber" IS NULL OR "fastestLapNumber" > 0) AND
  ("fastestLapTimeSec" IS NULL OR "fastestLapTimeSec" > 0) AND
  ("fastestLapSpeedMph" IS NULL OR "fastestLapSpeedMph" > 0));
ALTER TABLE "Race" ADD CONSTRAINT "Race_published_has_time" CHECK (
  "resultsState" <> 'PUBLISHED' OR "resultsPublishedAt" IS NOT NULL);

ALTER TABLE "RaceEntry" ADD CONSTRAINT "RaceEntry_sort_nonneg" CHECK ("sortOrder" >= 0);

ALTER TABLE "WeatherDelay" ADD CONSTRAINT "WeatherDelay_values" CHECK (
  "sequence" > 0 AND ("lap" IS NULL OR "lap" >= 0) AND ("durationMinutes" IS NULL OR "durationMinutes" >= 0) AND
  ("startedAt" IS NULL OR "resumedAt" IS NULL OR "resumedAt" >= "startedAt"));

ALTER TABLE "Caution" ADD CONSTRAINT "Caution_values" CHECK (
  "number" > 0 AND ("startLap" IS NULL OR "startLap" >= 0) AND ("laps" IS NULL OR "laps" >= 0) AND
  ("greenLap" IS NULL OR "startLap" IS NULL OR "greenLap" >= "startLap"));

ALTER TABLE "RedFlag" ADD CONSTRAINT "RedFlag_values" CHECK (
  "number" > 0 AND ("lap" IS NULL OR "lap" >= 0) AND ("durationMinutes" IS NULL OR "durationMinutes" >= 0) AND
  ("startedAt" IS NULL OR "resumedAt" IS NULL OR "resumedAt" >= "startedAt"));

ALTER TABLE "LeadSegment" ADD CONSTRAINT "LeadSegment_laps" CHECK ("fromLap" >= 1 AND "toLap" >= "fromLap");
