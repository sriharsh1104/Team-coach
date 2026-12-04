-- Per-org social / contact handles (no global Sacred default in the app).
ALTER TABLE "Org" ADD COLUMN IF NOT EXISTS "contactEmail" TEXT;
ALTER TABLE "Org" ADD COLUMN IF NOT EXISTS "instagramUrl" TEXT;
ALTER TABLE "Org" ADD COLUMN IF NOT EXISTS "discordUrl" TEXT;
ALTER TABLE "Org" ADD COLUMN IF NOT EXISTS "youtubeUrl" TEXT;
ALTER TABLE "Org" ADD COLUMN IF NOT EXISTS "kickUrl" TEXT;
ALTER TABLE "Org" ADD COLUMN IF NOT EXISTS "telegramUrl" TEXT;

-- Seed Sacred Esports (case-insensitive name match).
UPDATE "Org"
SET
  "contactEmail" = 'sacredesportsss@gmail.com',
  "instagramUrl" = 'https://www.instagram.com/sacredesportss',
  "discordUrl" = 'https://discord.gg/mUES4kcAE',
  "youtubeUrl" = 'https://www.youtube.com/channel/UC_SatA-81Ycr3gpQnqRix3g',
  "kickUrl" = 'https://kick.com/sacred-esports',
  "telegramUrl" = 'https://t.me/Sacredesports'
WHERE lower("name") = 'sacred esports';
