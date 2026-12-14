-- Which earned badges appear next to a name. Default on so existing
-- creator / pro / owner marks keep showing until the person turns one off.
ALTER TABLE "User" ADD COLUMN "showCreatorBadge" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "User" ADD COLUMN "showProBadge" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "User" ADD COLUMN "showOwnerBadge" BOOLEAN NOT NULL DEFAULT true;
