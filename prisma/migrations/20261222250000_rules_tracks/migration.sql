-- CreateEnum
CREATE TYPE "RuleKind" AS ENUM ('MAKE_LIMIT', 'PARITY', 'POINTS_SYSTEM');

-- CreateEnum
CREATE TYPE "ScheduleMove" AS ENUM ('JOIN', 'LEAVE');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ConsequenceKind" ADD VALUE 'RULE_CHANGE';
ALTER TYPE "ConsequenceKind" ADD VALUE 'TRACK_CHANGE';

-- CreateTable
CREATE TABLE "RuleChange" (
    "id" TEXT NOT NULL,
    "kind" "RuleKind" NOT NULL,
    "year" INTEGER NOT NULL,
    "endYear" INTEGER,
    "title" TEXT NOT NULL,
    "manufacturerId" TEXT,
    "pointsSystemId" TEXT,
    "proposalId" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RuleChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScheduleChange" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "move" "ScheduleMove" NOT NULL,
    "trackId" TEXT NOT NULL,
    "raceIds" TEXT[],
    "proposalId" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScheduleChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RuleChange_proposalId_key" ON "RuleChange"("proposalId");

-- CreateIndex
CREATE INDEX "RuleChange_year_idx" ON "RuleChange"("year");

-- CreateIndex
CREATE UNIQUE INDEX "ScheduleChange_proposalId_key" ON "ScheduleChange"("proposalId");

-- CreateIndex
CREATE INDEX "ScheduleChange_year_idx" ON "ScheduleChange"("year");

-- AddForeignKey
ALTER TABLE "RuleChange" ADD CONSTRAINT "RuleChange_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RuleChange" ADD CONSTRAINT "RuleChange_pointsSystemId_fkey" FOREIGN KEY ("pointsSystemId") REFERENCES "PointsSystem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScheduleChange" ADD CONSTRAINT "ScheduleChange_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE CASCADE ON UPDATE CASCADE;

