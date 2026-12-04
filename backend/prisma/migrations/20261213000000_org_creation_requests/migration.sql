-- CreateEnum
CREATE TYPE "OrgCreationRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateTable
CREATE TABLE "OrgCreationRequest" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "game" TEXT NOT NULL DEFAULT 'FREE_FIRE',
    "freeFireGuildId" TEXT,
    "role" "MembershipRole",
    "status" "OrgCreationRequestStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "rejectReason" TEXT,
    "createdOrgId" TEXT,

    CONSTRAINT "OrgCreationRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrgCreationRequest_createdOrgId_key" ON "OrgCreationRequest"("createdOrgId");

-- CreateIndex
CREATE INDEX "OrgCreationRequest_status_createdAt_idx" ON "OrgCreationRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "OrgCreationRequest_userId_status_idx" ON "OrgCreationRequest"("userId", "status");

-- AddForeignKey
ALTER TABLE "OrgCreationRequest" ADD CONSTRAINT "OrgCreationRequest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgCreationRequest" ADD CONSTRAINT "OrgCreationRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrgCreationRequest" ADD CONSTRAINT "OrgCreationRequest_createdOrgId_fkey" FOREIGN KEY ("createdOrgId") REFERENCES "Org"("id") ON DELETE SET NULL ON UPDATE CASCADE;
