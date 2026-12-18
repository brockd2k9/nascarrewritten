-- CreateEnum
CREATE TYPE "CanonDecisionStatus" AS ENUM ('PROPOSED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "PlanStatus" AS ENUM ('DRAFT', 'APPROVED');

-- CreateEnum
CREATE TYPE "PlanItemKind" AS ENUM ('DRIVER', 'TEAM', 'MANUFACTURER', 'TRACK', 'STORYLINE', 'RIVALRY', 'EVENT', 'CHANGE');

-- CreateEnum
CREATE TYPE "ResearchKind" AS ENUM ('SOURCE', 'NOTE');

-- CreateEnum
CREATE TYPE "ResearchConfidence" AS ENUM ('VERIFIED', 'SINGLE_SOURCE', 'CONFLICTING', 'UNVERIFIED', 'ALTERNATE_HISTORY');

-- AlterTable
ALTER TABLE "DivergenceNote" ADD COLUMN     "affectedYears" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN     "decidedAt" TIMESTAMP(3),
ADD COLUMN     "decidedById" TEXT,
ADD COLUMN     "decision" "CanonDecisionStatus" NOT NULL DEFAULT 'PROPOSED',
ADD COLUMN     "decisionNote" TEXT,
ADD COLUMN     "longTermConsequences" TEXT;

-- AlterTable
ALTER TABLE "Manufacturer" ADD COLUMN     "firstYear" INTEGER,
ADD COLUMN     "lastYear" INTEGER;

-- AlterTable
ALTER TABLE "Person" ADD COLUMN     "debutYear" INTEGER;

-- CreateTable
CREATE TABLE "SeasonPlan" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "status" "PlanStatus" NOT NULL DEFAULT 'DRAFT',
    "plannedRaceCount" INTEGER,
    "pointsSystemId" TEXT,
    "summary" TEXT,
    "notes" TEXT,
    "approvedAt" TIMESTAMP(3),
    "approvedById" TEXT,
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "completionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SeasonPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SeasonPlanStanding" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "personId" TEXT NOT NULL,
    "notes" TEXT,

    CONSTRAINT "SeasonPlanStanding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SeasonPlanItem" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "kind" "PlanItemKind" NOT NULL,
    "title" TEXT,
    "description" TEXT,
    "personId" TEXT,
    "person2Id" TEXT,
    "teamId" TEXT,
    "manufacturerId" TEXT,
    "trackId" TEXT,
    "raceId" TEXT,
    "divergenceNoteId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SeasonPlanItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DivergenceLink" (
    "id" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "personId" TEXT,
    "teamId" TEXT,
    "manufacturerId" TEXT,
    "trackId" TEXT,
    "raceId" TEXT,
    "seasonId" TEXT,

    CONSTRAINT "DivergenceLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContinuityException" (
    "id" TEXT NOT NULL,
    "findingKey" TEXT NOT NULL,
    "ruleCode" TEXT NOT NULL,
    "year" INTEGER,
    "summary" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "divergenceNoteId" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContinuityException_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContinuityRun" (
    "id" TEXT NOT NULL,
    "yearFrom" INTEGER,
    "yearTo" INTEGER,
    "ranAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ranById" TEXT,
    "errors" INTEGER NOT NULL,
    "warnings" INTEGER NOT NULL,
    "infos" INTEGER NOT NULL,
    "excepted" INTEGER NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "findings" JSONB NOT NULL,

    CONSTRAINT "ContinuityRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResearchReference" (
    "id" TEXT NOT NULL,
    "kind" "ResearchKind" NOT NULL DEFAULT 'SOURCE',
    "title" TEXT NOT NULL,
    "publisher" TEXT,
    "author" TEXT,
    "publishedDate" DATE,
    "publishedPrecision" "DatePrecision" NOT NULL DEFAULT 'UNKNOWN',
    "url" TEXT,
    "supports" TEXT,
    "confidence" "ResearchConfidence" NOT NULL DEFAULT 'UNVERIFIED',
    "seasonYear" INTEGER,
    "raceId" TEXT,
    "personId" TEXT,
    "teamId" TEXT,
    "manufacturerId" TEXT,
    "trackId" TEXT,
    "divergenceNoteId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResearchReference_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SeasonPlan_year_key" ON "SeasonPlan"("year");

-- CreateIndex
CREATE UNIQUE INDEX "SeasonPlanStanding_planId_position_key" ON "SeasonPlanStanding"("planId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "SeasonPlanStanding_planId_personId_key" ON "SeasonPlanStanding"("planId", "personId");

-- CreateIndex
CREATE INDEX "SeasonPlanItem_planId_kind_idx" ON "SeasonPlanItem"("planId", "kind");

-- CreateIndex
CREATE INDEX "DivergenceLink_noteId_idx" ON "DivergenceLink"("noteId");

-- CreateIndex
CREATE UNIQUE INDEX "ContinuityException_findingKey_key" ON "ContinuityException"("findingKey");

-- CreateIndex
CREATE INDEX "ContinuityException_year_idx" ON "ContinuityException"("year");

-- CreateIndex
CREATE INDEX "ContinuityRun_ranAt_idx" ON "ContinuityRun"("ranAt");

-- CreateIndex
CREATE INDEX "ResearchReference_seasonYear_idx" ON "ResearchReference"("seasonYear");

-- CreateIndex
CREATE INDEX "ResearchReference_personId_idx" ON "ResearchReference"("personId");

-- CreateIndex
CREATE INDEX "ResearchReference_raceId_idx" ON "ResearchReference"("raceId");

-- AddForeignKey
ALTER TABLE "DivergenceNote" ADD CONSTRAINT "DivergenceNote_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonPlan" ADD CONSTRAINT "SeasonPlan_pointsSystemId_fkey" FOREIGN KEY ("pointsSystemId") REFERENCES "PointsSystem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonPlan" ADD CONSTRAINT "SeasonPlan_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonPlan" ADD CONSTRAINT "SeasonPlan_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonPlanStanding" ADD CONSTRAINT "SeasonPlanStanding_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SeasonPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonPlanStanding" ADD CONSTRAINT "SeasonPlanStanding_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonPlanItem" ADD CONSTRAINT "SeasonPlanItem_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SeasonPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonPlanItem" ADD CONSTRAINT "SeasonPlanItem_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonPlanItem" ADD CONSTRAINT "SeasonPlanItem_person2Id_fkey" FOREIGN KEY ("person2Id") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonPlanItem" ADD CONSTRAINT "SeasonPlanItem_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonPlanItem" ADD CONSTRAINT "SeasonPlanItem_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonPlanItem" ADD CONSTRAINT "SeasonPlanItem_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonPlanItem" ADD CONSTRAINT "SeasonPlanItem_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonPlanItem" ADD CONSTRAINT "SeasonPlanItem_divergenceNoteId_fkey" FOREIGN KEY ("divergenceNoteId") REFERENCES "DivergenceNote"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DivergenceLink" ADD CONSTRAINT "DivergenceLink_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "DivergenceNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DivergenceLink" ADD CONSTRAINT "DivergenceLink_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DivergenceLink" ADD CONSTRAINT "DivergenceLink_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DivergenceLink" ADD CONSTRAINT "DivergenceLink_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DivergenceLink" ADD CONSTRAINT "DivergenceLink_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DivergenceLink" ADD CONSTRAINT "DivergenceLink_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DivergenceLink" ADD CONSTRAINT "DivergenceLink_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContinuityException" ADD CONSTRAINT "ContinuityException_divergenceNoteId_fkey" FOREIGN KEY ("divergenceNoteId") REFERENCES "DivergenceNote"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContinuityException" ADD CONSTRAINT "ContinuityException_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContinuityRun" ADD CONSTRAINT "ContinuityRun_ranById_fkey" FOREIGN KEY ("ranById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchReference" ADD CONSTRAINT "ResearchReference_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchReference" ADD CONSTRAINT "ResearchReference_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchReference" ADD CONSTRAINT "ResearchReference_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchReference" ADD CONSTRAINT "ResearchReference_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchReference" ADD CONSTRAINT "ResearchReference_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchReference" ADD CONSTRAINT "ResearchReference_divergenceNoteId_fkey" FOREIGN KEY ("divergenceNoteId") REFERENCES "DivergenceNote"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchReference" ADD CONSTRAINT "ResearchReference_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Notes already in the ledger before canon decisions existed were the
-- established canon: record them as approved rather than proposed.
UPDATE "DivergenceNote" SET "decision" = 'APPROVED', "decidedAt" = "updatedAt";
