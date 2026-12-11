-- CreateTable
CREATE TABLE "VoiceBan" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "room" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "bannedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VoiceBan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "VoiceBan_userId_idx" ON "VoiceBan"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "VoiceBan_orgId_room_userId_key" ON "VoiceBan"("orgId", "room", "userId");

-- AddForeignKey
ALTER TABLE "VoiceBan" ADD CONSTRAINT "VoiceBan_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Org"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VoiceBan" ADD CONSTRAINT "VoiceBan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
