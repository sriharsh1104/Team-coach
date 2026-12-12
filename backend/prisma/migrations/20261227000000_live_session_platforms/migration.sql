-- AlterTable
ALTER TABLE "LiveSession" ADD COLUMN "platforms" TEXT[] DEFAULT ARRAY[]::TEXT[];
