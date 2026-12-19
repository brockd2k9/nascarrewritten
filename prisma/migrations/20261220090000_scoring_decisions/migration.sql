-- CreateEnum
CREATE TYPE "PoleMethod" AS ENUM ('QUALIFYING', 'POINTS', 'DRAW', 'OTHER');

-- AlterTable
ALTER TABLE "EntryStat" ADD COLUMN     "driverMaxPoints" DECIMAL(9,2),
ADD COLUMN     "ownerMaxPoints" DECIMAL(9,2);

-- AlterTable
ALTER TABLE "Race" ADD COLUMN     "lapLeadersComplete" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "mostLapsLedEntryId" TEXT,
ADD COLUMN     "poleMethod" "PoleMethod" NOT NULL DEFAULT 'QUALIFYING';

-- AlterTable
ALTER TABLE "RaceEntry" ADD COLUMN     "ledLap" BOOLEAN;

-- AlterTable
ALTER TABLE "StandingsRow" ADD COLUMN     "maxPoints" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- CreateIndex
CREATE UNIQUE INDEX "Race_mostLapsLedEntryId_key" ON "Race"("mostLapsLedEntryId");

-- AddForeignKey
ALTER TABLE "Race" ADD CONSTRAINT "Race_mostLapsLedEntryId_fkey" FOREIGN KEY ("mostLapsLedEntryId") REFERENCES "RaceEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

