-- A driver's default article picture, and the site's default article picture.
ALTER TYPE "MediaRole" ADD VALUE 'ARTICLE';

ALTER TABLE "UniverseSetting" ADD COLUMN "defaultArticleMediaId" TEXT;
ALTER TABLE "UniverseSetting" ADD CONSTRAINT "UniverseSetting_defaultArticleMediaId_fkey" FOREIGN KEY ("defaultArticleMediaId") REFERENCES "MediaAsset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
