-- Owner-assigned staff roles (manager / editor) and whether those badges show.
CREATE TYPE "StaffRole" AS ENUM ('MANAGER', 'EDITOR');

CREATE TABLE "OrgStaff" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" "StaffRole" NOT NULL,
  "addedById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "OrgStaff_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OrgStaff_orgId_userId_key" ON "OrgStaff"("orgId", "userId");
CREATE INDEX "OrgStaff_orgId_role_idx" ON "OrgStaff"("orgId", "role");

ALTER TABLE "OrgStaff" ADD CONSTRAINT "OrgStaff_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Org"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrgStaff" ADD CONSTRAINT "OrgStaff_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrgStaff" ADD CONSTRAINT "OrgStaff_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "User" ADD COLUMN "showManagerBadge" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "User" ADD COLUMN "showEditorBadge" BOOLEAN NOT NULL DEFAULT true;
