-- AlterTable
ALTER TABLE "User" ADD COLUMN "chatPublicKey" TEXT;

-- AlterTable
ALTER TABLE "ChatMessage" ADD COLUMN "viewOnce" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ChatMessage" ADD COLUMN "encrypted" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ChatViewOnceOpen" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatViewOnceOpen_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatDmEncryption" (
    "orgId" TEXT NOT NULL,
    "channelKey" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChatDmEncryption_pkey" PRIMARY KEY ("orgId","channelKey")
);

-- CreateIndex
CREATE UNIQUE INDEX "ChatViewOnceOpen_messageId_userId_key" ON "ChatViewOnceOpen"("messageId", "userId");

-- CreateIndex
CREATE INDEX "ChatViewOnceOpen_userId_idx" ON "ChatViewOnceOpen"("userId");

-- AddForeignKey
ALTER TABLE "ChatViewOnceOpen" ADD CONSTRAINT "ChatViewOnceOpen_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "ChatMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatViewOnceOpen" ADD CONSTRAINT "ChatViewOnceOpen_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
