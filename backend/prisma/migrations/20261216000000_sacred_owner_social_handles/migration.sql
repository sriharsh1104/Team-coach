-- Re-assert Sacred Esports org socials (idempotent) and seed the owner's
-- personal social handles from the same public Sacred links.
UPDATE "Org"
SET
  "contactEmail" = 'sacredesportsss@gmail.com',
  "instagramUrl" = 'https://www.instagram.com/sacredesportss',
  "discordUrl" = 'https://discord.gg/mUES4kcAE',
  "youtubeUrl" = 'https://www.youtube.com/channel/UC_SatA-81Ycr3gpQnqRix3g',
  "kickUrl" = 'https://kick.com/sacred-esports',
  "telegramUrl" = 'https://t.me/Sacredesports'
WHERE lower("name") = 'sacred esports';

UPDATE "User" u
SET
  "instagramUrl" = 'https://www.instagram.com/sacredesportss',
  "discordUrl" = 'https://discord.gg/mUES4kcAE',
  "youtubeUrl" = 'https://www.youtube.com/channel/UC_SatA-81Ycr3gpQnqRix3g',
  "kickUrl" = 'https://kick.com/sacred-esports'
FROM "Membership" m
JOIN "Org" o ON o.id = m."orgId"
WHERE m."userId" = u.id
  AND m."isOwner" = true
  AND lower(o.name) = 'sacred esports';
