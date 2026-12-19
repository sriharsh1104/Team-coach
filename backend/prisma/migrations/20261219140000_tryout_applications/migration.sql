-- CreateEnum
CREATE TYPE "TryoutApplicationStatus" AS ENUM ('PENDING', 'REVIEWED');

-- CreateTable
CREATE TABLE "TryoutApplication" (
    "id" TEXT NOT NULL,
    "ign" TEXT NOT NULL,
    "realName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "contact" TEXT NOT NULL,
    "uid" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "clipsUrl" TEXT NOT NULL,
    "status" "TryoutApplicationStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "TryoutApplication_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TryoutApplication_status_createdAt_idx" ON "TryoutApplication"("status", "createdAt");

-- CreateIndex
CREATE INDEX "TryoutApplication_email_idx" ON "TryoutApplication"("email");
