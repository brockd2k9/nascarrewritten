-- CreateEnum
CREATE TYPE "FactoryMove" AS ENUM ('ENTER', 'WITHDRAW');

-- CreateTable
CREATE TABLE "ManufacturerChange" (
    "id" TEXT NOT NULL,
    "manufacturerId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "move" "FactoryMove" NOT NULL,
    "teamId" TEXT,
    "proposalId" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ManufacturerChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ManufacturerChange_proposalId_key" ON "ManufacturerChange"("proposalId");

-- CreateIndex
CREATE INDEX "ManufacturerChange_manufacturerId_idx" ON "ManufacturerChange"("manufacturerId");

-- AddForeignKey
ALTER TABLE "ManufacturerChange" ADD CONSTRAINT "ManufacturerChange_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ManufacturerChange" ADD CONSTRAINT "ManufacturerChange_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

