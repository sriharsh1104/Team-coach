-- AlterTable
ALTER TABLE "HealthGoal" ADD COLUMN "weightKg" DOUBLE PRECISION,
ADD COLUMN "currentStreak" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "longestStreak" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "lastStreakDay" TEXT;

-- AlterTable
ALTER TABLE "DailyHealthSample" ADD COLUMN "streakCounted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "notifiedPct" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "StepBadge" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "milestone" INTEGER NOT NULL,
    "earnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StepBadge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StepBadge_userId_milestone_key" ON "StepBadge"("userId", "milestone");

-- AddForeignKey
ALTER TABLE "StepBadge" ADD CONSTRAINT "StepBadge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
