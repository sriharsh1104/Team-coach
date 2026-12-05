-- One-time primary game chosen at profile completion. Locked for the member;
-- org owner can move them via /orgs/members/game.
ALTER TABLE "User" ADD COLUMN "primaryGame" TEXT;

-- Existing complete Free Fire profiles already satisfy the gate — pin them.
UPDATE "User"
SET "primaryGame" = 'FREE_FIRE'
WHERE "primaryGame" IS NULL
  AND "inGameName" IS NOT NULL
  AND "inGameUid" IS NOT NULL;
