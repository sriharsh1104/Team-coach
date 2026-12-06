-- AlterTable
ALTER TABLE "OrgAchievement" ADD COLUMN "sourceScrimEventId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "OrgAchievement_sourceScrimEventId_key" ON "OrgAchievement"("sourceScrimEventId");
