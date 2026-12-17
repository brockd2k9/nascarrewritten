-- CreateEnum
CREATE TYPE "ArticleCategory" AS ENUM ('RACE_REPORT', 'DRIVER_NEWS', 'TEAM_NEWS', 'CHAMPIONSHIP_UPDATE', 'MANUFACTURER_NEWS', 'TRACK_NEWS', 'RULE_CHANGE', 'HISTORICAL_DEVELOPMENT', 'INTERVIEW', 'FEATURE');

-- CreateEnum
CREATE TYPE "MediaKind" AS ENUM ('DRIVER_PORTRAIT', 'RACE_PHOTO', 'VICTORY_LANE', 'TRACK_PHOTO', 'TEAM_PHOTO', 'ADVERTISEMENT', 'EDITORIAL', 'DOCUMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "MediaRole" AS ENUM ('PRIMARY', 'GALLERY');

-- CreateEnum
CREATE TYPE "TimelineCategory" AS ENUM ('CHAMPIONSHIP', 'MAJOR_VICTORY', 'DRIVER_DEBUT', 'RETIREMENT', 'TEAM_FORMATION', 'TEAM_DEVELOPMENT', 'TRACK_DEVELOPMENT', 'MANUFACTURER', 'RULE_CHANGE', 'RIVALRY', 'HISTORICAL_DEVELOPMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "FeatureSlotKind" AS ENUM ('FEATURED_STORY', 'DRIVER_SPOTLIGHT', 'RACE_OF_THE_WEEK', 'PHOTO_FEATURE', 'SEASON_RETROSPECTIVE', 'CHAMPIONSHIP_FEATURE', 'RIVALRY');

-- AlterTable
ALTER TABLE "ContentDocument" ADD COLUMN     "byline" TEXT,
ADD COLUMN     "category" "ArticleCategory",
ADD COLUMN     "factCheckedAt" TIMESTAMP(3),
ADD COLUMN     "factSnapshot" JSONB,
ADD COLUMN     "featured" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "needsReview" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "subtitle" TEXT,
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "ContentRevision" ADD COLUMN     "checks" JSONB,
ADD COLUMN     "sections" JSONB;

-- CreateTable
CREATE TABLE "ContentRelation" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "personId" TEXT,
    "teamId" TEXT,
    "trackId" TEXT,
    "manufacturerId" TEXT,
    "raceId" TEXT,
    "seasonId" TEXT,

    CONSTRAINT "ContentRelation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentReviewFlag" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reason" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "changeSetId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "resolution" TEXT,

    CONSTRAINT "ContentReviewFlag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaAsset" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "caption" TEXT,
    "kind" "MediaKind" NOT NULL DEFAULT 'OTHER',
    "year" INTEGER,
    "date" DATE,
    "datePrecision" "DatePrecision" NOT NULL DEFAULT 'UNKNOWN',
    "photographer" TEXT,
    "source" TEXT,
    "rights" TEXT,
    "notes" TEXT,
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "originalFilename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "uploadedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaLink" (
    "id" TEXT NOT NULL,
    "mediaId" TEXT NOT NULL,
    "role" "MediaRole" NOT NULL DEFAULT 'GALLERY',
    "caption" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "documentId" TEXT,
    "personId" TEXT,
    "teamId" TEXT,
    "trackId" TEXT,
    "manufacturerId" TEXT,
    "raceId" TEXT,
    "seasonId" TEXT,

    CONSTRAINT "MediaLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimelineEvent" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "date" DATE,
    "datePrecision" "DatePrecision" NOT NULL DEFAULT 'YEAR',
    "category" "TimelineCategory" NOT NULL DEFAULT 'HISTORICAL_DEVELOPMENT',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "importance" INTEGER NOT NULL DEFAULT 2,
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "personId" TEXT,
    "person2Id" TEXT,
    "teamId" TEXT,
    "trackId" TEXT,
    "manufacturerId" TEXT,
    "raceId" TEXT,
    "seasonId" TEXT,
    "documentId" TEXT,
    "divergenceNoteId" TEXT,
    "canonStatus" "CanonStatus" NOT NULL DEFAULT 'UNREVIEWED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimelineEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeatureSlot" (
    "id" TEXT NOT NULL,
    "kind" "FeatureSlotKind" NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "headline" TEXT,
    "blurb" TEXT,
    "documentId" TEXT,
    "personId" TEXT,
    "raceId" TEXT,
    "seasonId" TEXT,
    "mediaId" TEXT,
    "teamId" TEXT,
    "trackId" TEXT,
    "manufacturerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeatureSlot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContentRelation_documentId_idx" ON "ContentRelation"("documentId");

-- CreateIndex
CREATE INDEX "ContentRelation_personId_idx" ON "ContentRelation"("personId");

-- CreateIndex
CREATE INDEX "ContentRelation_teamId_idx" ON "ContentRelation"("teamId");

-- CreateIndex
CREATE INDEX "ContentRelation_trackId_idx" ON "ContentRelation"("trackId");

-- CreateIndex
CREATE INDEX "ContentRelation_manufacturerId_idx" ON "ContentRelation"("manufacturerId");

-- CreateIndex
CREATE INDEX "ContentRelation_raceId_idx" ON "ContentRelation"("raceId");

-- CreateIndex
CREATE INDEX "ContentRelation_seasonId_idx" ON "ContentRelation"("seasonId");

-- CreateIndex
CREATE INDEX "ContentReviewFlag_documentId_resolvedAt_idx" ON "ContentReviewFlag"("documentId", "resolvedAt");

-- CreateIndex
CREATE INDEX "ContentReviewFlag_resolvedAt_idx" ON "ContentReviewFlag"("resolvedAt");

-- CreateIndex
CREATE UNIQUE INDEX "MediaAsset_slug_key" ON "MediaAsset"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "MediaAsset_sha256_key" ON "MediaAsset"("sha256");

-- CreateIndex
CREATE UNIQUE INDEX "MediaAsset_storageKey_key" ON "MediaAsset"("storageKey");

-- CreateIndex
CREATE INDEX "MediaAsset_kind_year_idx" ON "MediaAsset"("kind", "year");

-- CreateIndex
CREATE INDEX "MediaLink_mediaId_idx" ON "MediaLink"("mediaId");

-- CreateIndex
CREATE INDEX "MediaLink_documentId_idx" ON "MediaLink"("documentId");

-- CreateIndex
CREATE INDEX "MediaLink_personId_idx" ON "MediaLink"("personId");

-- CreateIndex
CREATE INDEX "MediaLink_teamId_idx" ON "MediaLink"("teamId");

-- CreateIndex
CREATE INDEX "MediaLink_trackId_idx" ON "MediaLink"("trackId");

-- CreateIndex
CREATE INDEX "MediaLink_raceId_idx" ON "MediaLink"("raceId");

-- CreateIndex
CREATE INDEX "MediaLink_seasonId_idx" ON "MediaLink"("seasonId");

-- CreateIndex
CREATE INDEX "TimelineEvent_year_date_idx" ON "TimelineEvent"("year", "date");

-- CreateIndex
CREATE INDEX "TimelineEvent_category_idx" ON "TimelineEvent"("category");

-- CreateIndex
CREATE INDEX "FeatureSlot_kind_sortOrder_idx" ON "FeatureSlot"("kind", "sortOrder");

-- AddForeignKey
ALTER TABLE "ContentRelation" ADD CONSTRAINT "ContentRelation_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ContentDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentRelation" ADD CONSTRAINT "ContentRelation_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentRelation" ADD CONSTRAINT "ContentRelation_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentRelation" ADD CONSTRAINT "ContentRelation_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentRelation" ADD CONSTRAINT "ContentRelation_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentRelation" ADD CONSTRAINT "ContentRelation_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentRelation" ADD CONSTRAINT "ContentRelation_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentReviewFlag" ADD CONSTRAINT "ContentReviewFlag_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ContentDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentReviewFlag" ADD CONSTRAINT "ContentReviewFlag_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaAsset" ADD CONSTRAINT "MediaAsset_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "AdminUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaLink" ADD CONSTRAINT "MediaLink_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "MediaAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaLink" ADD CONSTRAINT "MediaLink_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ContentDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaLink" ADD CONSTRAINT "MediaLink_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaLink" ADD CONSTRAINT "MediaLink_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaLink" ADD CONSTRAINT "MediaLink_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaLink" ADD CONSTRAINT "MediaLink_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaLink" ADD CONSTRAINT "MediaLink_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaLink" ADD CONSTRAINT "MediaLink_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimelineEvent" ADD CONSTRAINT "TimelineEvent_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimelineEvent" ADD CONSTRAINT "TimelineEvent_person2Id_fkey" FOREIGN KEY ("person2Id") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimelineEvent" ADD CONSTRAINT "TimelineEvent_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimelineEvent" ADD CONSTRAINT "TimelineEvent_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimelineEvent" ADD CONSTRAINT "TimelineEvent_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimelineEvent" ADD CONSTRAINT "TimelineEvent_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimelineEvent" ADD CONSTRAINT "TimelineEvent_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimelineEvent" ADD CONSTRAINT "TimelineEvent_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ContentDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimelineEvent" ADD CONSTRAINT "TimelineEvent_divergenceNoteId_fkey" FOREIGN KEY ("divergenceNoteId") REFERENCES "DivergenceNote"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeatureSlot" ADD CONSTRAINT "FeatureSlot_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "ContentDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeatureSlot" ADD CONSTRAINT "FeatureSlot_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeatureSlot" ADD CONSTRAINT "FeatureSlot_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "Race"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeatureSlot" ADD CONSTRAINT "FeatureSlot_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "Season"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeatureSlot" ADD CONSTRAINT "FeatureSlot_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "MediaAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeatureSlot" ADD CONSTRAINT "FeatureSlot_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeatureSlot" ADD CONSTRAINT "FeatureSlot_trackId_fkey" FOREIGN KEY ("trackId") REFERENCES "Track"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeatureSlot" ADD CONSTRAINT "FeatureSlot_manufacturerId_fkey" FOREIGN KEY ("manufacturerId") REFERENCES "Manufacturer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

