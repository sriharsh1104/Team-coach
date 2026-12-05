-- Optional logo attached while an org-creation request is pending.
ALTER TABLE "OrgCreationRequest" ADD COLUMN IF NOT EXISTS "logoFileKey" TEXT;
ALTER TABLE "OrgCreationRequest" ADD COLUMN IF NOT EXISTS "logoUrl" TEXT;
