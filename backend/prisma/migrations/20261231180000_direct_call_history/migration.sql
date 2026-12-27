-- CreateTable
CREATE TABLE "DirectCall" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "callerId" TEXT NOT NULL,
    "calleeId" TEXT NOT NULL,
    "video" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'ringing',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "durationSec" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DirectCall_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DirectCall_callerId_startedAt_idx" ON "DirectCall"("callerId", "startedAt");

-- CreateIndex
CREATE INDEX "DirectCall_calleeId_startedAt_idx" ON "DirectCall"("calleeId", "startedAt");

-- CreateIndex
CREATE INDEX "DirectCall_orgId_startedAt_idx" ON "DirectCall"("orgId", "startedAt");

-- AddForeignKey
ALTER TABLE "DirectCall" ADD CONSTRAINT "DirectCall_callerId_fkey" FOREIGN KEY ("callerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DirectCall" ADD CONSTRAINT "DirectCall_calleeId_fkey" FOREIGN KEY ("calleeId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
