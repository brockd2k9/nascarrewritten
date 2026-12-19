-- CreateEnum
CREATE TYPE "StorylineKind" AS ENUM ('RIVALRY', 'STORYLINE', 'DEVELOPMENT');

-- AlterTable
ALTER TABLE "SeasonPlanItem" ADD COLUMN     "storylineId" TEXT;

-- CreateTable
CREATE TABLE "Storyline" (
    "id" TEXT NOT NULL,
    "kind" "StorylineKind" NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "notes" TEXT,
    "startYear" INTEGER NOT NULL,
    "endYear" INTEGER,
    "decision" "CanonDecisionStatus" NOT NULL DEFAULT 'PROPOSED',
    "decisionNote" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Storyline_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StorylineLink" (
    "id" TEXT NOT NULL,
    "storylineId" TEXT NOT NULL,
    "role" TEXT,
    "personId" TEXT,
    "teamId" TEXT,
    "manufacturerId" TEXT,
    "trackId" TEXT,
    "raceId" TEXT,
    "seasonId" TEXT,
    "documentId" TEXT,
    "divergenceNoteId" TEXT,

    CONSTRAINT "StorylineLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StorylineBeat" (
    "id" TEXT NOT NULL,
    "storylineId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "raceId" TEXT,
    "documentId" TEXT,
    "timelineEventId" TEXT,
    "divergenceNoteId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StorylineBeat_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Storyline_startYear_idx" ON "Storyline"("startYear");

-- CreateIndex
CREATE INDEX "StorylineLink_storylineId_idx" ON "StorylineLink"("storylineId");

-- CreateIndex
CREATE INDEX "StorylineLink_personId_idx" ON "StorylineLink"("personId");

-- CreateIndex
CREATE INDEX "StorylineLink_teamId_idx" ON "StorylineLink"("teamId");

-- CreateIndex
CREATE INDEX "StorylineBeat_storylineId_year_idx" ON "StorylineBeat"("storylineId", "year");

-- AddForeignKey
ALTER TABLE "SeasonPlanItem" ADD CONSTRAINT "SeasonPlanItem_storylineId_fkey" FOREIGN KEY ("storylineId") REFERENCES "Storyline"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Storyline" ADD CONSTRAINT "Storyline_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorylineLink" ADD CONSTRAINT "StorylineLink_storylineId_fkey" FOREIGN KEY ("storylineId") REFERENCES "Storyline"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorylineLink" ADD CONSTRAINT "StorylineLink_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorylineLink" ADD CONSTRAINT "StorylineLink_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorylineLink" ADD CONSTRAINT "StorylineLink_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorylineLink" ADD CONSTRAINT "StorylineLink_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorylineLink" ADD CONSTRAINT "StorylineLink_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorylineLink" ADD CONSTRAINT "StorylineLink_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorylineLink" ADD CONSTRAINT "StorylineLink_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ContentDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorylineLink" ADD CONSTRAINT "StorylineLink_divergenceNoteId_fkey" FOREIGN KEY ("divergenceNoteId") REFERENCES "DivergenceNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorylineBeat" ADD CONSTRAINT "StorylineBeat_storylineId_fkey" FOREIGN KEY ("storylineId") REFERENCES "Storyline"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorylineBeat" ADD CONSTRAINT "StorylineBeat_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorylineBeat" ADD CONSTRAINT "StorylineBeat_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ContentDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorylineBeat" ADD CONSTRAINT "StorylineBeat_timelineEventId_fkey" FOREIGN KEY ("timelineEventId") REFERENCES "TimelineEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StorylineBeat" ADD CONSTRAINT "StorylineBeat_divergenceNoteId_fkey" FOREIGN KEY ("divergenceNoteId") REFERENCES "DivergenceNote"("id") ON DELETE SET NULL ON UPDATE CASCADE;

