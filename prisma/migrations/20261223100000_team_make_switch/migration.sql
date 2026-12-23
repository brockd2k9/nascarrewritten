-- CreateTable
CREATE TABLE "TeamMakeSwitch" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "fromManufacturerId" TEXT,
    "toManufacturerId" TEXT NOT NULL,
    "proposalId" TEXT,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamMakeSwitch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TeamMakeSwitch_proposalId_key" ON "TeamMakeSwitch"("proposalId");

-- CreateIndex
CREATE INDEX "TeamMakeSwitch_year_idx" ON "TeamMakeSwitch"("year");

-- CreateIndex
CREATE UNIQUE INDEX "TeamMakeSwitch_teamId_year_key" ON "TeamMakeSwitch"("teamId", "year");

-- AddForeignKey
ALTER TABLE "TeamMakeSwitch" ADD CONSTRAINT "TeamMakeSwitch_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamMakeSwitch" ADD CONSTRAINT "TeamMakeSwitch_fromManufacturerId_fkey" FOREIGN KEY ("fromManufacturerId") REFERENCES "Manufacturer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamMakeSwitch" ADD CONSTRAINT "TeamMakeSwitch_toManufacturerId_fkey" FOREIGN KEY ("toManufacturerId") REFERENCES "Manufacturer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

