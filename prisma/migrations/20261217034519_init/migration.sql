-- CreateEnum
CREATE TYPE "DatePrecision" AS ENUM ('DAY', 'MONTH', 'YEAR', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "CanonStatus" AS ENUM ('UNREVIEWED', 'HISTORICAL', 'ALTERED', 'INVENTED');

-- CreateEnum
CREATE TYPE "SeasonStatus" AS ENUM ('PLANNED', 'IN_PROGRESS', 'COMPLETE');

-- CreateEnum
CREATE TYPE "RaceType" AS ENUM ('POINTS', 'NON_POINTS', 'EXHIBITION', 'QUALIFYING_RACE');

-- CreateEnum
CREATE TYPE "RaceStatus" AS ENUM ('SCHEDULED', 'COMPLETED', 'POSTPONED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EntryOutcome" AS ENUM ('STARTED', 'DID_NOT_QUALIFY', 'WITHDRAWN', 'DID_NOT_START', 'DISQUALIFIED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "FinishStatusCategory" AS ENUM ('RUNNING', 'MECHANICAL', 'ACCIDENT', 'FLAGGED', 'OTHER', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "TrackSurface" AS ENUM ('DIRT', 'PAVED', 'MIXED', 'SAND', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "TrackShape" AS ENUM ('OVAL', 'TRI_OVAL', 'QUAD_OVAL', 'D_OVAL', 'TRIANGLE', 'ROAD_COURSE', 'BEACH_ROAD_COURSE', 'STREET_COURSE', 'OTHER', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "PersonRole" AS ENUM ('DRIVER', 'OWNER', 'CREW_CHIEF', 'OFFICIAL', 'OTHER');

-- CreateEnum
CREATE TYPE "AliasType" AS ENUM ('NICKNAME', 'LEGAL_NAME', 'VARIANT', 'MISSPELLING');

-- CreateEnum
CREATE TYPE "TimelineEventType" AS ENUM ('EARLY_CAREER', 'OTHER_SERIES', 'TEAM_CHANGE', 'MILESTONE', 'INJURY', 'AWARD', 'HALL_OF_FAME', 'RETIREMENT', 'COMEBACK', 'PERSONAL', 'OTHER');

-- CreateEnum
CREATE TYPE "OwnershipRole" AS ENUM ('PRINCIPAL', 'CO_OWNER', 'PARTNER');

-- CreateEnum
CREATE TYPE "Championship" AS ENUM ('DRIVER', 'OWNER');

-- CreateEnum
CREATE TYPE "PointsRuleKind" AS ENUM ('POSITION_TABLE');

-- CreateEnum
CREATE TYPE "ContentKind" AS ENUM ('RACE_RECAP', 'SEASON_SUMMARY', 'BIOGRAPHY', 'TEAM_HISTORY', 'TRACK_HISTORY', 'MANUFACTURER_HISTORY', 'ARTICLE');

-- CreateEnum
CREATE TYPE "ContentOrigin" AS ENUM ('MANUAL', 'AI_ASSISTED');

-- CreateEnum
CREATE TYPE "RevisionStatus" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'PUBLISHED', 'SUPERSEDED', 'REJECTED');

-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('ADMIN', 'EDITOR', 'VIEWER');

-- CreateEnum
CREATE TYPE "ChangeSetStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'REVERTED');

-- CreateEnum
CREATE TYPE "ChangeOperation" AS ENUM ('CREATE', 'UPDATE', 'DELETE');

-- CreateTable
CREATE TABLE "UniverseSetting" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "currentDate" DATE NOT NULL,
    "siteTitle" TEXT NOT NULL DEFAULT 'NASCAR Rewritten',
    "tagline" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UniverseSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Series" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shortName" TEXT,
    "isPremier" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Series_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SeriesName" (
    "id" TEXT NOT NULL,
    "seriesId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startYear" INTEGER NOT NULL,
    "endYear" INTEGER,
    "notes" TEXT,

    CONSTRAINT "SeriesName_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Season" (
    "id" TEXT NOT NULL,
    "seriesId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "status" "SeasonStatus" NOT NULL DEFAULT 'PLANNED',
    "isLocked" BOOLEAN NOT NULL DEFAULT false,
    "lockReason" TEXT,
    "driverPointsSystemId" TEXT,
    "ownerPointsSystemId" TEXT,
    "scheduledRaceCount" INTEGER,
    "notes" TEXT,
    "canonStatus" "CanonStatus" NOT NULL DEFAULT 'UNREVIEWED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Season_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PointsSystem" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "kind" "PointsRuleKind" NOT NULL DEFAULT 'POSITION_TABLE',
    "rules" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PointsSystem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PointsAdjustment" (
    "id" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "championship" "Championship" NOT NULL,
    "personId" TEXT,
    "teamId" TEXT,
    "carNumber" TEXT,
    "raceId" TEXT,
    "delta" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PointsAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Track" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT,
    "state" TEXT,
    "country" TEXT DEFAULT 'USA',
    "openedYear" INTEGER,
    "closedYear" INTEGER,
    "notes" TEXT,
    "canonStatus" "CanonStatus" NOT NULL DEFAULT 'UNREVIEWED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Track_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrackName" (
    "id" TEXT NOT NULL,
    "trackId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startYear" INTEGER,
    "endYear" INTEGER,

    CONSTRAINT "TrackName_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrackLayout" (
    "id" TEXT NOT NULL,
    "trackId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lengthMiles" DECIMAL(6,3),
    "surface" "TrackSurface" NOT NULL DEFAULT 'UNKNOWN',
    "shape" "TrackShape" NOT NULL DEFAULT 'UNKNOWN',
    "banking" TEXT,
    "validFrom" INTEGER,
    "validTo" INTEGER,
    "notes" TEXT,

    CONSTRAINT "TrackLayout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Race" (
    "id" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "round" INTEGER,
    "sequence" INTEGER NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "date" DATE,
    "datePrecision" "DatePrecision" NOT NULL DEFAULT 'DAY',
    "trackId" TEXT NOT NULL,
    "layoutId" TEXT,
    "type" "RaceType" NOT NULL DEFAULT 'POINTS',
    "status" "RaceStatus" NOT NULL DEFAULT 'SCHEDULED',
    "countsForPoints" BOOLEAN NOT NULL DEFAULT true,
    "countsForWins" BOOLEAN NOT NULL DEFAULT true,
    "pointsSystemOverrideId" TEXT,
    "scheduledLaps" INTEGER,
    "scheduledDistanceMiles" DECIMAL(7,2),
    "actualLaps" INTEGER,
    "actualDistanceMiles" DECIMAL(7,2),
    "shortenedReason" TEXT,
    "cautions" INTEGER,
    "cautionLaps" INTEGER,
    "leadChanges" INTEGER,
    "leaders" INTEGER,
    "marginOfVictory" TEXT,
    "averageSpeedMph" DECIMAL(7,3),
    "durationSeconds" INTEGER,
    "attendance" INTEGER,
    "totalPurse" DECIMAL(12,2),
    "weather" TEXT,
    "notes" TEXT,
    "canonStatus" "CanonStatus" NOT NULL DEFAULT 'UNREVIEWED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Race_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RaceEntry" (
    "id" TEXT NOT NULL,
    "raceId" TEXT NOT NULL,
    "driverId" TEXT,
    "recordedDriverName" TEXT,
    "substituteForId" TEXT,
    "teamId" TEXT,
    "carNumber" TEXT,
    "manufacturerId" TEXT,
    "carModelId" TEXT,
    "sponsor" TEXT,
    "crewChiefId" TEXT,
    "entryOutcome" "EntryOutcome" NOT NULL DEFAULT 'UNKNOWN',
    "qualifyingPosition" INTEGER,
    "qualifyingSpeedMph" DECIMAL(7,3),
    "qualifyingTimeSec" DECIMAL(8,3),
    "qualifyingNote" TEXT,
    "startPosition" INTEGER,
    "finishPosition" INTEGER,
    "lapsCompleted" INTEGER,
    "lapsLed" INTEGER,
    "finishStatusText" TEXT,
    "finishStatusCategory" "FinishStatusCategory",
    "prizeMoney" DECIMAL(12,2),
    "notes" TEXT,
    "canonStatus" "CanonStatus" NOT NULL DEFAULT 'UNREVIEWED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RaceEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReliefDriver" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "fromLap" INTEGER,
    "toLap" INTEGER,
    "lapsDriven" INTEGER,
    "notes" TEXT,

    CONSTRAINT "ReliefDriver_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Person" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "middleName" TEXT,
    "lastName" TEXT NOT NULL,
    "suffix" TEXT,
    "nickname" TEXT,
    "roles" "PersonRole"[],
    "birthDate" DATE,
    "birthDatePrecision" "DatePrecision" NOT NULL DEFAULT 'UNKNOWN',
    "birthPlace" TEXT,
    "deathDate" DATE,
    "deathDatePrecision" "DatePrecision" NOT NULL DEFAULT 'UNKNOWN',
    "deathPlace" TEXT,
    "hometown" TEXT,
    "nationality" TEXT,
    "notes" TEXT,
    "canonStatus" "CanonStatus" NOT NULL DEFAULT 'UNREVIEWED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Person_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonAlias" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "alias" TEXT NOT NULL,
    "type" "AliasType" NOT NULL DEFAULT 'VARIANT',

    CONSTRAINT "PersonAlias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonTimelineEvent" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "date" DATE,
    "datePrecision" "DatePrecision" NOT NULL DEFAULT 'YEAR',
    "type" "TimelineEventType" NOT NULL DEFAULT 'OTHER',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PersonTimelineEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Team" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "foundedYear" INTEGER,
    "closedYear" INTEGER,
    "baseLocation" TEXT,
    "notes" TEXT,
    "canonStatus" "CanonStatus" NOT NULL DEFAULT 'UNREVIEWED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Team_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeamName" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startYear" INTEGER,
    "endYear" INTEGER,

    CONSTRAINT "TeamName_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeamOwnership" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "role" "OwnershipRole" NOT NULL DEFAULT 'PRINCIPAL',
    "startDate" DATE,
    "startPrecision" "DatePrecision" NOT NULL DEFAULT 'YEAR',
    "endDate" DATE,
    "endPrecision" "DatePrecision" NOT NULL DEFAULT 'YEAR',
    "sharePercent" DECIMAL(5,2),
    "notes" TEXT,

    CONSTRAINT "TeamOwnership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Manufacturer" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "country" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Manufacturer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CarModel" (
    "id" TEXT NOT NULL,
    "manufacturerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "firstYear" INTEGER,
    "lastYear" INTEGER,
    "notes" TEXT,

    CONSTRAINT "CarModel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentDocument" (
    "id" TEXT NOT NULL,
    "kind" "ContentKind" NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT,
    "inUniverseDate" DATE,
    "raceId" TEXT,
    "seasonId" TEXT,
    "personId" TEXT,
    "teamId" TEXT,
    "trackId" TEXT,
    "manufacturerId" TEXT,
    "publishedRevisionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentRevision" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "summary" TEXT,
    "origin" "ContentOrigin" NOT NULL DEFAULT 'MANUAL',
    "status" "RevisionStatus" NOT NULL DEFAULT 'DRAFT',
    "authorId" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "aiContext" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeSet" (
    "id" TEXT NOT NULL,
    "authorId" TEXT,
    "summary" TEXT NOT NULL,
    "reason" TEXT,
    "status" "ChangeSetStatus" NOT NULL DEFAULT 'PUBLISHED',
    "revertOfId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),
    "revertedAt" TIMESTAMP(3),

    CONSTRAINT "ChangeSet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeRecord" (
    "id" TEXT NOT NULL,
    "changeSetId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "operation" "ChangeOperation" NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChangeRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SlugRedirect" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "oldSlug" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SlugRedirect_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DivergenceNote" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "year" INTEGER,
    "entityType" TEXT,
    "entityId" TEXT,
    "realWorldOutcome" TEXT,
    "alternateOutcome" TEXT NOT NULL,
    "rationale" TEXT,
    "consequences" TEXT,
    "status" "CanonStatus" NOT NULL DEFAULT 'ALTERED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DivergenceNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminUser" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "AdminRole" NOT NULL DEFAULT 'ADMIN',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminSession" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userAgent" TEXT,

    CONSTRAINT "AdminSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Series_slug_key" ON "Series"("slug");

-- CreateIndex
CREATE INDEX "SeriesName_seriesId_startYear_idx" ON "SeriesName"("seriesId", "startYear");

-- CreateIndex
CREATE INDEX "Season_year_idx" ON "Season"("year");

-- CreateIndex
CREATE UNIQUE INDEX "Season_seriesId_year_key" ON "Season"("seriesId", "year");

-- CreateIndex
CREATE UNIQUE INDEX "PointsSystem_slug_key" ON "PointsSystem"("slug");

-- CreateIndex
CREATE INDEX "PointsAdjustment_seasonId_championship_idx" ON "PointsAdjustment"("seasonId", "championship");

-- CreateIndex
CREATE UNIQUE INDEX "Track_slug_key" ON "Track"("slug");

-- CreateIndex
CREATE INDEX "TrackName_trackId_idx" ON "TrackName"("trackId");

-- CreateIndex
CREATE INDEX "TrackLayout_trackId_idx" ON "TrackLayout"("trackId");

-- CreateIndex
CREATE INDEX "Race_seasonId_sequence_idx" ON "Race"("seasonId", "sequence");

-- CreateIndex
CREATE INDEX "Race_trackId_idx" ON "Race"("trackId");

-- CreateIndex
CREATE INDEX "Race_date_idx" ON "Race"("date");

-- CreateIndex
CREATE UNIQUE INDEX "Race_seasonId_slug_key" ON "Race"("seasonId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "Race_seasonId_round_key" ON "Race"("seasonId", "round");

-- CreateIndex
CREATE INDEX "RaceEntry_driverId_idx" ON "RaceEntry"("driverId");

-- CreateIndex
CREATE INDEX "RaceEntry_teamId_idx" ON "RaceEntry"("teamId");

-- CreateIndex
CREATE INDEX "RaceEntry_manufacturerId_idx" ON "RaceEntry"("manufacturerId");

-- CreateIndex
CREATE UNIQUE INDEX "RaceEntry_raceId_finishPosition_key" ON "RaceEntry"("raceId", "finishPosition");

-- CreateIndex
CREATE INDEX "ReliefDriver_personId_idx" ON "ReliefDriver"("personId");

-- CreateIndex
CREATE UNIQUE INDEX "Person_slug_key" ON "Person"("slug");

-- CreateIndex
CREATE INDEX "Person_lastName_firstName_idx" ON "Person"("lastName", "firstName");

-- CreateIndex
CREATE INDEX "PersonAlias_alias_idx" ON "PersonAlias"("alias");

-- CreateIndex
CREATE UNIQUE INDEX "PersonAlias_personId_alias_key" ON "PersonAlias"("personId", "alias");

-- CreateIndex
CREATE INDEX "PersonTimelineEvent_personId_date_idx" ON "PersonTimelineEvent"("personId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Team_slug_key" ON "Team"("slug");

-- CreateIndex
CREATE INDEX "TeamName_teamId_idx" ON "TeamName"("teamId");

-- CreateIndex
CREATE INDEX "TeamOwnership_teamId_idx" ON "TeamOwnership"("teamId");

-- CreateIndex
CREATE INDEX "TeamOwnership_personId_idx" ON "TeamOwnership"("personId");

-- CreateIndex
CREATE UNIQUE INDEX "Manufacturer_slug_key" ON "Manufacturer"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "CarModel_manufacturerId_name_key" ON "CarModel"("manufacturerId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "ContentDocument_slug_key" ON "ContentDocument"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "ContentDocument_publishedRevisionId_key" ON "ContentDocument"("publishedRevisionId");

-- CreateIndex
CREATE INDEX "ContentDocument_kind_updatedAt_idx" ON "ContentDocument"("kind", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ContentDocument_kind_raceId_key" ON "ContentDocument"("kind", "raceId");

-- CreateIndex
CREATE UNIQUE INDEX "ContentDocument_kind_seasonId_key" ON "ContentDocument"("kind", "seasonId");

-- CreateIndex
CREATE UNIQUE INDEX "ContentDocument_kind_personId_key" ON "ContentDocument"("kind", "personId");

-- CreateIndex
CREATE UNIQUE INDEX "ContentDocument_kind_teamId_key" ON "ContentDocument"("kind", "teamId");

-- CreateIndex
CREATE UNIQUE INDEX "ContentDocument_kind_trackId_key" ON "ContentDocument"("kind", "trackId");

-- CreateIndex
CREATE UNIQUE INDEX "ContentDocument_kind_manufacturerId_key" ON "ContentDocument"("kind", "manufacturerId");

-- CreateIndex
CREATE INDEX "ContentRevision_documentId_createdAt_idx" ON "ContentRevision"("documentId", "createdAt");

-- CreateIndex
CREATE INDEX "ChangeSet_createdAt_idx" ON "ChangeSet"("createdAt");

-- CreateIndex
CREATE INDEX "ChangeRecord_entityType_entityId_idx" ON "ChangeRecord"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "ChangeRecord_changeSetId_idx" ON "ChangeRecord"("changeSetId");

-- CreateIndex
CREATE UNIQUE INDEX "SlugRedirect_entityType_oldSlug_key" ON "SlugRedirect"("entityType", "oldSlug");

-- CreateIndex
CREATE INDEX "DivergenceNote_year_idx" ON "DivergenceNote"("year");

-- CreateIndex
CREATE UNIQUE INDEX "AdminUser_email_key" ON "AdminUser"("email");

-- CreateIndex
CREATE UNIQUE INDEX "AdminSession_tokenHash_key" ON "AdminSession"("tokenHash");

-- CreateIndex
CREATE INDEX "AdminSession_userId_idx" ON "AdminSession"("userId");

-- AddForeignKey
ALTER TABLE "SeriesName" ADD CONSTRAINT "SeriesName_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Series"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Season" ADD CONSTRAINT "Season_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Series"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Season" ADD CONSTRAINT "Season_driverPointsSystemId_fkey" FOREIGN KEY ("driverPointsSystemId") REFERENCES "PointsSystem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Season" ADD CONSTRAINT "Season_ownerPointsSystemId_fkey" FOREIGN KEY ("ownerPointsSystemId") REFERENCES "PointsSystem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PointsAdjustment" ADD CONSTRAINT "PointsAdjustment_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PointsAdjustment" ADD CONSTRAINT "PointsAdjustment_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PointsAdjustment" ADD CONSTRAINT "PointsAdjustment_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PointsAdjustment" ADD CONSTRAINT "PointsAdjustment_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrackName" ADD CONSTRAINT "TrackName_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrackLayout" ADD CONSTRAINT "TrackLayout_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Race" ADD CONSTRAINT "Race_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Race" ADD CONSTRAINT "Race_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Race" ADD CONSTRAINT "Race_layoutId_fkey" FOREIGN KEY ("layoutId") REFERENCES "TrackLayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Race" ADD CONSTRAINT "Race_pointsSystemOverrideId_fkey" FOREIGN KEY ("pointsSystemOverrideId") REFERENCES "PointsSystem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RaceEntry" ADD CONSTRAINT "RaceEntry_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RaceEntry" ADD CONSTRAINT "RaceEntry_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RaceEntry" ADD CONSTRAINT "RaceEntry_substituteForId_fkey" FOREIGN KEY ("substituteForId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RaceEntry" ADD CONSTRAINT "RaceEntry_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RaceEntry" ADD CONSTRAINT "RaceEntry_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RaceEntry" ADD CONSTRAINT "RaceEntry_carModelId_fkey" FOREIGN KEY ("carModelId") REFERENCES "CarModel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RaceEntry" ADD CONSTRAINT "RaceEntry_crewChiefId_fkey" FOREIGN KEY ("crewChiefId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReliefDriver" ADD CONSTRAINT "ReliefDriver_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "RaceEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReliefDriver" ADD CONSTRAINT "ReliefDriver_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonAlias" ADD CONSTRAINT "PersonAlias_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonTimelineEvent" ADD CONSTRAINT "PersonTimelineEvent_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamName" ADD CONSTRAINT "TeamName_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamOwnership" ADD CONSTRAINT "TeamOwnership_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamOwnership" ADD CONSTRAINT "TeamOwnership_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CarModel" ADD CONSTRAINT "CarModel_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentDocument" ADD CONSTRAINT "ContentDocument_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentDocument" ADD CONSTRAINT "ContentDocument_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentDocument" ADD CONSTRAINT "ContentDocument_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentDocument" ADD CONSTRAINT "ContentDocument_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentDocument" ADD CONSTRAINT "ContentDocument_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentDocument" ADD CONSTRAINT "ContentDocument_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentDocument" ADD CONSTRAINT "ContentDocument_publishedRevisionId_fkey" FOREIGN KEY ("publishedRevisionId") REFERENCES "ContentRevision"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentRevision" ADD CONSTRAINT "ContentRevision_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ContentDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentRevision" ADD CONSTRAINT "ContentRevision_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentRevision" ADD CONSTRAINT "ContentRevision_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeSet" ADD CONSTRAINT "ChangeSet_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRecord" ADD CONSTRAINT "ChangeRecord_changeSetId_fkey" FOREIGN KEY ("changeSetId") REFERENCES "ChangeSet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AdminSession" ADD CONSTRAINT "AdminSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
