import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayInit,
  OnGatewayDisconnect,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { Consumer, Producer, WebRtcTransport } from 'mediasoup/node/lib/types';
import { PrismaService } from '../prisma/prisma.service';
import { ChatService } from '../chat/chat.service';
import { JwtPayload } from '../auth/strategies/jwt.strategy';
import { MembershipService } from '../membership/membership.service';
import { MediasoupSfuService } from './mediasoup-sfu.service';
import { resolveGuildAccess } from './guild-access';
import { assertNotVoiceBanned } from './voice-ban';
import { resolveDirectRoomAccess } from './direct-access';
import { resolveGameAccess, GAME_VOICE_MAX_PARTICIPANTS } from './game-access';
import { GamesService } from '../games/games.service';
import {
  DIRECT_VOICE_MAX_PARTICIPANTS,
  GUILD_VOICE_MAX_PARTICIPANTS,
  TEAM_VOICE_MAX_PARTICIPANTS,
} from './hosted-room-state';
import {
  INCOMING_BITRATE_GOOD,
  INCOMING_BITRATE_WEAK,
  ScoreAdaptState,
  averageProducerScore,
  decideScoreAdapt,
} from './media-adapt';
import { WsRateLimiter } from '../common/ws-rate-limiter';
import { corsOrigin } from '../common/cors-origin';
import { RealtimeService } from '../realtime/realtime.service';
import {
  PushMessage,
  PushNotificationService,
} from '../common/push-notification.service';

/** Don't spam the roster on flaky reconnects from the same person. */
const TEAM_JOIN_PUSH_COOLDOWN_MS = 3 * 60 * 1000;

/** Hold near-simultaneous joins so a team stacking into voice gets one push, not a flood. */
const TEAM_JOIN_BATCH_WINDOW_MS = 8 * 1000;

/**
 * 'team' = org roster; 'guild' = guild-wide; 'direct' = 1-on-1 pair room;
 * 'game' = whoever's playing or watching one live Games room.
 */
type VoiceRoomKind = 'team' | 'guild' | 'organization' | 'direct' | 'game';

/** Hard cap for Guild Voice — one extra join past this is refused. */
export { GUILD_VOICE_MAX_PARTICIPANTS };

/** Server-side mute state of one guild room. Only non-moderators are ever muted. */
interface GuildRoomState {
  /** "Mute all": everyone but moderators is silent unless individually unmuted. */
  listenOnly: boolean;
  /** Explicitly muted by a moderator. */
  hostMuted: Set<string>;
  /** Explicitly allowed to speak while listenOnly is on. */
  speakers: Set<string>;
}

/** Client device class — display only, never used for auth. */
export type VoiceClientPlatform = 'mobile' | 'desktop' | 'web';

interface VoiceSocketData {
  userId: string;
  userName: string;
  avatarUrl: string | null;
  orgId: string;
  /** Key used for the SFU router + socket.io room (orgId for team, `guild:${orgId}`). */
  roomKey: string;
  kind: VoiceRoomKind;
  /** Guild only: owner / coach / guild leader — may mute individuals. */
  canModerate: boolean;
  /** Org owner — kick + announcement (mute-all). */
  isOwner: boolean;
  /** mobile app | Tauri desktop | browser tab — shown as a small roster icon. */
  platform: VoiceClientPlatform;
  transports: Map<string, WebRtcTransport>;
  producers: Map<string, Producer>;
  consumers: Map<string, Consumer>;
  /** Per-producer score hysteresis (server-side bitrate / video pause). */
  scoreAdapt: Map<string, ScoreAdaptState>;
  /** Video producers we paused because scores tanked (resume on recovery). */
  adaptPausedVideo: Set<string>;
}

function parseClientPlatform(raw: unknown): VoiceClientPlatform {
  return raw === 'mobile' || raw === 'desktop' || raw === 'web' ? raw : 'web';
}

/** `direct:<sortedA>:<sortedB>` → the other person's id. */
function directPeerId(roomKey: string, selfId: string): string | null {
  const parts = roomKey.split(':');
  if (parts.length !== 3 || parts[0] !== 'direct') return null;
  if (parts[1] === selfId) return parts[2] || null;
  if (parts[2] === selfId) return parts[1] || null;
  return null;
}

/** "Alice joined…" / "Alice and Bob joined…" / "Alice, Bob and 2 others joined…" */
function formatTeamJoinTitle(names: string[]): string {
  if (names.length === 1) return `${names[0]} joined Team Voice`;
  if (names.length === 2) return `${names[0]} and ${names[1]} joined Team Voice`;
  const rest = names.length - 2;
  return `${names[0]}, ${names[1]} and ${rest} other${rest > 1 ? 's' : ''} joined Team Voice`;
}

