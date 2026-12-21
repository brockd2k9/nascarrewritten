-- CreateEnum
CREATE TYPE "SimSubject" AS ENUM ('DRIVER', 'TEAM', 'MANUFACTURER', 'TRACK_LAYOUT');

-- CreateEnum
CREATE TYPE "SimBasis" AS ENUM ('DOCUMENTED', 'ESTIMATED', 'ALTERNATE_HISTORY');

-- CreateEnum
CREATE TYPE "SimulationType" AS ENUM ('RACE', 'SEASON');

-- CreateEnum
CREATE TYPE "SimulationStatus" AS ENUM ('DRAFT', 'RUNNING', 'COMPLETED', 'FAILED', 'AWAITING_REVIEW', 'APPROVED', 'REJECTED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "SimJobStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RelationshipType" AS ENUM ('RIVALRY', 'RESPECTFUL_RIVALRY', 'PERSONAL_FEUD', 'TEAMMATES', 'FORMER_TEAMMATES', 'FRIENDS', 'MENTORSHIP', 'PROFESSIONAL_RESPECT', 'COMPETITIVE_TENSION', 'OTHER');

-- CreateEnum
CREATE TYPE "RelationshipStatus" AS ENUM ('PROPOSED', 'ACTIVE', 'DORMANT', 'RESOLVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "RelationshipBasis" AS ENUM ('RESEARCHED', 'ALTERNATE_HISTORY');

-- CreateEnum
CREATE TYPE "ConsequenceKind" AS ENUM ('RELATIONSHIP_CHANGE', 'NEW_RELATIONSHIP', 'RATING_CHANGE', 'DRIVER_TEAM_CHANGE', 'DRIVER_RETIREMENT', 'TEAM_ENTRY', 'TEAM_CLOSURE', 'MANUFACTURER_CHANGE', 'CHAMPIONSHIP_IMPACT', 'DISCIPLINARY', 'OTHER');

-- CreateEnum
CREATE TYPE "ConsequenceStatus" AS ENUM ('PROPOSED', 'APPROVED', 'REJECTED', 'DEFERRED', 'RESEARCH_REQUESTED');

-- AlterTable
ALTER TABLE "ResearchReference" ADD COLUMN     "driverRelationshipId" TEXT;

-- CreateTable
CREATE TABLE "SimRating" (
    "id" TEXT NOT NULL,
    "subjectType" "SimSubject" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "personId" TEXT,
    "teamId" TEXT,
    "manufacturerId" TEXT,
    "layoutId" TEXT,
    "attribute" TEXT NOT NULL,
    "value" INTEGER NOT NULL,
    "seasonFrom" INTEGER NOT NULL,
    "seasonTo" INTEGER,
    "basis" "SimBasis" NOT NULL DEFAULT 'ESTIMATED',
    "explanation" TEXT,
    "researchId" TEXT,
    "consequenceId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SimRating_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SimEra" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startYear" INTEGER NOT NULL,
    "endYear" INTEGER NOT NULL,
    "settings" JSONB NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SimEra_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DriverRelationship" (
    "id" TEXT NOT NULL,
    "driverAId" TEXT NOT NULL,
    "driverBId" TEXT NOT NULL,
    "type" "RelationshipType" NOT NULL,
    "customType" TEXT,
    "mutual" BOOLEAN NOT NULL DEFAULT true,
    "intensity" INTEGER,
    "respect" INTEGER,
    "tension" INTEGER,
    "startYear" INTEGER NOT NULL,
    "endYear" INTEGER,
    "status" "RelationshipStatus" NOT NULL DEFAULT 'PROPOSED',
    "basis" "RelationshipBasis" NOT NULL DEFAULT 'RESEARCHED',
    "notes" TEXT,
    "storylineId" TEXT,
    "decision" "CanonDecisionStatus" NOT NULL DEFAULT 'PROPOSED',
    "decisionNote" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DriverRelationship_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DriverRelationshipEvent" (
    "id" TEXT NOT NULL,
    "relationshipId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "tensionDelta" INTEGER NOT NULL DEFAULT 0,
    "respectDelta" INTEGER NOT NULL DEFAULT 0,
    "basis" "RelationshipBasis" NOT NULL DEFAULT 'RESEARCHED',
    "raceId" TEXT,
    "consequenceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DriverRelationshipEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SimulationRun" (
    "id" TEXT NOT NULL,
    "type" "SimulationType" NOT NULL,
    "status" "SimulationStatus" NOT NULL DEFAULT 'DRAFT',
    "title" TEXT NOT NULL,
    "seasonYear" INTEGER NOT NULL,
    "raceId" TEXT,
    "seasonId" TEXT,
    "seed" TEXT NOT NULL,
    "modelVersion" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "inputSnapshot" JSONB NOT NULL,
    "inputChecksum" TEXT NOT NULL,
    "report" JSONB,
    "resultChecksum" TEXT,
    "validation" JSONB,
    "errorMessage" TEXT,
    "submissionKey" TEXT,
    "reproducedFromId" TEXT,
    "createdById" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNote" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SimulationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SimulationJob" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "status" "SimJobStatus" NOT NULL DEFAULT 'QUEUED',
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL DEFAULT 1,
    "message" TEXT,
    "cancelRequested" BOOLEAN NOT NULL DEFAULT false,
    "workerId" TEXT,
    "heartbeatAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SimulationJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SimulationResult" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "raceKey" TEXT NOT NULL,
    "raceIndex" INTEGER NOT NULL,
    "personId" TEXT,
    "teamId" TEXT,
    "carNumber" TEXT,
    "manufacturerId" TEXT,
    "qualifyingPosition" INTEGER,
    "startPosition" INTEGER,
    "finishPosition" INTEGER,
    "lapsCompleted" INTEGER,
    "lapsLed" INTEGER NOT NULL DEFAULT 0,
    "outcome" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "driverPoints" DOUBLE PRECISION,
    "ownerPoints" DOUBLE PRECISION,

    CONSTRAINT "SimulationResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SimulationEvent" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "raceKey" TEXT NOT NULL,
    "raceIndex" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL,
    "lap" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "classification" TEXT NOT NULL,
    "personIds" TEXT[],
    "description" TEXT NOT NULL,
    "context" JSONB,
    "effects" JSONB,

    CONSTRAINT "SimulationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConsequenceProposal" (
    "id" TEXT NOT NULL,
    "runId" TEXT,
    "kind" "ConsequenceKind" NOT NULL,
    "status" "ConsequenceStatus" NOT NULL DEFAULT 'PROPOSED',
    "title" TEXT NOT NULL,
    "whatHappened" TEXT NOT NULL,
    "rationale" TEXT NOT NULL,
    "influences" JSONB,
    "immediateEffects" TEXT,
    "futureEffects" TEXT,
    "affectedYears" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "affectedRecords" JSONB,
    "editorialNotes" TEXT,
    "payload" JSONB,
    "seasonYear" INTEGER NOT NULL,
    "personId" TEXT,
    "person2Id" TEXT,
    "teamId" TEXT,
    "sourceEventId" TEXT,
    "decisionNote" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "appliedChangeSetId" TEXT,
    "divergenceNoteId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConsequenceProposal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SimRating_subjectType_subjectId_idx" ON "SimRating"("subjectType", "subjectId");

-- CreateIndex
CREATE INDEX "SimRating_personId_idx" ON "SimRating"("personId");

-- CreateIndex
CREATE UNIQUE INDEX "SimRating_subjectType_subjectId_attribute_seasonFrom_key" ON "SimRating"("subjectType", "subjectId", "attribute", "seasonFrom");

-- CreateIndex
CREATE INDEX "SimEra_startYear_idx" ON "SimEra"("startYear");

-- CreateIndex
CREATE INDEX "DriverRelationship_driverAId_idx" ON "DriverRelationship"("driverAId");

-- CreateIndex
CREATE INDEX "DriverRelationship_driverBId_idx" ON "DriverRelationship"("driverBId");

-- CreateIndex
CREATE INDEX "DriverRelationshipEvent_relationshipId_year_idx" ON "DriverRelationshipEvent"("relationshipId", "year");

-- CreateIndex
CREATE UNIQUE INDEX "SimulationRun_submissionKey_key" ON "SimulationRun"("submissionKey");

-- CreateIndex
CREATE INDEX "SimulationRun_status_createdAt_idx" ON "SimulationRun"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SimulationRun_seasonYear_idx" ON "SimulationRun"("seasonYear");

-- CreateIndex
CREATE UNIQUE INDEX "SimulationJob_runId_key" ON "SimulationJob"("runId");

-- CreateIndex
CREATE INDEX "SimulationJob_status_createdAt_idx" ON "SimulationJob"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SimulationResult_runId_raceIndex_idx" ON "SimulationResult"("runId", "raceIndex");

-- CreateIndex
CREATE INDEX "SimulationResult_personId_idx" ON "SimulationResult"("personId");

-- CreateIndex
CREATE INDEX "SimulationEvent_runId_raceIndex_seq_idx" ON "SimulationEvent"("runId", "raceIndex", "seq");

-- CreateIndex
CREATE INDEX "ConsequenceProposal_status_createdAt_idx" ON "ConsequenceProposal"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ConsequenceProposal_runId_idx" ON "ConsequenceProposal"("runId");

-- AddForeignKey
ALTER TABLE "ResearchReference" ADD CONSTRAINT "ResearchReference_driverRelationshipId_fkey" FOREIGN KEY ("driverRelationshipId") REFERENCES "DriverRelationship"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SimRating" ADD CONSTRAINT "SimRating_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SimRating" ADD CONSTRAINT "SimRating_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SimRating" ADD CONSTRAINT "SimRating_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SimRating" ADD CONSTRAINT "SimRating_layoutId_fkey" FOREIGN KEY ("layoutId") REFERENCES "TrackLayout"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SimRating" ADD CONSTRAINT "SimRating_researchId_fkey" FOREIGN KEY ("researchId") REFERENCES "ResearchReference"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverRelationship" ADD CONSTRAINT "DriverRelationship_driverAId_fkey" FOREIGN KEY ("driverAId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverRelationship" ADD CONSTRAINT "DriverRelationship_driverBId_fkey" FOREIGN KEY ("driverBId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverRelationship" ADD CONSTRAINT "DriverRelationship_storylineId_fkey" FOREIGN KEY ("storylineId") REFERENCES "Storyline"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverRelationship" ADD CONSTRAINT "DriverRelationship_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverRelationshipEvent" ADD CONSTRAINT "DriverRelationshipEvent_relationshipId_fkey" FOREIGN KEY ("relationshipId") REFERENCES "DriverRelationship"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverRelationshipEvent" ADD CONSTRAINT "DriverRelationshipEvent_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SimulationRun" ADD CONSTRAINT "SimulationRun_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SimulationRun" ADD CONSTRAINT "SimulationRun_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SimulationRun" ADD CONSTRAINT "SimulationRun_reproducedFromId_fkey" FOREIGN KEY ("reproducedFromId") REFERENCES "SimulationRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SimulationRun" ADD CONSTRAINT "SimulationRun_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SimulationRun" ADD CONSTRAINT "SimulationRun_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SimulationJob" ADD CONSTRAINT "SimulationJob_runId_fkey" FOREIGN KEY ("runId") REFERENCES "SimulationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SimulationResult" ADD CONSTRAINT "SimulationResult_runId_fkey" FOREIGN KEY ("runId") REFERENCES "SimulationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SimulationResult" ADD CONSTRAINT "SimulationResult_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SimulationEvent" ADD CONSTRAINT "SimulationEvent_runId_fkey" FOREIGN KEY ("runId") REFERENCES "SimulationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsequenceProposal" ADD CONSTRAINT "ConsequenceProposal_runId_fkey" FOREIGN KEY ("runId") REFERENCES "SimulationRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsequenceProposal" ADD CONSTRAINT "ConsequenceProposal_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsequenceProposal" ADD CONSTRAINT "ConsequenceProposal_person2Id_fkey" FOREIGN KEY ("person2Id") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsequenceProposal" ADD CONSTRAINT "ConsequenceProposal_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Integrity rules for the Simulation Center (docs/ARCHITECTURE.md §13).
ALTER TABLE "SimRating" ADD CONSTRAINT "sim_rating_value_range" CHECK ("value" BETWEEN 1 AND 100);
ALTER TABLE "SimRating" ADD CONSTRAINT "sim_rating_period" CHECK ("seasonTo" IS NULL OR "seasonTo" >= "seasonFrom");
ALTER TABLE "SimRating" ADD CONSTRAINT "sim_rating_one_subject" CHECK (num_nonnulls("personId", "teamId", "manufacturerId", "layoutId") = 1);
ALTER TABLE "SimEra" ADD CONSTRAINT "sim_era_years" CHECK ("endYear" >= "startYear");
ALTER TABLE "DriverRelationship" ADD CONSTRAINT "relationship_two_drivers" CHECK ("driverAId" <> "driverBId");
ALTER TABLE "DriverRelationship" ADD CONSTRAINT "relationship_years" CHECK ("endYear" IS NULL OR "endYear" >= "startYear");
ALTER TABLE "DriverRelationship" ADD CONSTRAINT "relationship_ranges" CHECK (
  ("intensity" IS NULL OR "intensity" BETWEEN 1 AND 100) AND
  ("respect" IS NULL OR "respect" BETWEEN 1 AND 100) AND
  ("tension" IS NULL OR "tension" BETWEEN 1 AND 100));
ALTER TABLE "SimulationJob" ADD CONSTRAINT "sim_job_progress" CHECK ("progress" >= 0 AND "progress" <= "total");
