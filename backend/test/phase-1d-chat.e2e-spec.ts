import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { Socket } from 'socket.io-client';
import {
  createTestApp,
  getPrisma,
  resetDatabase,
  listenOnEphemeralPort,
} from './utils/test-app';
import { signup, createOrgAs, joinOrgAs, TINY_JPEG } from './utils/fixtures';
import {
  connectSocket,
  connectAndExpectRejection,
  connectViaQueryTokenAndExpectRejection,
  emitAck,
  waitForEvent,
  assertNoEvent,
} from './utils/socket-helpers';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Phase 1D — Chat (e2e)', () => {
  let app: INestApplication;
  let server: any;
  let baseUrl: string;
  let prisma: PrismaService;
  const openSockets: Socket[] = [];

  beforeAll(async () => {
    app = await createTestApp();
    server = app.getHttpServer();
    baseUrl = await listenOnEphemeralPort(app);
    prisma = getPrisma(app);
  });

  afterAll(async () => {
    await resetDatabase(prisma);
    await app.close();
  });

  afterEach(async () => {
    for (const socket of openSockets) socket.disconnect();
    openSockets.length = 0;
    await resetDatabase(prisma);
  });

  async function setUpOrgWithPlayer() {
    const coach = await signup(server, { name: 'Coach' });
    const org = await createOrgAs(server, coach.accessToken, 'COACH');
    const player = await signup(server, { name: 'Player' });
    await joinOrgAs(server, player.accessToken, org.rosterCode);
    return { coach, org, player };
  }

  describe("GET /chat/messages respects the org's historyVisibleToNewMembers setting", () => {
    it('hides messages from before a member joined once the owner turns history off, and restores them when turned back on', async () => {
      const coach = await signup(server, { name: 'Coach' });
      const org = await createOrgAs(server, coach.accessToken, 'COACH');

      const beforeMessage = await prisma.chatMessage.create({
        data: {
          orgId: org.id,
          channelKey: 'org',
          senderId: coach.user.id,
          text: 'before you joined',
        },
      });

      await request(server)
        .patch('/orgs/settings')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .send({ historyVisibleToNewMembers: false })
        .expect(200);

      const player = await signup(server, { name: 'Player' });
      await joinOrgAs(server, player.accessToken, org.rosterCode);

      const afterMessage = await prisma.chatMessage.create({
        data: {
          orgId: org.id,
          channelKey: 'org',
          senderId: coach.user.id,
          text: 'after you joined',
        },
      });

      const restricted = await request(server)
        .get('/chat/messages')
        .set('Authorization', `Bearer ${player.accessToken}`)
        .expect(200);
      const restrictedIds = restricted.body.map((m: any) => m.id);
      expect(restrictedIds).not.toContain(beforeMessage.id);
      expect(restrictedIds).toContain(afterMessage.id);

      // The coach (who was there from the start) always sees everything —
      // the cutoff is relative to each member's own join date.
      const coachView = await request(server)
        .get('/chat/messages')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      const coachIds = coachView.body.map((m: any) => m.id);
      expect(coachIds).toContain(beforeMessage.id);
      expect(coachIds).toContain(afterMessage.id);

      await request(server)
        .patch('/orgs/settings')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .send({ historyVisibleToNewMembers: true })
        .expect(200);

      const restored = await request(server)
        .get('/chat/messages')
        .set('Authorization', `Bearer ${player.accessToken}`)
        .expect(200);
      const restoredIds = restored.body.map((m: any) => m.id);
      expect(restoredIds).toContain(beforeMessage.id);
      expect(restoredIds).toContain(afterMessage.id);
    });

    it('never restricts a DM channel, even when the org setting is off', async () => {
      const { coach, player } = await setUpOrgWithPlayer();
      const org = await request(server)
        .get('/orgs/me')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      await request(server)
        .patch('/orgs/settings')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .send({ historyVisibleToNewMembers: false })
        .expect(200);

      const dmChannelKey = [coach.user.id, player.user.id].sort().join(':');
      const message = await prisma.chatMessage.create({
        data: {
          orgId: org.body.id,
          channelKey: `dm:${dmChannelKey}`,
          senderId: coach.user.id,
          text: 'old dm message',
          createdAt: new Date(Date.now() - 60 * 60 * 1000),
        },
      });

      const res = await request(server)
        .get('/chat/messages')
        .query({ channelKey: `dm:${dmChannelKey}` })
        .set('Authorization', `Bearer ${player.accessToken}`)
        .expect(200);
      expect(res.body.map((m: any) => m.id)).toContain(message.id);
    });
  });

  describe('POST /chat/media (mirrors into the Media feed)', () => {
    it('uploading an image in chat also creates a Media feed entry, reachable via GET /media', async () => {
      const { coach } = await setUpOrgWithPlayer();

      const upload = await request(server)
        .post('/chat/media')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .attach('file', TINY_JPEG, {
          filename: 'shot.jpg',
          contentType: 'image/jpeg',
        })
        .expect(201);
      expect(upload.body.mediaUrl).toContain('/chat/files/');
      expect(upload.body.mediaPostId).toEqual(expect.any(String));
      expect(upload.body.fileKey).toEqual(expect.any(String));

      const media = await request(server)
        .get('/media')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      expect(media.body).toHaveLength(1);
      expect(media.body[0]).toMatchObject({
        id: upload.body.mediaPostId,
        type: 'IMAGE',
        uploaderName: 'Coach',
      });
      expect(media.body[0].url).toContain('/media/files/');
    });

    it('deleting a chat photo also removes it from the Media feed and chat media gallery', async () => {
      const { coach, player } = await setUpOrgWithPlayer();

      const upload = await request(server)
        .post('/chat/media')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .attach('file', TINY_JPEG, {
          filename: 'shot.jpg',
          contentType: 'image/jpeg',
        })
        .expect(201);

      const sent = await request(server)
        .post('/chat/messages')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .send({
          channelKey: 'org',
          mediaUrl: upload.body.mediaUrl,
          mediaType: 'IMAGE',
        })
        .expect(201);

      await request(server)
        .post('/chat/messages/delete')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .send({ ids: [sent.body.id] })
        .expect(201);

      const feed = await request(server)
        .get('/media')
        .set('Authorization', `Bearer ${player.accessToken}`)
        .expect(200);
      expect(feed.body).toHaveLength(0);

      const gallery = await request(server)
        .get('/chat/media?channelKey=org')
        .set('Authorization', `Bearer ${player.accessToken}`)
        .expect(200);
      expect(gallery.body).toHaveLength(0);

      await request(server).get(upload.body.mediaUrl).expect(404);
    });

    it('keeps the Media feed post while a forwarded copy of the same photo is still live', async () => {
      const { coach, player } = await setUpOrgWithPlayer();
      const dmKey = `dm:${[coach.user.id, player.user.id].sort().join(':')}`;

      const upload = await request(server)
        .post('/chat/media')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .attach('file', TINY_JPEG, {
          filename: 'shot.jpg',
          contentType: 'image/jpeg',
        })
        .expect(201);

      const original = await request(server)
        .post('/chat/messages')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .send({
          channelKey: 'org',
          mediaUrl: upload.body.mediaUrl,
          mediaType: 'IMAGE',
        })
        .expect(201);

      const forwarded = await request(server)
        .post('/chat/messages')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .send({
          channelKey: dmKey,
          mediaUrl: upload.body.mediaUrl,
          mediaType: 'IMAGE',
        })
        .expect(201);

      await request(server)
        .post('/chat/messages/delete')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .send({ ids: [original.body.id] })
        .expect(201);

      const feedAfterOriginalDelete = await request(server)
        .get('/media')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      expect(feedAfterOriginalDelete.body).toHaveLength(1);

      await request(server)
        .post('/chat/messages/delete')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .send({ ids: [forwarded.body.id] })
        .expect(201);

      const feedAfterBothDeleted = await request(server)
        .get('/media')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      expect(feedAfterBothDeleted.body).toHaveLength(0);
    });

    it('serves a downloaded chat file with a safe Content-Type and nosniff, even though multer only checked the declared MIME type', async () => {
      const { coach } = await setUpOrgWithPlayer();

      const upload = await request(server)
        .post('/chat/media')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        // Declared as image/jpeg (what multer checks) but named .jpg so
        // localMediaType resolves it the same way a real crafted upload
        // would — the point of this test is the response headers, not the
        // actual bytes, which is why this still reaches the download route.
        .attach('file', TINY_JPEG, {
          filename: 'shot.jpg',
          contentType: 'image/jpeg',
        })
        .expect(201);

      // Local storage in test env (no Cloudinary creds) returns a relative
      // `/chat/files/:fileKey?token=...` path, so this hits the real route.
      const download = await request(server)
        .get(upload.body.mediaUrl)
        .expect(200);
      expect(download.headers['content-type']).toMatch(/^image\/jpeg/);
      expect(download.headers['x-content-type-options']).toBe('nosniff');
    });

    it('a chat file link re-scoped to a viewer who has since left the org stops working for them, even though the original uploader is still a member', async () => {
      const { coach, org, player } = await setUpOrgWithPlayer();

      const upload = await request(server)
        .post('/chat/media')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .attach('file', TINY_JPEG, {
          filename: 'shot.jpg',
          contentType: 'image/jpeg',
        })
        .expect(201);

      // The message as it would be persisted by ChatGateway's message:send —
      // mediaUrl is whatever the uploader's own token-minting produced.
      await prisma.chatMessage.create({
        data: {
          orgId: org.id,
          channelKey: 'org',
          senderId: coach.user.id,
          mediaUrl: upload.body.mediaUrl,
          mediaType: 'IMAGE',
        },
      });

      // Player loads history — the mediaUrl they get back is re-scoped to
      // THEM, not the coach who uploaded it.
      const historyForPlayer = await request(server)
        .get('/chat/messages')
        .set('Authorization', `Bearer ${player.accessToken}`)
        .expect(200);
      const playerScopedUrl = historyForPlayer.body[0].mediaUrl;
      expect(playerScopedUrl).not.toBe(upload.body.mediaUrl);

      // Still a member — both the player-scoped link and the original
      // uploader-scoped one work right now.
      await request(server).get(playerScopedUrl).expect(200);
      await request(server).get(upload.body.mediaUrl).expect(200);

      // Player leaves the org entirely — both their roster seat (removable
      // via POST /orgs/members/remove) and their guild seat (no roster-only
      // "leave" endpoint removes this; getChatContext treats either as
      // still "in the org", by design — see assertChannelAccess) are gone.
      await request(server)
        .post('/orgs/members/remove')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .send({ targetUserId: player.user.id })
        .expect(201);
      await prisma.guildMembership.deleteMany({
        where: { userId: player.user.id },
      });

      // The link scoped to the now-departed player is rejected...
      await request(server).get(playerScopedUrl).expect(404);
      // ...but the original uploader-scoped link still works, since the
      // coach who uploaded it never left — this is exactly the gap that
      // made per-viewer re-scoping necessary: without it, EVERY viewer's
      // copy of this URL would behave like the one below forever.
      await request(server).get(upload.body.mediaUrl).expect(200);
    });
  });

  describe('GET /chat/messages', () => {
    it('requires authentication', async () => {
      await request(server).get('/chat/messages').expect(401);
    });

    it('404s for a user not in any org', async () => {
      const outsider = await signup(server);
      await request(server)
        .get('/chat/messages')
        .set('Authorization', `Bearer ${outsider.accessToken}`)
        .expect(404);
    });

    it('returns an empty list before anyone has said anything', async () => {
      const { player } = await setUpOrgWithPlayer();
      const res = await request(server)
        .get('/chat/messages')
        .set('Authorization', `Bearer ${player.accessToken}`)
        .expect(200);
      expect(res.body).toEqual([]);
    });

    it("includes the sender's current role and owner status on each message", async () => {
      const { coach, player } = await setUpOrgWithPlayer();
      const coachSocket = await connectSocket(baseUrl, coach.accessToken);
      openSockets.push(coachSocket);
      const received = waitForEvent(coachSocket, 'message:new');

      const playerSocket = await connectSocket(baseUrl, player.accessToken);
      openSockets.push(playerSocket);
      playerSocket.emit('message:send', { text: 'hi team' });
      await received;

      const res = await request(server)
        .get('/chat/messages')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].senderRole).toBe('PLAYER');
      // The coach is the org creator in setUpOrgWithPlayer, not this sender.
      expect(res.body[0].senderIsOwner).toBe(false);
    });

    it('pages backward through older history with the `before` cursor', async () => {
      const { coach, player } = await setUpOrgWithPlayer();
      const membership = await prisma.membership.findFirstOrThrow({
        where: { userId: coach.user.id },
      });

      // Seeded directly (not via socket) with strictly increasing timestamps
      // so ordering is deterministic — "msg-0" is oldest, "msg-4" newest.
      const base = Date.now() - 10_000;
      for (let i = 0; i < 5; i++) {
        await prisma.chatMessage.create({
          data: {
            orgId: membership.orgId,
            senderId: player.user.id,
            text: `msg-${i}`,
            createdAt: new Date(base + i * 1000),
          },
        });
      }

      const page1 = await request(server)
        .get('/chat/messages?channelKey=org')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      expect(page1.body.map((m: any) => m.text)).toEqual([
        'msg-0',
        'msg-1',
        'msg-2',
        'msg-3',
        'msg-4',
      ]);

      // Ask for anything older than msg-3 — should get only msg-0..msg-2.
      const oldestId = page1.body[3].id;
      const page2 = await request(server)
        .get(`/chat/messages?channelKey=org&before=${oldestId}`)
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      expect(page2.body.map((m: any) => m.text)).toEqual([
        'msg-0',
        'msg-1',
        'msg-2',
      ]);
    });
  });

  describe('GET /chat/search', () => {
    it('requires authentication', async () => {
      await request(server).get('/chat/search').query({ q: 'hi' }).expect(401);
    });

    it('returns [] for blank q and matches text case-insensitively', async () => {
      const { coach, player } = await setUpOrgWithPlayer();
      const membership = await prisma.membership.findFirstOrThrow({
        where: { userId: coach.user.id },
      });

      await prisma.chatMessage.create({
        data: {
          orgId: membership.orgId,
          senderId: player.user.id,
          text: 'Practice at 8pm tonight',
        },
      });
      await prisma.chatMessage.create({
        data: {
          orgId: membership.orgId,
          senderId: player.user.id,
          text: 'unrelated hello',
        },
      });

      const blank = await request(server)
        .get('/chat/search')
        .query({ channelKey: 'org', q: '   ' })
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      expect(blank.body).toEqual([]);

      const hit = await request(server)
        .get('/chat/search')
        .query({ channelKey: 'org', q: 'PRACTICE' })
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      expect(hit.body).toHaveLength(1);
      expect(hit.body[0].text).toBe('Practice at 8pm tonight');
    });
  });

  describe('GET /chat/media', () => {
    it('requires authentication', async () => {
      await request(server).get('/chat/media').expect(401);
    });

    it('returns only the messages in this channel that have media, not plain text ones', async () => {
      const { coach, player } = await setUpOrgWithPlayer();
      const membership = await prisma.membership.findFirstOrThrow({
        where: { userId: coach.user.id },
      });

      await prisma.chatMessage.create({
        data: {
          orgId: membership.orgId,
          senderId: player.user.id,
          text: 'just text',
        },
      });
      await prisma.chatMessage.create({
        data: {
          orgId: membership.orgId,
          senderId: player.user.id,
          mediaUrl: '/chat/files/shot.jpg',
          mediaType: 'IMAGE',
        },
      });
      await prisma.chatMessage.create({
        data: {
          orgId: membership.orgId,
          senderId: player.user.id,
          mediaUrl: '/chat/files/clip.mp4',
          mediaType: 'VIDEO',
        },
      });

      const res = await request(server)
        .get('/chat/media?channelKey=org')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      expect(res.body).toHaveLength(2);
      expect(res.body.map((m: any) => m.mediaType).sort()).toEqual([
        'IMAGE',
        'VIDEO',
      ]);
    });

    it("SECURITY: never returns another channel's or another org's media", async () => {
      const { coach, player } = await setUpOrgWithPlayer();
      const membership = await prisma.membership.findFirstOrThrow({
        where: { userId: coach.user.id },
      });
      await prisma.chatMessage.create({
        data: {
          orgId: membership.orgId,
          senderId: player.user.id,
          channelKey: 'dm:a:b',
          mediaUrl: '/chat/files/shot.jpg',
          mediaType: 'IMAGE',
        },
      });

      const res = await request(server)
        .get('/chat/media?channelKey=org')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      expect(res.body).toHaveLength(0);
    });
  });

  describe('GET /chat/links', () => {
    it('requires authentication', async () => {
      await request(server).get('/chat/links').expect(401);
    });

    it('returns only messages whose text contains a link', async () => {
      const { coach, player } = await setUpOrgWithPlayer();
      const membership = await prisma.membership.findFirstOrThrow({
        where: { userId: coach.user.id },
      });

      await prisma.chatMessage.create({
        data: {
          orgId: membership.orgId,
          senderId: player.user.id,
          text: 'gg no re',
        },
      });
      await prisma.chatMessage.create({
        data: {
          orgId: membership.orgId,
          senderId: player.user.id,
          text: 'check this out https://example.com/clip',
        },
      });

      const res = await request(server)
        .get('/chat/links?channelKey=org')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].text).toContain('https://example.com/clip');
    });
  });

  // Regression coverage for a real incident: an unapplied migration left
  // ChatMessage.channelKey / ChatReadState missing from the database, which
  // made this endpoint throw — silently swallowed on the mobile side into a
  // permanently-empty "No teammates yet." inbox despite the org having
  // multiple members. This is the endpoint ChatHubScreen's inbox is built on.
  describe('GET /chat/channels', () => {
    it('requires authentication', async () => {
      await request(server).get('/chat/channels').expect(401);
    });

    it('404s for a user not in any org', async () => {
      const outsider = await signup(server);
      await request(server)
        .get('/chat/channels')
        .set('Authorization', `Bearer ${outsider.accessToken}`)
        .expect(404);
    });

    it('always includes the org channel, and lists every other member as a DM-able teammate', async () => {
      const { coach, player } = await setUpOrgWithPlayer();

      const res = await request(server)
        .get('/chat/channels')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);

      expect(res.body.channels.map((c: { channelKey: string }) => c.channelKey)).toEqual(
        expect.arrayContaining(['org', 'guild', 'organization']),
      );
      expect(res.body.channels.find((c: { channelKey: string }) => c.channelKey === 'org')).toMatchObject({
        channelKey: 'org',
        type: 'ORG',
      });
      expect(res.body.teammates).toHaveLength(1);
      expect(res.body.teammates[0].userId).toBe(player.user.id);
      expect(res.body.teammates[0].channelKey).toMatch(/^dm:/);
      expect(res.body.teammates[0]).toHaveProperty('inGameName');
      expect(res.body.mentionables).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ userId: player.user.id }),
        ]),
      );
      expect(res.body.totalUnread).toBe(0);
    });

    it('surfaces an active DM channel once it has a message, with an unread count for the recipient', async () => {
      const { coach, player } = await setUpOrgWithPlayer();
      const coachSocket = await connectSocket(baseUrl, coach.accessToken);
      const playerSocket = await connectSocket(baseUrl, player.accessToken);
      openSockets.push(coachSocket, playerSocket);

      const dmChannelKey = (
        await request(server)
          .get('/chat/channels')
          .set('Authorization', `Bearer ${coach.accessToken}`)
          .expect(200)
      ).body.teammates[0].channelKey;

      await emitAck(coachSocket, 'channel:join', { channelKey: dmChannelKey });
      await emitAck(playerSocket, 'channel:join', { channelKey: dmChannelKey });
      await request(server)
        .post('/chat/encryption')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .send({ channelKey: dmChannelKey, enabled: false })
        .expect(201);
      const received = waitForEvent(playerSocket, 'message:new');
      coachSocket.emit('message:send', {
        channelKey: dmChannelKey,
        text: 'hey, got a sec?',
      });
      await received;

      const res = await request(server)
        .get('/chat/channels')
        .set('Authorization', `Bearer ${player.accessToken}`)
        .expect(200);
      const dmEntry = res.body.channels.find(
        (c: any) => c.channelKey === dmChannelKey,
      );
      expect(dmEntry).toBeDefined();
      expect(dmEntry.unreadCount).toBe(1);
      expect(dmEntry.lastPreview).toBe('hey, got a sec?');
      expect(res.body.totalUnread).toBe(1);

      // Recipient never joined the DM room — live payload still arrives on
      // the personal room so the shared app socket can warm local cache.
      const lurker = await connectSocket(baseUrl, player.accessToken);
      openSockets.push(lurker);
      const lurkerSaw = waitForEvent(lurker, 'message:new');
      coachSocket.emit('message:send', {
        channelKey: dmChannelKey,
        text: 'still here even if you never opened the DM',
      });
      const live = await lurkerSaw;
      expect(live).toMatchObject({
        channelKey: dmChannelKey,
        text: 'still here even if you never opened the DM',
      });
    });

    it('seals DM plaintext on the server and returns the same text to every session', async () => {
      const { coach, player } = await setUpOrgWithPlayer();
      const coachSocket = await connectSocket(baseUrl, coach.accessToken);
      const playerSocket = await connectSocket(baseUrl, player.accessToken);
      openSockets.push(coachSocket, playerSocket);

      const dmChannelKey = (
        await request(server)
          .get('/chat/channels')
          .set('Authorization', `Bearer ${coach.accessToken}`)
          .expect(200)
      ).body.teammates[0].channelKey;

      await emitAck(coachSocket, 'channel:join', { channelKey: dmChannelKey });
      await emitAck(playerSocket, 'channel:join', { channelKey: dmChannelKey });

      const received = waitForEvent(playerSocket, 'message:new');
      coachSocket.emit('message:send', {
        channelKey: dmChannelKey,
        text: 'same account two phones',
      });
      const live = await received;
      expect(live).toMatchObject({
        channelKey: dmChannelKey,
        text: 'same account two phones',
        encrypted: false,
      });

      const stored = await prisma.chatMessage.findFirst({
        where: { channelKey: dmChannelKey, senderId: coach.user.id },
        orderBy: { createdAt: 'desc' },
      });
      expect(stored?.encrypted).toBe(true);
      expect(stored?.text?.startsWith('srv.v1.')).toBe(true);
      expect(stored?.text).not.toContain('same account two phones');

      const history = await request(server)
        .get('/chat/messages')
        .query({ channelKey: dmChannelKey })
        .set('Authorization', `Bearer ${player.accessToken}`)
        .expect(200);
      expect(history.body.at(-1)).toMatchObject({
        text: 'same account two phones',
        encrypted: false,
      });

      const channels = await request(server)
        .get('/chat/channels')
        .set('Authorization', `Bearer ${player.accessToken}`)
        .expect(200);
      const dmEntry = channels.body.channels.find(
        (c: { channelKey: string }) => c.channelKey === dmChannelKey,
      );
      expect(dmEntry.lastPreview).toBe('same account two phones');
    });
  });

  describe('WebSocket connection', () => {
    it('accepts a connection with a valid token', async () => {
      const { player } = await setUpOrgWithPlayer();
      const socket = await connectSocket(baseUrl, player.accessToken);
      openSockets.push(socket);
      expect(socket.connected).toBe(true);
    });

    it('rejects a connection with a garbage token', async () => {
      await connectAndExpectRejection(baseUrl, 'not-a-real-jwt');
    });

    it('rejects a connection with no token at all', async () => {
      await connectAndExpectRejection(baseUrl, '');
    });

    it('SECURITY: rejects a token sent only as a query-string param, even a valid one', async () => {
      const { player } = await setUpOrgWithPlayer();
      await connectViaQueryTokenAndExpectRejection(baseUrl, player.accessToken);
    });
  });

  describe('message:send / message:new', () => {
    it('broadcasts a message to everyone in the org, including the sender, and persists it', async () => {
      const { coach, player } = await setUpOrgWithPlayer();
      const coachSocket = await connectSocket(baseUrl, coach.accessToken);
      const playerSocket = await connectSocket(baseUrl, player.accessToken);
      openSockets.push(coachSocket, playerSocket);

      const coachReceived = waitForEvent(coachSocket, 'message:new');
      const senderReceived = waitForEvent(playerSocket, 'message:new');

      playerSocket.emit('message:send', { text: 'Ready for scrim at 8pm?' });

      const [fromCoach, fromSender] = await Promise.all([
        coachReceived,
        senderReceived,
      ]);
      expect(fromCoach.text).toBe('Ready for scrim at 8pm?');
      expect(fromCoach.senderName).toBe('Player');
      expect(fromSender.id).toBe(fromCoach.id);

      const history = await request(server)
        .get('/chat/messages')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      expect(history.body).toHaveLength(1);
      expect(history.body[0].text).toBe('Ready for scrim at 8pm?');
    });

    it('SECURITY: rate-limits message:send per socket, silently dropping anything beyond the burst limit', async () => {
      const { player } = await setUpOrgWithPlayer();
      const socket = await connectSocket(baseUrl, player.accessToken);
      openSockets.push(socket);

      const received: unknown[] = [];
      socket.on('message:new', (m) => received.push(m));

      // ChatGateway's messageLimiter allows 20 per 10s per socket — send
      // well past that in one burst.
      for (let i = 0; i < 25; i += 1) {
        socket.emit('message:send', { text: `msg ${i}` });
      }
      await new Promise((resolve) => setTimeout(resolve, 500));

      expect(received).toHaveLength(20);
      const history = await request(server)
        .get('/chat/messages')
        .set('Authorization', `Bearer ${player.accessToken}`)
        .expect(200);
      expect(history.body).toHaveLength(20);
    }, 10000);

    it('SECURITY: never delivers a message to a socket in a different org', async () => {
      const { player: playerA } = await setUpOrgWithPlayer();
      const { player: playerB } = await setUpOrgWithPlayer();

      const socketA = await connectSocket(baseUrl, playerA.accessToken);
      const socketB = await connectSocket(baseUrl, playerB.accessToken);
      openSockets.push(socketA, socketB);

      const bShouldNotHear = assertNoEvent(socketB, 'message:new');
      socketA.emit('message:send', { text: 'This is an org A secret' });
      await bShouldNotHear;

      const orgBHistory = await request(server)
        .get('/chat/messages')
        .set('Authorization', `Bearer ${playerB.accessToken}`)
        .expect(200);
      expect(orgBHistory.body).toHaveLength(0);
    });

    it('silently ignores an empty message (not persisted, no broadcast)', async () => {
      const { coach, player } = await setUpOrgWithPlayer();
      const coachSocket = await connectSocket(baseUrl, coach.accessToken);
      const playerSocket = await connectSocket(baseUrl, player.accessToken);
      openSockets.push(coachSocket, playerSocket);

      const noEvent = assertNoEvent(coachSocket, 'message:new');
      playerSocket.emit('message:send', { text: '   ' });
      await noEvent;

      const history = await request(server)
        .get('/chat/messages')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      expect(history.body).toHaveLength(0);
    });

    it('silently ignores a message over the 2000-character limit', async () => {
      const { coach, player } = await setUpOrgWithPlayer();
      const coachSocket = await connectSocket(baseUrl, coach.accessToken);
      const playerSocket = await connectSocket(baseUrl, player.accessToken);
      openSockets.push(coachSocket, playerSocket);

      const noEvent = assertNoEvent(coachSocket, 'message:new');
      playerSocket.emit('message:send', { text: 'x'.repeat(2001) });
      await noEvent;

      const history = await request(server)
        .get('/chat/messages')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      expect(history.body).toHaveLength(0);
    });
  });

  describe('GET /chat/read-receipts', () => {
    it('requires authentication', async () => {
      await request(server).get('/chat/read-receipts').expect(401);
    });

    it('404s for a user not in any org', async () => {
      const outsider = await signup(server);
      await request(server)
        .get('/chat/read-receipts')
        .set('Authorization', `Bearer ${outsider.accessToken}`)
        .expect(404);
    });

    it('is empty before anyone has marked the channel read', async () => {
      const { coach } = await setUpOrgWithPlayer();
      const res = await request(server)
        .get('/chat/read-receipts')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      expect(res.body).toEqual([]);
    });

    it('lists teammates who have read the channel, excluding the requester themselves', async () => {
      const { coach, player } = await setUpOrgWithPlayer();
      await request(server)
        .post('/chat/read')
        .set('Authorization', `Bearer ${player.accessToken}`)
        .send({})
        .expect(201);

      const res = await request(server)
        .get('/chat/read-receipts')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0]).toMatchObject({
        userId: player.user.id,
        name: 'Player',
      });
      expect(res.body[0].lastReadAt).toEqual(expect.any(String));

      // The requester's own read-state is never included in their own list.
      const playerView = await request(server)
        .get('/chat/read-receipts')
        .set('Authorization', `Bearer ${player.accessToken}`)
        .expect(200);
      expect(playerView.body).toEqual([]);
    });

    it("SECURITY: never leaks a different org's read state", async () => {
      const { coach: coachA, player: playerA } = await setUpOrgWithPlayer();
      await request(server)
        .post('/chat/read')
        .set('Authorization', `Bearer ${playerA.accessToken}`)
        .send({})
        .expect(201);

      const { coach: coachB } = await setUpOrgWithPlayer();
      const res = await request(server)
        .get('/chat/read-receipts')
        .set('Authorization', `Bearer ${coachB.accessToken}`)
        .expect(200);
      expect(res.body).toEqual([]);
    });
  });

  describe('GET /chat/delivery-receipts', () => {
    it('requires authentication', async () => {
      await request(server).get('/chat/delivery-receipts').expect(401);
    });

    it('404s for a user not in any org', async () => {
      const outsider = await signup(server);
      await request(server)
        .get('/chat/delivery-receipts')
        .set('Authorization', `Bearer ${outsider.accessToken}`)
        .expect(404);
    });

    it('is empty before anyone has had the channel delivered to them', async () => {
      const { coach } = await setUpOrgWithPlayer();
      const res = await request(server)
        .get('/chat/delivery-receipts')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      expect(res.body).toEqual([]);
    });

    it("SECURITY: never leaks a different org's delivery state", async () => {
      const { player: playerA } = await setUpOrgWithPlayer();
      const socketA = await connectSocket(baseUrl, playerA.accessToken);
      openSockets.push(socketA);
      socketA.emit('channel:delivered', {});
      await new Promise((resolve) => setTimeout(resolve, 50));

      const { coach: coachB } = await setUpOrgWithPlayer();
      const res = await request(server)
        .get('/chat/delivery-receipts')
        .set('Authorization', `Bearer ${coachB.accessToken}`)
        .expect(200);
      expect(res.body).toEqual([]);
    });
  });

  describe('channel:delivered socket event (double grey tick)', () => {
    it('persists the delivery-state and broadcasts chat:delivered to everyone else in the channel', async () => {
      const { coach, player } = await setUpOrgWithPlayer();
      const coachSocket = await connectSocket(baseUrl, coach.accessToken);
      const playerSocket = await connectSocket(baseUrl, player.accessToken);
      openSockets.push(coachSocket, playerSocket);

      const coachSawDelivered = waitForEvent(coachSocket, 'chat:delivered');
      playerSocket.emit('channel:delivered', {});
      const event = await coachSawDelivered;

      expect(event.userId).toBe(player.user.id);
      expect(event.userName).toBe('Player');
      expect(event.channelKey).toBe('org');
      expect(event.lastDeliveredAt).toBeTruthy();

      const receipts = await request(server)
        .get('/chat/delivery-receipts')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      expect(receipts.body).toHaveLength(1);
      expect(receipts.body[0].userId).toBe(player.user.id);
    });

    it('SECURITY: never broadcasts a chat:delivered event to a socket in a different org', async () => {
      const { player: playerA } = await setUpOrgWithPlayer();
      const { player: playerB } = await setUpOrgWithPlayer();
      const socketA = await connectSocket(baseUrl, playerA.accessToken);
      const socketB = await connectSocket(baseUrl, playerB.accessToken);
      openSockets.push(socketA, socketB);

      const bShouldNotHear = assertNoEvent(socketB, 'chat:delivered');
      socketA.emit('channel:delivered', {});
      await bShouldNotHear;
    });
  });

  describe('channel:read socket event ("Seen" live broadcast)', () => {
    it('persists the read-state and broadcasts chat:read to everyone else in the channel', async () => {
      const { coach, player } = await setUpOrgWithPlayer();
      const coachSocket = await connectSocket(baseUrl, coach.accessToken);
      const playerSocket = await connectSocket(baseUrl, player.accessToken);
      openSockets.push(coachSocket, playerSocket);

      const coachSawRead = waitForEvent(coachSocket, 'chat:read');
      playerSocket.emit('channel:read', {});
      const event = await coachSawRead;

      expect(event.userId).toBe(player.user.id);
      expect(event.userName).toBe('Player');
      expect(event.channelKey).toBe('org');
      expect(event.lastReadAt).toBeTruthy();

      const receipts = await request(server)
        .get('/chat/read-receipts')
        .set('Authorization', `Bearer ${coach.accessToken}`)
        .expect(200);
      expect(receipts.body).toHaveLength(1);
      expect(receipts.body[0].userId).toBe(player.user.id);
    });

    it('SECURITY: never broadcasts a chat:read event to a socket in a different org', async () => {
      const { player: playerA } = await setUpOrgWithPlayer();
      const { player: playerB } = await setUpOrgWithPlayer();
      const socketA = await connectSocket(baseUrl, playerA.accessToken);
      const socketB = await connectSocket(baseUrl, playerB.accessToken);
      openSockets.push(socketA, socketB);

      const bShouldNotHear = assertNoEvent(socketB, 'chat:read');
      socketA.emit('channel:read', {});
      await bShouldNotHear;
    });
  });
});