@WebSocketGateway({
  namespace: 'voice',
  cors: { origin: corsOrigin() },
})
export class VoiceGateway implements OnGatewayInit, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(VoiceGateway.name);
  // Shared across every signaling event. Joining a room costs roughly
  // 4 + 2×(other participants) events (caps, two transports, produce, then a
  // consume+resume per peer), so 150/10s comfortably covers a 50-person room
  // while still bounding a single socket spamming createTransport/produce/
  // consume to exhaust mediasoup worker resources.
  private readonly signalingLimiter = new WsRateLimiter(150, 10_000);
  // orgId -> userIds with a raised hand. Purely signaling state; cleared when
  // the user disconnects.
  private readonly raisedHands = new Map<string, Set<string>>();
  // roomKey -> host mute state (guild rooms only).
  private readonly guildRooms = new Map<string, GuildRoomState>();
  /** userId → last team-join roster push (ms). */
  private readonly teamJoinPushAt = new Map<string, number>();
  /** Last direct-call ring per caller, so a reconnect does not ring again. */
  private readonly directCallPushAt = new Map<string, number>();
  /** orgId → joiners waiting to be flushed as one combined push. */
  private readonly teamJoinBatches = new Map<
    string,
    { names: string[]; userIds: Set<string>; timer: NodeJS.Timeout }
  >();

  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
    // Reused only for its org-lookup helper — chat and voice both scope to "your org".
    private readonly chatService: ChatService,
    private readonly membershipService: MembershipService,
    private readonly sfu: MediasoupSfuService,
    private readonly realtime: RealtimeService,
    private readonly push: PushNotificationService,
    private readonly games: GamesService,
  ) {}

  afterInit(server: Server) {
    // Server-side audio-level detection → "speaking" highlight on every client.
    this.sfu.onSpeaking((orgId, userIds) => {
      server.to(this.roomFor(orgId)).emit('speaking', { userIds });
    });

    // Same fix as ChatGateway: auth lives in handshake middleware, not
    // handleConnection. handleConnection's awaits (JWT verify, Prisma
    // queries, room join) ran *after* the client's 'connect' event had
    // already fired, leaving a window where a fast client calling
    // getRtpCapabilities/createTransport immediately after connecting could
    // hit a handler reading `client.data` before it was populated. Doing the
    // same work in middleware means the socket is fully set up before
    // 'connect' fires at all, and a rejection here means the client sees
    // connect_error — it never spends even an instant looking connected.
    server.use(async (socket: Socket, next) => {
      try {
        if (!this.sfu.isSelfHosted()) {
          throw new Error('Self-hosted voice is not enabled on this server');
        }

        // auth.token only — see ChatGateway for why the query-string fallback
        // was removed (log/history leakage risk).
        const token = socket.handshake.auth?.token as string | undefined;
        if (!token) throw new Error('No token provided');

        const payload = await this.jwtService.verifyAsync<JwtPayload>(token);
        const user = await this.prisma.user.findUniqueOrThrow({
          where: { id: payload.sub },
        });
        // Same revoke check as JwtStrategy / ChatGateway — logout must kill
        // voice sessions, not only HTTP calls.
        if (user.tokenVersion !== payload.tokenVersion) {
          throw new Error('Session has been logged out');
        }
        const authRoom = socket.handshake.auth?.room;
        const kind: VoiceRoomKind =
          authRoom === 'guild'
            ? 'guild'
            : authRoom === 'organization'
              ? 'organization'
              : authRoom === 'direct'
              ? 'direct'
              : authRoom === 'game'
                ? 'game'
                : 'team';

        let orgId: string;
        let roomKey: string;
        let canModerate = false;
        let isOwner = false;
        if (kind === 'game') {
          const gameRoomId =
            typeof socket.handshake.auth?.gameRoomId === 'string'
              ? socket.handshake.auth.gameRoomId.trim()
              : undefined;
          const access = await resolveGameAccess(
            this.games,
            this.prisma,
            user.id,
            gameRoomId,
          );
          orgId = access.orgId;
          roomKey = access.roomKey;
          await this.assertGameCapacity(roomKey, user.id);
        } else if (kind === 'direct') {
          const peerId =
            typeof socket.handshake.auth?.peerId === 'string'
              ? socket.handshake.auth.peerId.trim()
              : undefined;
          const access = await resolveDirectRoomAccess(
            this.prisma,
            user.id,
            peerId,
          );
          orgId = access.orgId;
          roomKey = access.roomName;
          canModerate = false;
          isOwner = false;
          await this.assertDirectCapacity(roomKey, user.id);
        } else if (kind === 'organization') {
          // Cross-game organization room: any roster or guild seat in the
          // org qualifies, whichever game guild the person joined.
          const [roster, guild] = await Promise.all([
            this.prisma.membership.findFirst({ where: { userId: user.id } }),
            this.prisma.guildMembership.findFirst({
              where: { userId: user.id },
            }),
          ]);
          const organizationId = roster?.orgId ?? guild?.orgId;
          if (!organizationId) {
            throw new Error('You are not part of an org yet');
          }
          orgId = organizationId;
          roomKey = `organization:${orgId}`;
          isOwner = !!roster && roster.orgId === orgId && roster.isOwner;
          canModerate = await this.membershipService.hasEditAccess(user.id, orgId);
          await this.assertGuildCapacity(roomKey, user.id);
        } else if (kind === 'guild') {
          const access = await resolveGuildAccess(this.prisma, user.id);
          orgId = access.orgId;
          roomKey = `guild:${orgId}`;
          canModerate = access.canModerate;
          isOwner = access.isOwner;
          await assertNotVoiceBanned(this.prisma, orgId, 'guild', user.id);
          await this.assertGuildCapacity(roomKey, user.id);
        } else {
          orgId = await this.chatService.getOrgIdForUser(payload.sub);
          roomKey = orgId;
          const membership = await this.prisma.membership.findFirst({
            where: { userId: payload.sub, orgId },
            select: { isOwner: true },
          });
          isOwner = !!membership?.isOwner;
          await assertNotVoiceBanned(this.prisma, orgId, 'team', user.id);
          await this.assertTeamCapacity(roomKey, user.id);
        }

        const data: VoiceSocketData = {
          userId: user.id,
          userName: user.name,
          avatarUrl: user.avatarUrl,
          orgId,
          roomKey,
          kind,
          canModerate,
          isOwner,
          platform: parseClientPlatform(socket.handshake.auth?.platform),
          transports: new Map(),
          producers: new Map(),
          consumers: new Map(),
          scoreAdapt: new Map(),
          adaptPausedVideo: new Set(),
        };
        socket.data = data;
        await socket.join(this.roomFor(roomKey));
        await this.sfu.getOrCreateRoom(roomKey);
        // Chat headset / lobby poll occupancy — nudge them immediately so
        // avatars + counts don't wait for the next 10s poll.
        this.publishOccupancyHint(orgId);
        if (kind === 'team') {
          void this.notifyRosterTeamVoiceJoined(socket, data).catch((err) => {
            this.logger.warn(
              `team voice join push failed: ${(err as Error).message}`,
            );
          });
        }
        if (kind === 'direct') {
          const video = socket.handshake.auth?.video === true;
          void this.trackDirectCallJoin(data, video).catch((err) => {
            this.logger.warn(
              `direct call history failed: ${(err as Error).message}`,
            );
          });
          void this.notifyDirectIncomingCall(socket, data, video).catch((err) => {
            this.logger.warn(
              `direct call push failed: ${(err as Error).message}`,
            );
          });
        }
        next();
      } catch (err) {
        this.logger.warn(
          `Rejected voice connection: ${(err as Error).message}`,
        );
        next(err as Error);
      }
    });
  }

  /**
   * When someone joins Team Voice, nudge the rest of the esports roster
   * (not already in the call) so they can tap the push and join.
   */
  private async notifyRosterTeamVoiceJoined(
    socket: Socket,
    data: VoiceSocketData,
  ) {
    const room = this.roomFor(data.roomKey);
    const peers = await this.server.in(room).fetchSockets();
    // Second device / reconnect of someone already counted in the room — skip.
    const alreadyPresent = peers.some(
      (s) =>
        s.id !== socket.id &&
        (s.data as Partial<VoiceSocketData>)?.userId === data.userId,
    );
    if (alreadyPresent) return;

    const now = Date.now();
    const last = this.teamJoinPushAt.get(data.userId);
    if (last !== undefined && now - last < TEAM_JOIN_PUSH_COOLDOWN_MS) return;
    this.teamJoinPushAt.set(data.userId, now);
    // Drop stale cooldown entries occasionally.
    if (this.teamJoinPushAt.size > 500) {
      for (const [id, at] of this.teamJoinPushAt) {
        if (now - at >= TEAM_JOIN_PUSH_COOLDOWN_MS) this.teamJoinPushAt.delete(id);
      }
    }

    const inCall = new Set<string>();
    for (const s of peers) {
      const uid = (s.data as Partial<VoiceSocketData>)?.userId;
      if (uid) inCall.add(uid);
    }

    const [joiner, roster] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: data.userId },
        select: { name: true, inGameName: true },
      }),
      this.prisma.membership.findMany({
        where: { orgId: data.orgId, userId: { not: data.userId } },
        select: {
          user: { select: { id: true, expoPushToken: true } },
        },
      }),
    ]);
    const displayName =
      joiner?.inGameName?.trim() ||
      joiner?.name?.trim() ||
      data.userName?.trim() ||
      'A teammate';

    this.queueTeamJoinPush(data.orgId, data.userId, displayName);
  }

  /**
   * Collects joiners for a few seconds so several people joining Team Voice
   * around the same time land as one roster push instead of one per person.
   */
  private queueTeamJoinPush(orgId: string, userId: string, displayName: string) {
    let batch = this.teamJoinBatches.get(orgId);
    if (!batch) {
      batch = {
        names: [],
        userIds: new Set(),
        timer: setTimeout(() => {
          this.flushTeamJoinBatch(orgId).catch((err) => {
            this.logger.warn(
              `team voice join push flush failed: ${(err as Error).message}`,
            );
          });
        }, TEAM_JOIN_BATCH_WINDOW_MS),
      };
      this.teamJoinBatches.set(orgId, batch);
    }
    if (!batch.userIds.has(userId)) {
      batch.userIds.add(userId);
      batch.names.push(displayName);
    }
  }

  private async flushTeamJoinBatch(orgId: string) {
    const batch = this.teamJoinBatches.get(orgId);
    this.teamJoinBatches.delete(orgId);
    if (!batch || batch.userIds.size === 0) return;

    const peers = await this.server.in(this.roomFor(orgId)).fetchSockets();
    const inCall = new Set<string>();
    for (const s of peers) {
      const uid = (s.data as Partial<VoiceSocketData>)?.userId;
      if (uid) inCall.add(uid);
    }

    const roster = await this.prisma.membership.findMany({
      where: { orgId, userId: { notIn: [...batch.userIds] } },
      select: { user: { select: { id: true, expoPushToken: true } } },
    });

    const title = formatTeamJoinTitle(batch.names);
    const messages: PushMessage[] = [];
    for (const row of roster) {
      const u = row.user;
      if (inCall.has(u.id)) continue;
      for (const to of this.push.tokensFor(u.expoPushToken)) {
        messages.push({
          to,
          title,
          body: 'Tap to join the voice channel.',
          data: {
            type: 'voice_joined',
            voiceRoom: 'team',
            senderId: [...batch.userIds][0],
          },
          collapseId: `voice-joined:${orgId}`,
          channelId: 'voice',
          priority: 'high',
        });
      }
    }
    if (messages.length) await this.push.send(messages);
  }

  /**
   * Ring the other person when a 1-on-1 call starts and they are not already
   * in the pair room. Tap opens their call screen with the caller.
   */
  private async notifyDirectIncomingCall(
    socket: Socket,
    data: VoiceSocketData,
    video: boolean,
  ) {
    const peerId = directPeerId(data.roomKey, data.userId);
    if (!peerId) return;

    const peers = await this.server.in(this.roomFor(data.roomKey)).fetchSockets();
    const peerAlreadyIn = peers.some(
      (s) => (s.data as Partial<VoiceSocketData>)?.userId === peerId,
    );
    if (peerAlreadyIn) return;
    const selfReconnect = peers.some(
      (s) =>
        s.id !== socket.id &&
        (s.data as Partial<VoiceSocketData>)?.userId === data.userId,
    );
    if (selfReconnect) return;

    const now = Date.now();
    const last = this.directCallPushAt.get(data.userId);
    if (last !== undefined && now - last < 45_000) return;
    this.directCallPushAt.set(data.userId, now);

    const [caller, peer] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: data.userId },
        select: { name: true, inGameName: true, avatarUrl: true },
      }),
      this.prisma.user.findUnique({
        where: { id: peerId },
        select: { expoPushToken: true },
      }),
    ]);
    if (!peer) return;
    const displayName =
      caller?.inGameName?.trim() ||
      caller?.name?.trim() ||
      data.userName?.trim() ||
      'Someone';

    // Foreground apps listen on SSE — don't wait for a push token.
    this.realtime.publishToUser(peerId, 'direct.call.incoming', data.orgId, {
      peerId: data.userId,
      peerName: displayName,
      peerAvatarUrl: caller?.avatarUrl ?? data.avatarUrl ?? null,
      video,
    });

    const messages: PushMessage[] = [];
    for (const to of this.push.tokensFor(peer.expoPushToken)) {
      messages.push({
        to,
        title: displayName,
        body: video ? 'Incoming video call' : 'Incoming voice call',
        data: {
          type: 'voice_invite',
          voiceRoom: 'direct',
          peerId: data.userId,
          peerName: displayName,
          video: video ? '1' : '0',
        },
        collapseId: `direct-call:${data.roomKey}`,
        channelId: 'voice',
        priority: 'high',
        // The app turns this into a ringing full-screen call (Android).
        androidDataOnly: true,
      });
    }
    if (messages.length) await this.push.send(messages);
  }

  private async trackDirectCallJoin(data: VoiceSocketData, video: boolean) {
    const peerId = directPeerId(data.roomKey, data.userId);
    if (!peerId) return;
    const open = await this.prisma.directCall.findFirst({
      where: {
        status: { in: ['ringing', 'answered'] },
        OR: [
          { callerId: data.userId, calleeId: peerId },
          { callerId: peerId, calleeId: data.userId },
        ],
      },
      orderBy: { startedAt: 'desc' },
    });
    if (open?.status === 'ringing' && open.calleeId === data.userId) {
      await this.prisma.directCall.update({
        where: { id: open.id },
        data: { status: 'answered', answeredAt: new Date() },
      });
      return;
    }
    if (open) return;
    await this.prisma.directCall.create({
      data: {
        orgId: data.orgId,
        callerId: data.userId,
        calleeId: peerId,
        video,
        status: 'ringing',
      },
    });
  }

  private async finishDirectCall(data: VoiceSocketData, peerStillIn: boolean) {
    const peerId = directPeerId(data.roomKey, data.userId);
    if (!peerId) return;
    const open = await this.prisma.directCall.findFirst({
      where: {
        status: { in: ['ringing', 'answered'] },
        OR: [
          { callerId: data.userId, calleeId: peerId },
          { callerId: peerId, calleeId: data.userId },
        ],
      },
      orderBy: { startedAt: 'desc' },
    });
    if (!open) return;
    const now = new Date();
    if (open.status === 'ringing') {
      if (peerStillIn) return;
      const missed = data.userId === open.callerId;
      await this.prisma.directCall.update({
        where: { id: open.id },
        data: {
          status: missed ? 'missed' : 'cancelled',
          endedAt: now,
        },
      });
      if (missed) {
        void this.notifyMissedDirectCall(open.calleeId, data, open.video).catch(
          (err) => {
            this.logger.warn(
              `missed call push failed: ${(err as Error).message}`,
            );
          },
        );
      }
      return;
    }
    const started = open.answeredAt ?? open.startedAt;
    const durationSec = Math.max(
      0,
      Math.round((now.getTime() - started.getTime()) / 1000),
    );
    await this.prisma.directCall.update({
      where: { id: open.id },
      data: { status: 'ended', endedAt: now, durationSec },
    });
  }

  private async notifyMissedDirectCall(
    calleeId: string,
    caller: VoiceSocketData,
    video: boolean,
  ) {
    const peer = await this.prisma.user.findUnique({
      where: { id: calleeId },
      select: { expoPushToken: true },
    });
    if (!peer) return;
    const displayName = caller.userName?.trim() || 'Someone';
    const messages: PushMessage[] = [];
    for (const to of this.push.tokensFor(peer.expoPushToken)) {
      messages.push({
        to,
        title: video ? 'Missed Video Call' : 'Missed Call',
        body: `${displayName} called you`,
        data: {
          type: 'missed_call',
          voiceRoom: 'direct',
          peerId: caller.userId,
          peerName: displayName,
          video: video ? '1' : '0',
        },
        collapseId: `missed-call:${caller.userId}`,
        // Same tag as the ring, so this replaces it and the ringtone stops.
        tag: `direct-call:${caller.roomKey}`,
        channelId: 'missed-calls',
        priority: 'high',
      });
    }
    if (messages.length) await this.push.send(messages);
  }

  /** Org SSE: guild/team chat clients re-GET /voice/occupancy. */
  private publishOccupancyHint(orgId: string) {
    try {
      this.realtime.publish(orgId, 'voice.occupancy');
    } catch (err) {
      this.logger.warn(
        `voice.occupancy publish failed: ${(err as Error).message}`,
      );
    }
  }

  async handleDisconnect(client: Socket) {
    // socket.io defaults `socket.data` to `{}`, never undefined — a socket
    // rejected in handleConnection (bad token) reaches here with that empty
    // default, not our VoiceSocketData shape, so check a field we actually set.
    const partial = client.data as Partial<VoiceSocketData>;
    if (!partial?.orgId) return;
    const data = partial as VoiceSocketData;
    const room = this.roomFor(data.roomKey);
    const orgId = data.orgId;
    const roomKey = data.roomKey;
    const userId = data.userId;
    const kind = data.kind;
    // Snapshot before closeMedia — transportclose handlers may empty the map.
    const closedProducerIds = [...data.producers.keys()];
    // Mark cleaned so a second call (manual cleanup then disconnect) is a no-op.
    (client.data as Partial<VoiceSocketData>).orgId = undefined;

    // Only this peer's media — never touch other sockets' transports/router.
    try {
      this.closeMedia(data);
    } catch (err) {
      this.logger.warn(
        `closeMedia on leave failed (room stays up): ${(err as Error).message}`,
      );
    }

    for (const producerId of closedProducerIds) {
      this.server.to(room).emit('producerClosed', { producerId });
    }
    data.producers.clear();

    const hands = this.raisedHands.get(roomKey);
    if (hands?.delete(userId)) {
      this.server
        .to(room)
        .emit('handRaised', { userId, raised: false });
      if (hands.size === 0) this.raisedHands.delete(roomKey);
    }

    this.signalingLimiter.clear(client.id);

    // Tear the router down only when the *last* peer is gone.
    // One person leaving must leave everyone else talking.
    try {
      const remaining = await this.server.in(room).fetchSockets();
      const stillHere = remaining.some(
        (s) =>
          s.id !== client.id &&
          (s.data as Partial<VoiceSocketData>)?.userId === userId,
      );
      if (!stillHere) {
        this.server.to(room).emit('peerLeft', { userId });
        this.publishOccupancyHint(orgId);
      }
      // Count *other* authenticated peers only. Including the disconnecting
      // socket (still in the room during manual cleanup) blocked teardown;
      // raw remaining.length === 0 races also closed the router under people
      // still in the call → media died and the next join hit 503.
      const liveOthers = remaining.filter((s) => {
        if (s.id === client.id) return false;
        const d = s.data as Partial<VoiceSocketData>;
        return !!d?.userId && d.roomKey === roomKey;
      });
      this.sfu.closeRoomIfEmpty(roomKey, liveOthers.length);
      if (kind === 'direct') {
        this.directCallPushAt.delete(userId);
        const peerId = directPeerId(roomKey, userId);
        const peerStillIn = liveOthers.some(
          (s) => (s.data as Partial<VoiceSocketData>)?.userId === peerId,
        );
        // Caller cancelled while it was still ringing — stop the other phone.
        if (peerId && !peerStillIn) {
          this.realtime.publishToUser(peerId, 'direct.call.ended', orgId, {
            peerId: userId,
          });
        }
        void this.finishDirectCall(data, peerStillIn).catch((err) => {
          this.logger.warn(
            `direct call close failed: ${(err as Error).message}`,
          );
        });
      }
      if (kind === 'guild') {
        await this.afterGuildLeave(
          { ...data, orgId, roomKey, userId, kind },
          liveOthers,
        );
      }
    } catch (err) {
      this.logger.warn(
        `fetchSockets failed on disconnect: ${(err as Error).message}`,
      );
    }
  }

  /**
   * Closes mediasoup objects owned by *this* socket only. Failures on one
   * transport must not skip the rest — and must never take down the shared
   * room router used by peers still in the call.
   */
  private closeMedia(data: VoiceSocketData) {
    for (const [id, producer] of [...data.producers.entries()]) {
      try {
        this.sfu.unregisterProducer(data.roomKey, id);
      } catch (err) {
        this.logger.warn(
          `unregisterProducer(${id}) on leave: ${(err as Error).message}`,
        );
      }
      try {
        if (!producer.closed) producer.close();
      } catch (err) {
        this.logger.warn(
          `producer.close(${id}) on leave: ${(err as Error).message}`,
        );
      }
    }
    // Close consumers before transports — clearing the map alone left them
    // until transport.close cascaded (and skipped them if transport was
    // already dead), which could pin SFU bookkeeping after a hard leave.
    for (const [id, consumer] of [...data.consumers.entries()]) {
      try {
        if (!consumer.closed) consumer.close();
      } catch (err) {
        this.logger.warn(
          `consumer.close(${id}) on leave: ${(err as Error).message}`,
        );
      }
    }
    for (const [id, transport] of [...data.transports.entries()]) {
      try {
        if (!transport.closed) transport.close();
      } catch (err) {
        this.logger.warn(
          `transport.close(${id}) on leave: ${(err as Error).message}`,
        );
      }
    }
    data.producers.clear();
    data.transports.clear();
    data.consumers.clear();
    data.scoreAdapt.clear();
    data.adaptPausedVideo.clear();
  }

  /** Signaling handlers must not run against a half-authed socket. */
  private requireVoiceData(client: Socket): VoiceSocketData {
    const data = client.data as Partial<VoiceSocketData>;
    if (!data?.orgId || !data.roomKey || !data.userId) {
      throw new Error('Not connected to voice');
    }
    return data as VoiceSocketData;
  }

  /**
   * Watch mediasoup Producer scores. Quietly tighten incoming bitrate and
   * pause video (screen/camera) when the path is bad — keep mic flowing.
   * Never emits user-facing toast events.
   */
  private attachProducerScoreHandler(
    client: Socket,
    data: VoiceSocketData,
    producer: Producer,
    source: 'mic' | 'screen' | 'camera' | 'music',
  ) {
    data.scoreAdapt.set(producer.id, {
      weakStreak: 0,
      goodStreak: 0,
      currentlyWeak: false,
    });

    producer.on('score', (scores) => {
      try {
        if (producer.closed) return;
        // Socket already left — ignore late RTCP.
        if (!(client.data as Partial<VoiceSocketData>)?.orgId) return;

        const prev = data.scoreAdapt.get(producer.id) ?? {
          weakStreak: 0,
          goodStreak: 0,
          currentlyWeak: false,
        };
        const next = decideScoreAdapt(averageProducerScore(scores), prev);
        data.scoreAdapt.set(producer.id, {
          weakStreak: next.weakStreak,
          goodStreak: next.goodStreak,
          currentlyWeak: next.currentlyWeak,
        });

        void this.syncIncomingBitrateCap(data);

        const isVideo = source === 'screen' || source === 'camera';
        if (!isVideo) return;

        if (next.enteredWeak && !producer.paused) {
          void producer
            .pause()
            .then(() => {
              data.adaptPausedVideo.add(producer.id);
              this.logger.debug(
                `adapt-paused video ${source} ${producer.id} (weak scores)`,
              );
            })
            .catch((err) => {
              this.logger.warn(
                `adapt pause video failed: ${(err as Error).message}`,
              );
            });
        } else if (
          next.recovered &&
          data.adaptPausedVideo.has(producer.id) &&
          producer.paused
        ) {
          void producer
            .resume()
            .then(() => {
              data.adaptPausedVideo.delete(producer.id);
              this.logger.debug(
                `adapt-resumed video ${source} ${producer.id}`,
              );
            })
            .catch((err) => {
              this.logger.warn(
                `adapt resume video failed: ${(err as Error).message}`,
              );
            });
        }
      } catch (err) {
        this.logger.warn(
          `producer score handler: ${(err as Error).message}`,
        );
      }
    });
  }

  /**
   * Downlink: if a video consumer's score tanks, prefer the lowest layer so
   * audio on the same path stays usable. Failures must never kill the socket.
   */
  private attachConsumerScoreHandler(
    data: VoiceSocketData,
    consumer: Consumer,
  ) {
    if (consumer.kind !== 'video') return;
    let weakStreak = 0;
    let layered = false;

    consumer.on('score', (score) => {
      try {
        if (consumer.closed) return;
        const producerScore = Math.min(
          typeof score?.score === 'number' ? score.score : 10,
          typeof score?.producerScore === 'number' ? score.producerScore : 10,
        );
        if (producerScore <= 4) {
          weakStreak += 1;
        } else {
          weakStreak = 0;
        }
        if (weakStreak >= 2 && !layered) {
          layered = true;
          void consumer
            .setPreferredLayers({ spatialLayer: 0, temporalLayer: 0 })
            .catch((err) => {
              this.logger.warn(
                `setPreferredLayers failed: ${(err as Error).message}`,
              );
            });
        }
      } catch (err) {
        this.logger.warn(
          `consumer score handler: ${(err as Error).message}`,
        );
      }
    });
  }

  /** Cap every transport on this socket to the worst producer adaptation. */
  private async syncIncomingBitrateCap(data: VoiceSocketData) {
    let anyWeak = false;
    for (const state of data.scoreAdapt.values()) {
      if (state.currentlyWeak) {
        anyWeak = true;
        break;
      }
    }
    const bitrate = anyWeak ? INCOMING_BITRATE_WEAK : INCOMING_BITRATE_GOOD;
    for (const transport of data.transports.values()) {
      if (transport.closed) continue;
      try {
        await transport.setMaxIncomingBitrate(bitrate);
      } catch (err) {
        this.logger.warn(
          `setMaxIncomingBitrate(${bitrate}): ${(err as Error).message}`,
        );
      }
    }
  }

  private assertNotRateLimited(client: Socket) {
    if (!this.signalingLimiter.allow(client.id)) {
      throw new Error('Too many signaling requests — slow down');
    }
  }

  @SubscribeMessage('getRtpCapabilities')
  async onGetRtpCapabilities(@ConnectedSocket() client: Socket) {
    this.assertNotRateLimited(client);
    const data = this.requireVoiceData(client);
    const room = await this.sfu.getOrCreateRoom(data.roomKey);
    return room.router.rtpCapabilities;
  }

  @SubscribeMessage('getProducers')
  async onGetProducers(@ConnectedSocket() client: Socket) {
    this.assertNotRateLimited(client);
    const data = this.requireVoiceData(client);
    const hands = this.raisedHands.get(data.roomKey);
    const platforms = await this.platformByUser(data.roomKey);
    return this.sfu
      .listProducers(data.roomKey)
      .filter((p) => p.userId !== data.userId)
      .map((p) => ({
        ...p,
        handRaised: hands?.has(p.userId) ?? false,
        platform:
          platforms.get(p.userId) ?? p.platform ?? 'web',
      }));
  }

  @SubscribeMessage('createTransport')
  async onCreateTransport(@ConnectedSocket() client: Socket) {
    this.assertNotRateLimited(client);
    const data = this.requireVoiceData(client);
    const transport = await this.sfu.createWebRtcTransport(data.roomKey);
    data.transports.set(transport.id, transport);
    // Default roomy cap — score handler tightens this if the path degrades.
    await transport
      .setMaxIncomingBitrate(INCOMING_BITRATE_GOOD)
      .catch((err) => {
        this.logger.warn(
          `setMaxIncomingBitrate(good) failed: ${(err as Error).message}`,
        );
      });

    return {
      id: transport.id,
      iceParameters: transport.iceParameters,
      iceCandidates: transport.iceCandidates,
      dtlsParameters: transport.dtlsParameters,
    };
  }

  @SubscribeMessage('connectTransport')
  async onConnectTransport(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { transportId: string; dtlsParameters: unknown },
  ) {
    this.assertNotRateLimited(client);
    const data = this.requireVoiceData(client);
    const transport = data.transports.get(body.transportId);
    if (!transport) throw new Error('Unknown transport');
    await transport.connect({ dtlsParameters: body.dtlsParameters as never });
    return { connected: true };
  }

  @SubscribeMessage('produce')
  async onProduce(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body: {
      transportId: string;
      kind: 'audio' | 'video';
      rtpParameters: unknown;
      /** mic | screen | camera | music — defaults from kind when omitted. */
      source?: 'mic' | 'screen' | 'camera' | 'music';
    },
  ) {
    this.assertNotRateLimited(client);
    const data = this.requireVoiceData(client);
    const transport = data.transports.get(body.transportId);
    if (!transport) throw new Error('Unknown transport');

    const kind = body.kind === 'video' ? 'video' : 'audio';
    const source =
      body.source === 'screen' ||
      body.source === 'camera' ||
      body.source === 'music' ||
      body.source === 'mic'
        ? body.source
        : kind === 'video'
          ? 'screen'
          : 'mic';
    if (kind === 'video' && source !== 'screen' && source !== 'camera') {
      throw new Error('Video producers must be screen or camera');
    }
    if (kind === 'audio' && (source === 'screen' || source === 'camera')) {
      throw new Error('Screen/camera must be a video producer');
    }

    // One screen / camera / music producer per user — replace the previous.
    if (source === 'screen' || source === 'camera' || source === 'music') {
      for (const [id, existing] of [...data.producers.entries()]) {
        const meta = this.sfu
          .listProducers(data.roomKey)
          .find((p) => p.producerId === id);
        if (meta?.source === source) {
          try {
            this.sfu.unregisterProducer(data.roomKey, id);
          } catch (err) {
            this.logger.warn(
              `replace-${source} unregister(${id}): ${(err as Error).message}`,
            );
          }
          try {
            if (!existing.closed) existing.close();
          } catch (err) {
            this.logger.warn(
              `replace-${source} close(${id}): ${(err as Error).message}`,
            );
          }
          data.producers.delete(id);
          client.to(this.roomFor(data.roomKey)).emit('producerClosed', {
            producerId: id,
          });
        }
      }
    }

    const producer = await transport.produce({
      kind,
      rtpParameters: body.rtpParameters as never,
      appData: { source },
    });
    data.producers.set(producer.id, producer);
    this.attachProducerScoreHandler(client, data, producer, source);

    producer.on('transportclose', () => {
      try {
        this.sfu.unregisterProducer(data.roomKey, producer.id);
      } catch (err) {
        this.logger.warn(
          `transportclose unregister(${producer.id}): ${(err as Error).message}`,
        );
      }
      data.producers.delete(producer.id);
      data.scoreAdapt.delete(producer.id);
      data.adaptPausedVideo.delete(producer.id);
      // Skip emit if this socket already left — handleDisconnect notifies.
      if (!(client.data as Partial<VoiceSocketData>)?.orgId) return;
      client.to(this.roomFor(data.roomKey)).emit('producerClosed', {
        producerId: producer.id,
      });
    });

    await this.sfu.registerProducer(data.roomKey, producer, {
      producerId: producer.id,
      userId: data.userId,
      userName: data.userName,
      avatarUrl: data.avatarUrl,
      kind,
      source,
      platform: data.platform,
    });

    client.to(this.roomFor(data.roomKey)).emit('newProducer', {
      producerId: producer.id,
      userId: data.userId,
      userName: data.userName,
      avatarUrl: data.avatarUrl,
      kind,
      source,
      platform: data.platform,
    });

    if (data.kind === 'guild' && source === 'mic') {
      // A late joiner (or one who re-produces after a reconnect) must come in
      // silenced if the host already muted them / turned on listen-only.
      if (this.isHostMuted(data.roomKey, data)) {
        await producer.pause().catch(() => undefined);
      }
      void this.broadcastVoiceState(data.roomKey);
    }

    return { id: producer.id, kind, source };
  }

  @SubscribeMessage('closeProducer')
  async onCloseProducer(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { producerId: string },
  ) {
    this.assertNotRateLimited(client);
    const data = this.requireVoiceData(client);
    const producerId = body?.producerId?.trim();
    if (!producerId) throw new Error('producerId required');
    const producer = data.producers.get(producerId);
    if (!producer) return { closed: false };
    try {
      this.sfu.unregisterProducer(data.roomKey, producerId);
    } catch (err) {
      this.logger.warn(
        `closeProducer unregister(${producerId}): ${(err as Error).message}`,
      );
    }
    try {
      if (!producer.closed) producer.close();
    } catch (err) {
      this.logger.warn(
        `closeProducer close(${producerId}): ${(err as Error).message}`,
      );
    }
    data.producers.delete(producerId);
    client.to(this.roomFor(data.roomKey)).emit('producerClosed', { producerId });
    return { closed: true };
  }

  @SubscribeMessage('consume')
  async onConsume(
    @ConnectedSocket() client: Socket,
    @MessageBody()
    body: {
      transportId: string;
      producerId: string;
      rtpCapabilities: unknown;
    },
  ) {
    this.assertNotRateLimited(client);
    const data = this.requireVoiceData(client);
    const transport = data.transports.get(body.transportId);
    if (!transport) throw new Error('Unknown transport');

    const room = await this.sfu.getOrCreateRoom(data.roomKey);
    const rtpCapabilities = body.rtpCapabilities as never;
    if (
      !room.router.canConsume({ producerId: body.producerId, rtpCapabilities })
    ) {
      throw new Error('Cannot consume this producer');
    }

    const consumer = await transport.consume({
      producerId: body.producerId,
      rtpCapabilities,
      paused: true,
    });
    data.consumers.set(consumer.id, consumer);
    this.attachConsumerScoreHandler(data, consumer);

    return {
      id: consumer.id,
      producerId: body.producerId,
      kind: consumer.kind,
      rtpParameters: consumer.rtpParameters,
    };
  }

  @SubscribeMessage('resumeConsumer')
  async onResumeConsumer(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { consumerId: string },
  ) {
    this.assertNotRateLimited(client);
    const data = this.requireVoiceData(client);
    const consumer = data.consumers.get(body.consumerId);
    await consumer?.resume();
    return { resumed: true };
  }

  @SubscribeMessage('setHandRaised')
  onSetHandRaised(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { raised: boolean },
  ) {
    this.assertNotRateLimited(client);
    const data = this.requireVoiceData(client);
    const raised = !!body?.raised;
    let hands = this.raisedHands.get(data.roomKey);
    if (!hands) {
      hands = new Set();
      this.raisedHands.set(data.roomKey, hands);
    }
    if (raised) hands.add(data.userId);
    else hands.delete(data.userId);
    client
      .to(this.roomFor(data.roomKey))
      .emit('handRaised', { userId: data.userId, raised });
    return { raised };
  }

  /** Current host-mute state; joiners call this once after connecting. */
  @SubscribeMessage('getVoiceState')
  async onGetVoiceState(@ConnectedSocket() client: Socket) {
    this.assertNotRateLimited(client);
    const data = this.requireVoiceData(client);
    const sockets = await this.server
      .in(this.roomFor(data.roomKey))
      .fetchSockets();
    return {
      ...this.buildVoiceState(data.roomKey, sockets),
      userId: data.userId,
      canModerate: data.canModerate,
    };
  }

  /** Owner: announcement — everyone but the owner goes listen-only. */
  @SubscribeMessage('muteAll')
  async onMuteAll(@ConnectedSocket() client: Socket) {
    const data = this.assertOwner(client);
    const state = this.guildState(data.roomKey);
    state.listenOnly = true;
    state.hostMuted.clear();
    state.speakers.clear();
    await this.broadcastVoiceState(data.roomKey);
    return { ok: true };
  }

  /** Owner: lifts announcement listen-only and every individual mute. */
  @SubscribeMessage('unmuteAll')
  async onUnmuteAll(@ConnectedSocket() client: Socket) {
    const data = this.assertOwner(client);
    const state = this.guildState(data.roomKey);
    state.listenOnly = false;
    state.hostMuted.clear();
    state.speakers.clear();
    await this.broadcastVoiceState(data.roomKey);
    return { ok: true };
  }

  /** Moderator: mute / unmute one person (works inside or outside listen-only). */
  @SubscribeMessage('muteUser')
  async onMuteUser(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { userId: string; muted: boolean },
  ) {
    const data = this.assertModerator(client);
    const targetId = body?.userId;
    if (!targetId || typeof body.muted !== 'boolean') {
      throw new Error('Invalid mute request');
    }
    const sockets = await this.server
      .in(this.roomFor(data.roomKey))
      .fetchSockets();
    const target = sockets.find(
      (s) => (s.data as Partial<VoiceSocketData>)?.userId === targetId,
    );
    if (!target) throw new Error('That person is not in the voice room');
    if ((target.data as VoiceSocketData).canModerate) {
      throw new Error('Hosts cannot be muted');
    }

    const state = this.guildState(data.roomKey);
    if (body.muted) {
      state.speakers.delete(targetId);
      state.hostMuted.add(targetId);
    } else {
      state.hostMuted.delete(targetId);
      if (state.listenOnly) state.speakers.add(targetId);
    }
    await this.broadcastVoiceState(data.roomKey);
    return { ok: true };
  }

  /**
   * Org owner only. Enforced here, not just hidden in the UI: the target's
   * media is closed and its socket dropped, so a modified client can neither
   * kick others nor ignore being kicked.
   */
  @SubscribeMessage('kick')
  async onKick(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { userId: string },
  ) {
    this.assertNotRateLimited(client);
    const data = this.requireVoiceData(client);
    const targetId = body?.userId;
    if (!targetId || targetId === data.userId) {
      throw new Error('Invalid kick target');
    }
    if (!data.isOwner) {
      throw new Error('Only the org owner can kick');
    }

    return {
      kicked: await this.removeUserFromRoom(data.roomKey, targetId, data.userName),
    };
  }

  /**
   * Drops every live socket of `targetId` in a room. Used by the socket
   * `kick` event and by the HTTP ban route (which has no socket of its own).
   * Returns how many sockets were closed.
   */
  async removeUserFromRoom(
    roomKey: string,
    targetId: string,
    by: string,
    banned = false,
  ): Promise<number> {
    const sockets = await this.server.in(this.roomFor(roomKey)).fetchSockets();
    let kicked = 0;
    for (const s of sockets) {
      if ((s.data as Partial<VoiceSocketData>)?.userId !== targetId) continue;
      s.emit('kicked', { by, ...(banned ? { banned: true } : {}) });
      s.disconnect(true); // handleDisconnect closes its media + notifies the room
      kicked += 1;
    }
    return kicked;
  }

  private assertModerator(client: Socket): VoiceSocketData {
    this.assertNotRateLimited(client);
    const data = this.requireVoiceData(client);
    if (data.kind !== 'guild' || !data.canModerate) {
      throw new Error('Only the owner or guild leaders can do that');
    }
    return data;
  }

  private assertOwner(client: Socket): VoiceSocketData {
    this.assertNotRateLimited(client);
    const data = this.requireVoiceData(client);
    if (data.kind !== 'guild' || !data.isOwner) {
      throw new Error('Only the org owner can do that');
    }
    return data;
  }

  /**
   * Max 50 people at once. A second connection by someone already inside
   * (stale socket after a reconnect, or another device) replaces the old one
   * instead of counting twice.
   */
  private async assertGuildCapacity(roomKey: string, userId: string) {
    const others = await this.replaceOwnSocketsAndCountOthers(roomKey, userId);
    if (others.size >= GUILD_VOICE_MAX_PARTICIPANTS) {
      throw new Error(
        `Guild voice is full (${GUILD_VOICE_MAX_PARTICIPANTS} people max). Try again in a bit.`,
      );
    }
  }

  /** Players + spectators of one game room — small, but not unbounded. */
  private async assertGameCapacity(roomKey: string, userId: string) {
    const others = await this.replaceOwnSocketsAndCountOthers(roomKey, userId);
    if (others.size >= GAME_VOICE_MAX_PARTICIPANTS) {
      throw new Error(
        `Game voice is full (${GAME_VOICE_MAX_PARTICIPANTS} people max).`,
      );
    }
  }

  /** 1-on-1: only the two permitted people; same user on another device replaces. */
  private async assertDirectCapacity(roomKey: string, userId: string) {
    const others = await this.replaceOwnSocketsAndCountOthers(roomKey, userId);
    if (others.size >= DIRECT_VOICE_MAX_PARTICIPANTS) {
      throw new Error('This 1-on-1 call is already full.');
    }
  }

  /**
   * Team voice was the one room kind with no stale-socket replacement — a
   * connection that never got a clean disconnect (app killed, network lost
   * mid-call) stayed in `listOccupants` forever, with nothing before this
   * ever targeting that exact socket to evict it: the ghost showed up as
   * "already in team voice" for every other member, and no live member's own
   * leave could ever reach a socket that wasn't theirs.
   */
  private async assertTeamCapacity(roomKey: string, userId: string) {
    const others = await this.replaceOwnSocketsAndCountOthers(roomKey, userId);
    if (others.size >= TEAM_VOICE_MAX_PARTICIPANTS) {
      throw new Error(
        `Team voice is full (${TEAM_VOICE_MAX_PARTICIPANTS} people max).`,
      );
    }
  }

  private async replaceOwnSocketsAndCountOthers(
    roomKey: string,
    userId: string,
  ) {
    const sockets = await this.server.in(this.roomFor(roomKey)).fetchSockets();
    const others = new Set<string>();
    for (const s of sockets) {
      const id = (s.data as Partial<VoiceSocketData>)?.userId;
      if (!id) continue;
      if (id === userId) {
        // Finish media + peerLeft for the stale socket BEFORE the replacement
        // joins, so peers don't get a late peerLeft after already consuming
        // the new producer.
        s.emit('kicked', { by: 'another device' });
        await this.handleDisconnect(s as unknown as Socket);
        s.disconnect(true);
      } else {
        others.add(id);
      }
    }
    return others;
  }

  private guildState(roomKey: string): GuildRoomState {
    let state = this.guildRooms.get(roomKey);
    if (!state) {
      state = { listenOnly: false, hostMuted: new Set(), speakers: new Set() };
      this.guildRooms.set(roomKey, state);
    }
    return state;
  }

  private isHostMuted(roomKey: string, data: VoiceSocketData): boolean {
    if (data.kind !== 'guild') return false;
    const state = this.guildRooms.get(roomKey);
    if (!state) return false;
    if (state.listenOnly) {
      if (data.isOwner) return false;
      return !state.speakers.has(data.userId);
    }
    if (data.canModerate) return false;
    return state.hostMuted.has(data.userId);
  }

  private buildVoiceState(roomKey: string, sockets: Array<{ data: unknown }>) {
    const mutedIds: string[] = [];
    const moderatorIds: string[] = [];
    const members: Array<{
      id: string;
      name: string;
      avatarUrl: string | null;
      platform: VoiceClientPlatform;
    }> = [];
    const seen = new Set<string>();
    for (const s of sockets) {
      const d = s.data as Partial<VoiceSocketData>;
      if (!d?.userId) continue;
      if (!seen.has(d.userId)) {
        seen.add(d.userId);
        members.push({
          id: d.userId,
          name: d.userName ?? 'Member',
          avatarUrl: d.avatarUrl ?? null,
          platform: d.platform ?? 'web',
        });
      }
      if (d.canModerate) moderatorIds.push(d.userId);
      else if (this.isHostMuted(roomKey, d as VoiceSocketData))
        mutedIds.push(d.userId);
    }
    return {
      listenOnly: this.guildRooms.get(roomKey)?.listenOnly ?? false,
      mutedIds,
      moderatorIds,
      members,
      count: members.length,
      max: GUILD_VOICE_MAX_PARTICIPANTS,
    };
  }

  /**
   * Pushes the mute state to every client and enforces it on the server:
   * a host-muted user's producer is paused here, so even a modified client
   * that ignores the "muted" flag cannot be heard.
   */
  private async broadcastVoiceState(roomKey: string) {
    try {
      const room = this.roomFor(roomKey);
      const sockets = await this.server.in(room).fetchSockets();
      for (const s of sockets) {
        const d = s.data as Partial<VoiceSocketData>;
        if (typeof d?.producers?.values !== 'function') continue;
        const muted = this.isHostMuted(roomKey, d as VoiceSocketData);
        for (const producer of d.producers.values()) {
          // Host mute is mic-only — keep screen/camera video and music playing.
          if (producer.kind !== 'audio') continue;
          const source =
            producer.appData &&
            typeof producer.appData === 'object' &&
            'source' in producer.appData
              ? String((producer.appData as { source?: unknown }).source ?? '')
              : 'mic';
          if (source !== 'mic') continue;
          if (muted && !producer.paused) await producer.pause();
          if (!muted && producer.paused) await producer.resume();
        }
      }
      this.server
        .to(room)
        .emit('voiceState', this.buildVoiceState(roomKey, sockets));
    } catch (err) {
      this.logger.warn(`broadcastVoiceState failed: ${(err as Error).message}`);
    }
  }

  /** Never leave a room muted with nobody left who can unmute it. */
  private async afterGuildLeave(
    data: VoiceSocketData,
    remaining: Array<{ data: unknown }>,
  ) {
    if (remaining.length === 0) {
      this.guildRooms.delete(data.roomKey);
      return;
    }
    const state = this.guildRooms.get(data.roomKey);
    if (!state) return;
    // hostMuted / speakers are kept on purpose: leaving and rejoining must
    // not be a way around a mute. They reset when the room empties.
    const hostLeft = remaining.every(
      (s) => !(s.data as Partial<VoiceSocketData>)?.canModerate,
    );
    if (hostLeft) {
      state.listenOnly = false;
      state.hostMuted.clear();
      state.speakers.clear();
    }
    await this.broadcastVoiceState(data.roomKey);
  }

  /**
   * Who is currently connected to a self-hosted voice room — used by
   * GET /voice/occupancy so chat/lobby can show Discord-style presence
   * without the viewer joining the mediasoup session.
   */
  async listOccupants(
    roomKey: string,
  ): Promise<
    Array<{
      id: string;
      name: string;
      avatarUrl: string | null;
      platform: VoiceClientPlatform;
    }>
  > {
    if (!this.server) return [];
    try {
      const sockets = await this.server
        .in(this.roomFor(roomKey))
        .fetchSockets();
      const seen = new Set<string>();
      const members: Array<{
        id: string;
        name: string;
        avatarUrl: string | null;
        platform: VoiceClientPlatform;
      }> = [];
      for (const s of sockets) {
        const d = s.data as Partial<VoiceSocketData>;
        if (!d?.userId || seen.has(d.userId)) continue;
        seen.add(d.userId);
        members.push({
          id: d.userId,
          name: d.userName ?? 'Member',
          avatarUrl: d.avatarUrl ?? null,
          platform: d.platform ?? 'web',
        });
      }
      return members;
    } catch (err) {
      this.logger.warn(`listOccupants failed: ${(err as Error).message}`);
      return [];
    }
  }

  private async platformByUser(
    roomKey: string,
  ): Promise<Map<string, VoiceClientPlatform>> {
    const map = new Map<string, VoiceClientPlatform>();
    if (!this.server) return map;
    try {
      const sockets = await this.server
        .in(this.roomFor(roomKey))
        .fetchSockets();
      for (const s of sockets) {
        const d = s.data as Partial<VoiceSocketData>;
        if (!d?.userId) continue;
        map.set(d.userId, d.platform ?? 'web');
      }
    } catch {
      /* occupancy enrichment is best-effort */
    }
    return map;
  }

  private roomFor(orgId: string) {
    return `voice:${orgId}`;
  }
}
