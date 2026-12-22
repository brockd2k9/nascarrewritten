-- CreateEnum
CREATE TYPE "PersonLinkType" AS ENUM ('PARENT_OF', 'SIBLING_OF', 'SPOUSE_OF');

-- CreateEnum
CREATE TYPE "LinkStatus" AS ENUM ('PROPOSED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "RippleStatus" AS ENUM ('OPEN', 'RESOLVED');

-- CreateTable
CREATE TABLE "PersonLink" (
    "id" TEXT NOT NULL,
    "personAId" TEXT NOT NULL,
    "personBId" TEXT NOT NULL,
    "type" "PersonLinkType" NOT NULL,
    "status" "LinkStatus" NOT NULL DEFAULT 'PROPOSED',
    "source" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PersonLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RippleQuestion" (
    "id" TEXT NOT NULL,
    "autoKey" TEXT NOT NULL,
    "causeKind" TEXT NOT NULL,
    "causePersonId" TEXT,
    "causeYear" INTEGER NOT NULL,
    "subjectPersonId" TEXT,
    "subjectTeamId" TEXT,
    "year" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "connection" TEXT NOT NULL,
    "options" JSONB NOT NULL,
    "status" "RippleStatus" NOT NULL DEFAULT 'OPEN',
    "chosenKey" TEXT,
    "note" TEXT,
    "resultProposalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "RippleQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PersonLink_personBId_idx" ON "PersonLink"("personBId");

-- CreateIndex
CREATE UNIQUE INDEX "PersonLink_personAId_personBId_type_key" ON "PersonLink"("personAId", "personBId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "RippleQuestion_autoKey_key" ON "RippleQuestion"("autoKey");

-- CreateIndex
CREATE INDEX "RippleQuestion_year_status_idx" ON "RippleQuestion"("year", "status");

-- AddForeignKey
ALTER TABLE "PersonLink" ADD CONSTRAINT "PersonLink_personAId_fkey" FOREIGN KEY ("personAId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonLink" ADD CONSTRAINT "PersonLink_personBId_fkey" FOREIGN KEY ("personBId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RippleQuestion" ADD CONSTRAINT "RippleQuestion_causePersonId_fkey" FOREIGN KEY ("causePersonId") REFERENCES "Person"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RippleQuestion" ADD CONSTRAINT "RippleQuestion_subjectPersonId_fkey" FOREIGN KEY ("subjectPersonId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RippleQuestion" ADD CONSTRAINT "RippleQuestion_subjectTeamId_fkey" FOREIGN KEY ("subjectTeamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

