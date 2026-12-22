-- CreateEnum
CREATE TYPE "SponsorStatus" AS ENUM ('PROPOSED', 'APPROVED', 'REJECTED');

-- AlterEnum
ALTER TYPE "ConsequenceKind" ADD VALUE 'SPONSORSHIP';

-- CreateTable
CREATE TABLE "Sponsor" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "industry" TEXT,
    "firstYear" INTEGER NOT NULL,
    "lastYear" INTEGER,
    "status" "SponsorStatus" NOT NULL DEFAULT 'PROPOSED',
    "source" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Sponsor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeamSponsorship" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "sponsorId" TEXT NOT NULL,
    "startYear" INTEGER NOT NULL,
    "endYear" INTEGER,
    "proposalId" TEXT,
    "endedByProposalId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamSponsorship_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Sponsor_slug_key" ON "Sponsor"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "TeamSponsorship_proposalId_key" ON "TeamSponsorship"("proposalId");

-- CreateIndex
CREATE UNIQUE INDEX "TeamSponsorship_endedByProposalId_key" ON "TeamSponsorship"("endedByProposalId");

-- CreateIndex
CREATE INDEX "TeamSponsorship_teamId_idx" ON "TeamSponsorship"("teamId");

-- CreateIndex
CREATE INDEX "TeamSponsorship_sponsorId_idx" ON "TeamSponsorship"("sponsorId");

-- AddForeignKey
ALTER TABLE "TeamSponsorship" ADD CONSTRAINT "TeamSponsorship_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamSponsorship" ADD CONSTRAINT "TeamSponsorship_sponsorId_fkey" FOREIGN KEY ("sponsorId") REFERENCES "Sponsor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

