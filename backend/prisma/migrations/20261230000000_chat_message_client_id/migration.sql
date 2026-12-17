-- Durable client id so a retry after ack timeout does not create a second bubble.
ALTER TABLE "ChatMessage" ADD COLUMN "clientId" VARCHAR(80);

CREATE UNIQUE INDEX "ChatMessage_senderId_clientId_key" ON "ChatMessage"("senderId", "clientId");

CREATE INDEX "ChatMessage_orgId_channelKey_createdAt_id_idx" ON "ChatMessage"("orgId", "channelKey", "createdAt", "id");
