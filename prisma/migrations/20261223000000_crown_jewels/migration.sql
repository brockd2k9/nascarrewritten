-- CreateEnum
CREATE TYPE "CrownJewel" AS ENUM ('DAYTONA_500', 'SOUTHERN_500', 'WORLD_600', 'TALLADEGA_500', 'BRICKYARD_400', 'NONE');

-- AlterTable
ALTER TABLE "Race" ADD COLUMN "crownJewel" "CrownJewel";
