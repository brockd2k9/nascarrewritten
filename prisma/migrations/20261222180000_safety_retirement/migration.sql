ALTER TYPE "ConsequenceKind" ADD VALUE 'SAFETY_MEASURE' BEFORE 'OTHER';
ALTER TABLE "Person" ADD COLUMN "retiredAfterYear" INTEGER;
CREATE TABLE "SafetyMeasure" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "factor" DOUBLE PRECISION NOT NULL,
    "reason" TEXT,
    "personId" TEXT,
    "raceId" TEXT,
    "proposalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SafetyMeasure_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SafetyMeasure_key_key" ON "SafetyMeasure"("key");
CREATE UNIQUE INDEX "SafetyMeasure_proposalId_key" ON "SafetyMeasure"("proposalId");
