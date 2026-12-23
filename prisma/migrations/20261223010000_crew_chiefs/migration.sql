-- CreateEnum
CREATE TYPE "TenureStatus" AS ENUM ('PROPOSED', 'APPROVED', 'REJECTED');

-- AlterEnum
ALTER TYPE "ConsequenceKind" ADD VALUE 'CREW_CHIEF_CHANGE';

-- CreateTable
CREATE TABLE "CrewChiefTenure" (
    "id" TEXT NOT NULL,
    "personId" TEXT,
    "teamId" TEXT NOT NULL,
    "startYear" INTEGER NOT NULL,
    "endYear" INTEGER,
    "realEndYear" INTEGER,
    "status" "TenureStatus" NOT NULL DEFAULT 'APPROVED',
    "firstName" TEXT,
    "lastName" TEXT,
    "personSlug" TEXT,
    "source" TEXT,
    "notes" TEXT,
    "proposalId" TEXT,
    "endedByProposalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CrewChiefTenure_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CrewChiefTenure_proposalId_key" ON "CrewChiefTenure"("proposalId");

-- CreateIndex
CREATE UNIQUE INDEX "CrewChiefTenure_endedByProposalId_key" ON "CrewChiefTenure"("endedByProposalId");

-- CreateIndex
CREATE INDEX "CrewChiefTenure_personId_idx" ON "CrewChiefTenure"("personId");

-- CreateIndex
CREATE INDEX "CrewChiefTenure_teamId_idx" ON "CrewChiefTenure"("teamId");

-- AddForeignKey
ALTER TABLE "CrewChiefTenure" ADD CONSTRAINT "CrewChiefTenure_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrewChiefTenure" ADD CONSTRAINT "CrewChiefTenure_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

