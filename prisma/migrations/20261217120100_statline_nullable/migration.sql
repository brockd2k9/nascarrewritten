-- AlterTable
ALTER TABLE "StatLine" ALTER COLUMN "championships" DROP NOT NULL,
ALTER COLUMN "longestWinStreak" DROP NOT NULL,
ALTER COLUMN "longestTop5Streak" DROP NOT NULL,
ALTER COLUMN "longestTop10Streak" DROP NOT NULL,
ALTER COLUMN "longestStartStreak" DROP NOT NULL,
ALTER COLUMN "winningSeasonStreak" DROP NOT NULL;

