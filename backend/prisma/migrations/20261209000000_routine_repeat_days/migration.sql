-- AlterTable
ALTER TABLE "RoutineItem" ADD COLUMN     "daysOfWeek" INTEGER[] DEFAULT ARRAY[0, 1, 2, 3, 4, 5, 6]::INTEGER[],
ADD COLUMN     "startDate" TEXT NOT NULL DEFAULT '1970-01-01';
