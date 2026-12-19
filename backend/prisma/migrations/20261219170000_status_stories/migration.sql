-- CreateEnum
CREATE TYPE "StatusKind" AS ENUM ('TEXT', 'IMAGE', 'VIDEO', 'GIF');

-- CreateEnum
CREATE TYPE "StatusAudienceMode" AS ENUM ('CONTACTS', 'CONTACTS_EXCEPT', 'ONLY_SHARE_WITH');

-- DropIndex
DROP INDEX IF EXISTS "UserStatus_userId_key";

-- AlterTable
ALTER TABLE "UserStatus"
  ADD COLUMN "kind" "StatusKind" NOT NULL DEFAULT 'TEXT',
  ADD COLUMN "caption" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "mediaFileKey" TEXT,
  ADD COLUMN "mediaMime" TEXT,
  ADD COLUMN "gifUrl" TEXT,
  ADD COLUMN "backgroundColor" TEXT,
  ADD COLUMN "fontStyle" TEXT,
  ADD COLUMN "textAlign" TEXT,
  ADD COLUMN "overlaysJson" TEXT,
  ADD COLUMN "audienceMode" "StatusAudienceMode" NOT NULL DEFAULT 'CONTACTS',
  ADD COLUMN "audienceUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "allowReshare" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "sourceStatusId" TEXT,
  ADD COLUMN "clientId" TEXT,
  ADD COLUMN "deletedAt" TIMESTAMP(3);

UPDATE "UserStatus"
SET "mediaFileKey" = "imageFileKey",
    "kind" = 'IMAGE'
WHERE "imageFileKey" IS NOT NULL;

-- CreateTable
CREATE TABLE "StatusPrivacy" (
    "userId" TEXT NOT NULL,
    "mode" "StatusAudienceMode" NOT NULL DEFAULT 'CONTACTS',
    "audienceUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "hideReadReceipts" BOOLEAN NOT NULL DEFAULT false,
    "notifyNewStatus" BOOLEAN NOT NULL DEFAULT true,
    "notifyMentions" BOOLEAN NOT NULL DEFAULT true,
    "notifyReactions" BOOLEAN NOT NULL DEFAULT true,
    "notifyReplies" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StatusPrivacy_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "StatusView" (
    "id" TEXT NOT NULL,
    "statusId" TEXT NOT NULL,
    "viewerId" TEXT NOT NULL,
    "viewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StatusView_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StatusReaction" (
    "id" TEXT NOT NULL,
    "statusId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "emoji" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StatusReaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StatusMention" (
    "id" TEXT NOT NULL,
    "statusId" TEXT NOT NULL,
    "mentionedUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StatusMention_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StatusMute" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "mutedUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StatusMute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StatusReply" (
    "id" TEXT NOT NULL,
    "statusId" TEXT NOT NULL,
    "fromUserId" TEXT NOT NULL,
    "messageId" TEXT,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StatusReply_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StatusReport" (
    "id" TEXT NOT NULL,
    "statusId" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StatusReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "UserStatus_userId_clientId_key" ON "UserStatus"("userId", "clientId");

-- CreateIndex
CREATE INDEX "UserStatus_userId_createdAt_idx" ON "UserStatus"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "UserStatus_mediaFileKey_idx" ON "UserStatus"("mediaFileKey");

-- CreateIndex
CREATE INDEX "UserStatus_imageFileKey_idx" ON "UserStatus"("imageFileKey");

-- CreateIndex
CREATE UNIQUE INDEX "StatusView_statusId_viewerId_key" ON "StatusView"("statusId", "viewerId");

-- CreateIndex
CREATE INDEX "StatusView_viewerId_idx" ON "StatusView"("viewerId");

-- CreateIndex
CREATE UNIQUE INDEX "StatusReaction_statusId_userId_key" ON "StatusReaction"("statusId", "userId");

-- CreateIndex
CREATE INDEX "StatusReaction_statusId_idx" ON "StatusReaction"("statusId");

-- CreateIndex
CREATE UNIQUE INDEX "StatusMention_statusId_mentionedUserId_key" ON "StatusMention"("statusId", "mentionedUserId");

-- CreateIndex
CREATE INDEX "StatusMention_mentionedUserId_idx" ON "StatusMention"("mentionedUserId");

-- CreateIndex
CREATE UNIQUE INDEX "StatusMute_userId_mutedUserId_key" ON "StatusMute"("userId", "mutedUserId");

-- CreateIndex
CREATE INDEX "StatusMute_mutedUserId_idx" ON "StatusMute"("mutedUserId");

-- CreateIndex
CREATE INDEX "StatusReply_statusId_createdAt_idx" ON "StatusReply"("statusId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "StatusReport_statusId_reporterId_key" ON "StatusReport"("statusId", "reporterId");

-- AddForeignKey
ALTER TABLE "StatusPrivacy" ADD CONSTRAINT "StatusPrivacy_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatusView" ADD CONSTRAINT "StatusView_statusId_fkey" FOREIGN KEY ("statusId") REFERENCES "UserStatus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatusView" ADD CONSTRAINT "StatusView_viewerId_fkey" FOREIGN KEY ("viewerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatusReaction" ADD CONSTRAINT "StatusReaction_statusId_fkey" FOREIGN KEY ("statusId") REFERENCES "UserStatus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatusReaction" ADD CONSTRAINT "StatusReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatusMention" ADD CONSTRAINT "StatusMention_statusId_fkey" FOREIGN KEY ("statusId") REFERENCES "UserStatus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatusMention" ADD CONSTRAINT "StatusMention_mentionedUserId_fkey" FOREIGN KEY ("mentionedUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatusMute" ADD CONSTRAINT "StatusMute_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatusMute" ADD CONSTRAINT "StatusMute_mutedUserId_fkey" FOREIGN KEY ("mutedUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatusReply" ADD CONSTRAINT "StatusReply_statusId_fkey" FOREIGN KEY ("statusId") REFERENCES "UserStatus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatusReply" ADD CONSTRAINT "StatusReply_fromUserId_fkey" FOREIGN KEY ("fromUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatusReport" ADD CONSTRAINT "StatusReport_statusId_fkey" FOREIGN KEY ("statusId") REFERENCES "UserStatus"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StatusReport" ADD CONSTRAINT "StatusReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
