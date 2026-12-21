-- AlterTable
ALTER TABLE "SimulationRun" ADD COLUMN     "appliedAt" TIMESTAMP(3),
ADD COLUMN     "appliedById" TEXT;

-- AddForeignKey
ALTER TABLE "SimulationRun" ADD CONSTRAINT "SimulationRun_appliedById_fkey" FOREIGN KEY ("appliedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
