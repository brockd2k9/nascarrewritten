DROP INDEX "SeasonPlanStanding_planId_personId_key";

DROP INDEX "SeasonPlanStanding_planId_position_key";

-- AlterTable
ALTER TABLE "SeasonPlanItem" ADD COLUMN     "seriesId" TEXT;

-- AlterTable
ALTER TABLE "SeasonPlanStanding" ADD COLUMN     "seriesId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "SeasonPlanStanding_planId_seriesId_position_key" ON "SeasonPlanStanding"("planId", "seriesId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "SeasonPlanStanding_planId_seriesId_personId_key" ON "SeasonPlanStanding"("planId", "seriesId", "personId");

-- AddForeignKey
ALTER TABLE "SeasonPlanStanding" ADD CONSTRAINT "SeasonPlanStanding_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Series"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonPlanItem" ADD CONSTRAINT "SeasonPlanItem_seriesId_fkey" FOREIGN KEY ("seriesId") REFERENCES "Series"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Premier-series rows have a null seriesId, which a plain unique index treats
-- as distinct: keep them unique with partial indexes (not expressible in the
-- Prisma schema; a later `migrate diff` will offer to drop them — keep them).
CREATE UNIQUE INDEX "SeasonPlanStanding_premier_position_key" ON "SeasonPlanStanding"("planId", "position") WHERE "seriesId" IS NULL;
CREATE UNIQUE INDEX "SeasonPlanStanding_premier_person_key" ON "SeasonPlanStanding"("planId", "personId") WHERE "seriesId" IS NULL;
