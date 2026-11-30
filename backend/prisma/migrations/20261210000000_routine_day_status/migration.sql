-- CreateEnum
CREATE TYPE "RoutineDayStatus" AS ENUM ('DONE', 'SKIPPED');

-- AlterTable
ALTER TABLE "RoutineCompletion" ADD COLUMN "status" "RoutineDayStatus" NOT NULL DEFAULT 'DONE';
