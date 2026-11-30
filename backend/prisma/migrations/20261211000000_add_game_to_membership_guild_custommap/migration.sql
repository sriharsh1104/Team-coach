-- AlterTable
ALTER TABLE "GuildMembership" ADD COLUMN     "game" TEXT NOT NULL DEFAULT 'FREE_FIRE';

-- AlterTable
ALTER TABLE "Membership" ADD COLUMN     "game" TEXT NOT NULL DEFAULT 'FREE_FIRE';

-- AlterTable
ALTER TABLE "OrgCustomMap" ADD COLUMN     "game" TEXT NOT NULL DEFAULT 'FREE_FIRE';

-- CreateIndex
CREATE INDEX "OrgCustomMap_orgId_game_idx" ON "OrgCustomMap"("orgId", "game");

