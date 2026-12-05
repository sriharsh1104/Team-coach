ALTER TABLE "AuthSession" ADD COLUMN IF NOT EXISTS "installationId" TEXT;

CREATE INDEX IF NOT EXISTS "AuthSession_userId_installationId_revokedAt_idx"
  ON "AuthSession"("userId", "installationId", "revokedAt");
