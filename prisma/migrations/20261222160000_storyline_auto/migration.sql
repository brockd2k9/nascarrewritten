ALTER TABLE "Storyline" ADD COLUMN "autoKey" TEXT, ADD COLUMN "sourceRunId" TEXT;
CREATE UNIQUE INDEX "Storyline_autoKey_key" ON "Storyline"("autoKey");
ALTER TABLE "Storyline" ADD CONSTRAINT "Storyline_sourceRunId_fkey" FOREIGN KEY ("sourceRunId") REFERENCES "SimulationRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;
