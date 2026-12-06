import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { io, Socket } from 'socket.io-client';
import {
  createTestApp,
  getPrisma,
  resetDatabase,
  listenOnEphemeralPort,
} from './utils/test-app';
import {
  signup,
  createOrgAs,
  joinOrgAs,
  changeMemberRoleAs,
} from './utils/fixtures';
import {
  connectSocket,
  connectAndExpectRejection,
  connectViaQueryTokenAndExpectRejection,
  emitAck,
  waitForEvent,
  assertNoEvent,
} from './utils/socket-helpers';
import { PrismaService } from '../src/prisma/prisma.service';

// This file tests the self-hosted mediasoup path (.env.test's
// VOICE_SELF_HOSTED=true, matching the project default) as far as it goes
// without a real WebRTC peer: real signaling, a real mediasoup worker and
// router, real ICE/DTLS parameters back from a real WebRtcTransport. It does
// not — can't, without an actual browser/device — produce or consume real
// audio. The hosted-mode (LiveKit) branch is covered separately in
// src/voice/voice.service.spec.ts as a unit test, since flipping
// VOICE_SELF_HOSTED for just part of this file would mean mutating
// process.env shared by every other e2e file in the same test run.
describe('Phase 1G — Voice (self-hosted signaling) (e2e)', () => {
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

  async function setUpOrgWithTwoPlayers() {
    const coach = await signup(server, { name: 'Coach' });
    const org = await createOrgAs(server, coach.accessToken, 'COACH');
    const player = await signup(server, { name: 'Player' });
    await joinOrgAs(server, player.accessToken, org.rosterCode);
    return { coach, org, player };
  }

  describe('GET /voice/config', () => {
    it('requires authentication', async () => {
      await request(server).get('/voice/config').expect(401);
    });

    it('reports self-hosted mode, matching this test environment', async () => {
      const user = await signup(server);
      const res = await request(server)
        .get('/voice/config')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .expect(200);
      expect(res.body).toEqual({ mode: 'self' });
    });
  });

  describe('WebSocket connection (/voice namespace)', () => {
    it('accepts a connection with a valid token', async () => {
      const { player } = await setUpOrgWithTwoPlayers();
      const socket = await connectSocket(baseUrl, player.accessToken, '/voice');
      openSockets.push(socket);
      expect(socket.connected).toBe(true);
    });

    it('rejects a garbage token instantly (handshake middleware, not connect-then-kick)', async () => {
      await connectAndExpectRejection(baseUrl, 'not-a-real-jwt', '/voice');
    });

    it('rejects a connection with no token at all', async () => {
      await connectAndExpectRejection(baseUrl, '', '/voice');
    });

    it('SECURITY: rejects a token sent only as a query-string param, even a valid one', async () => {
      const { player } = await setUpOrgWithTwoPlayers();
      await connectViaQueryTokenAndExpectRejection(
        baseUrl,
        player.accessToken,
        '/voice',
      );
    });
  });

  describe('Signaling', () => {
    it('returns real router RTP capabilities (audio/opus) from the live mediasoup worker', async () => {
      const { player } = await setUpOrgWithTwoPlayers();
      const socket = await connectSocket(baseUrl, player.accessToken, '/voice');
      openSockets.push(socket);

      const caps = await emitAck<{ codecs: Array<{ mimeType: string }> }>(
        socket,
        'getRtpCapabilities',
      );
      expect(caps.codecs.map((c) => c.mimeType)).toContain('audio/opus');
    });

    it('creates a real WebRTC transport with genuine ICE/DTLS parameters', async () => {
      const { player } = await setUpOrgWithTwoPlayers();
      const socket = await connectSocket(baseUrl, player.accessToken, '/voice');
      openSockets.push(socket);

      const transport = await emitAck<{
        id: string;
        iceCandidates: unknown[];
        dtlsParameters: unknown;
      }>(socket, 'createTransport');
      expect(transport.id).toEqual(expect.any(String));
      expect(transport.iceCandidates.length).toBeGreaterThan(0);
      expect(transport.dtlsParameters).toBeTruthy();
    });

    it('reports no existing producers when nobody has published audio yet', async () => {
      const { player } = await setUpOrgWithTwoPlayers();
      const socket = await connectSocket(baseUrl, player.accessToken, '/voice');
      openSockets.push(socket);

      const producers = await emitAck(socket, 'getProducers');
      expect(producers).toEqual([]);
    });

    it('does not drop a signaling request sent immediately after connecting (same race as the Phase 1D chat fix, verified here too)', async () => {
      const { player } = await setUpOrgWithTwoPlayers();
      const socket = await connectSocket(baseUrl, player.accessToken, '/voice');
      openSockets.push(socket);
      // No artificial delay — if auth/org-lookup/room-join hadn't finished
      // before this fires, the handler would read an empty client.data and
      // throw or hang. The fix lives in afterInit()'s handshake middleware.
      const caps = await emitAck(socket, 'getRtpCapabilities');
      expect(caps).toBeTruthy();
    });

    it('SECURITY: rate-limits signaling events per socket (shared across all of getRtpCapabilities/createTransport/etc)', async () => {
      const { player } = await setUpOrgWithTwoPlayers();
      const socket = await connectSocket(baseUrl, player.accessToken, '/voice');
      openSockets.push(socket);

      // voiceGateway's signalingLimiter allows 150 per 10s per socket — fire
      // one more than that, concurrently, in one burst. A blocked call never
      // gets an ack (the handler throws before responding), so it times out
      // rather than rejecting immediately — this is why the per-call timeout
      // below is short.
      const calls = Array.from({ length: 151 }, () =>
        emitAck(socket, 'getRtpCapabilities', undefined, 2000)
          .then(() => 'ok' as const)
          .catch(() => 'blocked' as const),
      );
      const results = await Promise.all(calls);
      expect(results.filter((r) => r === 'ok')).toHaveLength(150);
      expect(results.filter((r) => r === 'blocked')).toHaveLength(1);
    }, 15000);
  });

  describe('Disconnect notifications', () => {
    it('notifies the rest of the org when a peer disconnects', async () => {
      const { coach, player } = await setUpOrgWithTwoPlayers();
      const coachSocket = await connectSocket(
        baseUrl,
        coach.accessToken,
        '/voice',
      );
      const playerSocket = await connectSocket(
        baseUrl,
        player.accessToken,
        '/voice',
      );
      openSockets.push(coachSocket);

      const peerLeft = waitForEvent<{ userId: string }>(
        coachSocket,
        'peerLeft',
      );
      playerSocket.disconnect();
      const payload = await peerLeft;
      expect(payload.userId).toBe(player.user.id);
    });

    it("SECURITY: never notifies a different org's sockets about a disconnect", async () => {
      const { player: playerA } = await setUpOrgWithTwoPlayers();
      const { player: playerB } = await setUpOrgWithTwoPlayers();

      const socketA = await connectSocket(
        baseUrl,
        playerA.accessToken,
        '/voice',
      );
      const socketB = await connectSocket(
        baseUrl,
        playerB.accessToken,
        '/voice',
      );
      openSockets.push(socketB);

      const bShouldNotHear = assertNoEvent(socketB, 'peerLeft');
      socketA.disconnect();
      await bShouldNotHear;
    });
  });

  describe('Hand raise + kick (room-level signaling)', () => {
    it('broadcasts hand raise (and lowering) to the rest of the org', async () => {
      const { coach, player } = await setUpOrgWithTwoPlayers();
      const coachSocket = await connectSocket(
        baseUrl,
        coach.accessToken,
        '/voice',
      );
      const playerSocket = await connectSocket(
        baseUrl,
        player.accessToken,
        '/voice',
      );
      openSockets.push(coachSocket, playerSocket);

      const raised = waitForEvent<{ userId: string; raised: boolean }>(
        coachSocket,
        'handRaised',
      );
      const ack = await emitAck<{ raised: boolean }>(
        playerSocket,
        'setHandRaised',
        { raised: true },
      );
      expect(ack).toEqual({ raised: true });
      expect(await raised).toEqual({ userId: player.user.id, raised: true });

      const lowered = waitForEvent<{ userId: string; raised: boolean }>(
        coachSocket,
        'handRaised',
      );
      await emitAck(playerSocket, 'setHandRaised', { raised: false });
      expect(await lowered).toEqual({ userId: player.user.id, raised: false });
    });

    it('SECURITY: a plain player cannot kick anyone', async () => {
      const { coach, player } = await setUpOrgWithTwoPlayers();
      const coachSocket = await connectSocket(
        baseUrl,
        coach.accessToken,
        '/voice',
      );
      const playerSocket = await connectSocket(
        baseUrl,
        player.accessToken,
        '/voice',
      );
      openSockets.push(coachSocket, playerSocket);

      const coachStaysConnected = assertNoEvent(coachSocket, 'kicked');
      // A rejected handler never acks, so the ack times out (same as the
      // rate-limit test above).
      await expect(
        emitAck(playerSocket, 'kick', { userId: coach.user.id }, 2000),
      ).rejects.toBeTruthy();
      await coachStaysConnected;
      expect(coachSocket.connected).toBe(true);
    });

    it('the org owner/coach can kick: target gets "kicked", is disconnected, and the room sees peerLeft', async () => {
      const { coach, player } = await setUpOrgWithTwoPlayers();
      const coachSocket = await connectSocket(
        baseUrl,
        coach.accessToken,
        '/voice',
      );
      const playerSocket = await connectSocket(
        baseUrl,
        player.accessToken,
        '/voice',
      );
      openSockets.push(coachSocket, playerSocket);

      const kicked = waitForEvent<{ by: string }>(playerSocket, 'kicked');
      const peerLeft = waitForEvent<{ userId: string }>(
        coachSocket,
        'peerLeft',
      );
      const playerDisconnected = new Promise<void>((resolve) =>
        playerSocket.once('disconnect', () => resolve()),
      );

      const ack = await emitAck<{ kicked: number }>(coachSocket, 'kick', {
        userId: player.user.id,
      });
      expect(ack).toEqual({ kicked: 1 });
      expect(await kicked).toEqual({ by: 'Coach' });
      expect(await peerLeft).toEqual({ userId: player.user.id });
      await playerDisconnected;
      expect(playerSocket.connected).toBe(false);
    });
  });

  describe('Guild voice (host mute controls)', () => {
    function connectGuild(token: string): Promise<Socket> {
      return new Promise((resolve, reject) => {
        const socket = io(`${baseUrl}/voice`, {
          auth: { token, room: 'guild' },
          transports: ['websocket'],
          reconnection: false,
        });
        const timer = setTimeout(
          () => reject(new Error('connect timeout')),
          5000,
        );
        socket.on('connect', () => {
          clearTimeout(timer);
          resolve(socket);
        });
        socket.on('connect_error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });
    }

    it('lets the org owner/coach join as a host and a player join as a regular member', async () => {
      const { coach, player } = await setUpOrgWithTwoPlayers();
      const coachSocket = await connectGuild(coach.accessToken);
      const playerSocket = await connectGuild(player.accessToken);
      openSockets.push(coachSocket, playerSocket);

      const host = await emitAck<{
        canModerate: boolean;
        userId: string;
        max: number;
      }>(coachSocket, 'getVoiceState');
      expect(host.canModerate).toBe(true);
      expect(host.userId).toBe(coach.user.id);
      expect(host.max).toBe(50);

      const member = await emitAck<{
        canModerate: boolean;
        moderatorIds: string[];
      }>(playerSocket, 'getVoiceState');
      expect(member.canModerate).toBe(false);
      expect(member.moderatorIds).toEqual([coach.user.id]);
    });

    it('keeps guild voice separate from team voice (a team socket never sees guild rooms)', async () => {
      const { coach, player } = await setUpOrgWithTwoPlayers();
      const guildSocket = await connectGuild(coach.accessToken);
      const teamSocket = await connectSocket(
        baseUrl,
        player.accessToken,
        '/voice',
      );
      openSockets.push(guildSocket, teamSocket);

      const leftTeam = assertNoEvent(teamSocket, 'peerLeft');
      guildSocket.disconnect();
      await leftTeam;
    });

    it('host "mute all" puts everyone else in listen-only and tells the room; "unmute all" lifts it', async () => {
      const { coach, player } = await setUpOrgWithTwoPlayers();
      const coachSocket = await connectGuild(coach.accessToken);
      const playerSocket = await connectGuild(player.accessToken);
      openSockets.push(coachSocket, playerSocket);

      const muted = waitForEvent<{ listenOnly: boolean; mutedIds: string[] }>(
        playerSocket,
        'voiceState',
      );
      await emitAck(coachSocket, 'muteAll');
      const state = await muted;
      expect(state.listenOnly).toBe(true);
      expect(state.mutedIds).toEqual([player.user.id]);

      const open = waitForEvent<{ listenOnly: boolean; mutedIds: string[] }>(
        playerSocket,
        'voiceState',
      );
      await emitAck(coachSocket, 'unmuteAll');
      expect(await open).toMatchObject({ listenOnly: false, mutedIds: [] });
    });

    it('host can mute and unmute one person, also while the room is in listen-only', async () => {
      const { coach, player } = await setUpOrgWithTwoPlayers();
      const coachSocket = await connectGuild(coach.accessToken);
      const playerSocket = await connectGuild(player.accessToken);
      openSockets.push(coachSocket, playerSocket);

      let next = waitForEvent<{ mutedIds: string[] }>(
        playerSocket,
        'voiceState',
      );
      await emitAck(coachSocket, 'muteUser', {
        userId: player.user.id,
        muted: true,
      });
      expect((await next).mutedIds).toEqual([player.user.id]);

      next = waitForEvent<{ mutedIds: string[] }>(playerSocket, 'voiceState');
      await emitAck(coachSocket, 'muteUser', {
        userId: player.user.id,
        muted: false,
      });
      expect((await next).mutedIds).toEqual([]);

      // listen-only, then give this one person the mic back. muteAll's own
      // broadcast must be awaited here too — otherwise it can race past this
      // ack and get caught by the *next* listener below instead, which would
      // then wrongly see "everyone muted" rather than the later unmute.
      next = waitForEvent<{ mutedIds: string[] }>(playerSocket, 'voiceState');
      await emitAck(coachSocket, 'muteAll');
      await next;

      next = waitForEvent<{ mutedIds: string[] }>(playerSocket, 'voiceState');
      await emitAck(coachSocket, 'muteUser', {
        userId: player.user.id,
        muted: false,
      });
      expect((await next).mutedIds).toEqual([]);
    });

    it('SECURITY: a regular member cannot mute all, mute others, or kick', async () => {
      const { coach, player } = await setUpOrgWithTwoPlayers();
      const coachSocket = await connectGuild(coach.accessToken);
      const playerSocket = await connectGuild(player.accessToken);
      openSockets.push(coachSocket, playerSocket);

      const coachUnaffected = assertNoEvent(coachSocket, 'voiceState');
      await expect(
        emitAck(playerSocket, 'muteAll', undefined, 2000),
      ).rejects.toBeTruthy();
      await expect(
        emitAck(
          playerSocket,
          'muteUser',
          { userId: coach.user.id, muted: true },
          2000,
        ),
      ).rejects.toBeTruthy();
      await expect(
        emitAck(playerSocket, 'kick', { userId: coach.user.id }, 2000),
      ).rejects.toBeTruthy();
      await coachUnaffected;
      expect(coachSocket.connected).toBe(true);
    });

    it('hosts cannot be muted by other hosts', async () => {
      const { coach, org } = await setUpOrgWithTwoPlayers();
      const other = await signup(server, { name: 'Second Host' });
      await joinOrgAs(server, other.accessToken, org.rosterCode);
      await changeMemberRoleAs(
        server,
        coach.accessToken,
        other.user.id,
        'COACH',
      );
      const a = await connectGuild(coach.accessToken);
      const b = await connectGuild(other.accessToken);
      openSockets.push(a, b);

      await expect(
        emitAck(a, 'muteUser', { userId: other.user.id, muted: true }, 2000),
      ).rejects.toBeTruthy();
    });

    it('resets listen-only when the last host leaves, so nobody stays muted with no one to unmute', async () => {
      const { coach, player } = await setUpOrgWithTwoPlayers();
      const coachSocket = await connectGuild(coach.accessToken);
      const playerSocket = await connectGuild(player.accessToken);
      openSockets.push(coachSocket, playerSocket);
      // Same race as above: consume muteAll's own broadcast here so the
      // listener registered below only ever catches the disconnect-triggered
      // reset, never muteAll's own "everyone's muted" event arriving late.
      const muted = waitForEvent(playerSocket, 'voiceState');
      await emitAck(coachSocket, 'muteAll');
      await muted;

      const reset = waitForEvent<{ listenOnly: boolean; mutedIds: string[] }>(
        playerSocket,
        'voiceState',
      );
      coachSocket.disconnect();
      expect(await reset).toMatchObject({ listenOnly: false, mutedIds: [] });
    });
  });

  /**
   * The guild rule for 1-on-1 voice, against a real database — the unit tests
   * in voice.service.spec.ts stub Prisma, so this is what actually proves the
   * `guildMemberships` query does what it claims.
   */
  describe('1-on-1 voice is scoped to one guild', () => {
    async function grantDirectVoice(userId: string) {
      await prisma.user.update({
        where: { id: userId },
        data: { canDirectVoice: true },
      });
    }

    function peers(token: string) {
      return request(server)
        .get('/voice/direct/peers')
        .set('Authorization', `Bearer ${token}`);
    }

    /**
     * Self-hosted Contabo now serves direct the same as team/guild. Config
     * and occupancy both re-resolve the pair + permissions against the DB.
     */
    function openDirectRoom(token: string, peerId: string) {
      return request(server)
        .get(`/voice/occupancy?room=direct&peer=${peerId}`)
        .set('Authorization', `Bearer ${token}`);
    }

    function directConfig(token: string, peerId: string) {
      return request(server)
        .get(`/voice/config?room=direct&peer=${peerId}`)
        .set('Authorization', `Bearer ${token}`);
    }

    it('lists a fellow guild member and lets the call through', async () => {
      const owner = await signup(server);
      const org = await createOrgAs(server, owner.accessToken);
      const mate = await signup(server);
      await joinOrgAs(server, mate.accessToken, org.rosterCode);
      await grantDirectVoice(owner.user.id);
      await grantDirectVoice(mate.user.id);

      const listed = await peers(owner.accessToken).expect(200);
      expect(listed.body).toMatchObject({ enabled: true, needsGuild: false });
      expect(listed.body.peers.map((p: { id: string }) => p.id)).toEqual([
        mate.user.id,
      ]);

      await openDirectRoom(owner.accessToken, mate.user.id).expect(200);
      const cfg = await directConfig(owner.accessToken, mate.user.id).expect(
        200,
      );
      expect(cfg.body).toMatchObject({
        mode: 'self',
        room: 'direct',
        max: 2,
      });
    });

    it('hides — and refuses — a holder in a different guild', async () => {
      const a = await signup(server);
      await createOrgAs(server, a.accessToken);
      const b = await signup(server);
      await createOrgAs(server, b.accessToken);
      await grantDirectVoice(a.user.id);
      await grantDirectVoice(b.user.id);

      const listed = await peers(a.accessToken).expect(200);
      expect(listed.body.peers).toEqual([]);

      // Not merely hidden in the list — the call itself is refused, so
      // guessing the id gets you nowhere.
      await openDirectRoom(a.accessToken, b.user.id).expect(403);
    });

    it('tells a holder with no guild to join one, rather than showing an empty list', async () => {
      const loner = await signup(server);
      await grantDirectVoice(loner.user.id);

      const listed = await peers(loner.accessToken).expect(200);
      expect(listed.body).toMatchObject({
        enabled: true,
        needsGuild: true,
        peers: [],
      });
    });

    it('still refuses a guild mate who was never granted the permission', async () => {
      const owner = await signup(server);
      const org = await createOrgAs(server, owner.accessToken);
      const mate = await signup(server);
      await joinOrgAs(server, mate.accessToken, org.rosterCode);
      await grantDirectVoice(owner.user.id);

      expect((await peers(owner.accessToken).expect(200)).body.peers).toEqual(
        [],
      );
      await openDirectRoom(owner.accessToken, mate.user.id).expect(403);
    });
  });
});
