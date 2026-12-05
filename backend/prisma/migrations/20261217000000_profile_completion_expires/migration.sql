-- Deadline for finishing IGN+UID after a new signup / Google create.
-- Incomplete accounts past this are deleted so the email can be reused.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "profileCompletionExpiresAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "User_profileCompletionExpiresAt_idx"
  ON "User"("profileCompletionExpiresAt");
