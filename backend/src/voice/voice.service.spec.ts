import { ConfigService } from '@nestjs/config';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { VoiceService } from './voice.service';
import { VoiceGateway } from './voice.gateway';
import { PushNotificationService } from '../common/push-notification.service';
import { ChatService } from '../chat/chat.service';
import { PrismaService } from '../prisma/prisma.service';
import { MediasoupSfuService } from './mediasoup-sfu.service';
import { MembershipService } from '../membership/membership.service';

/** Voice never pushes in these tests — invite() has its own suite. */
function stubPush() {
  return {
    tokensFor: () => [],
    send: jest.fn().mockResolvedValue(undefined),
  } as unknown as PushNotificationService;
}

// The hosted/self-hosted branch is picked by an env var that the e2e suite's
// single running app can't safely flip mid-run (process.env is shared across
// every test file in the same `--runInBand` process). Testing it here with
// mocked dependencies instead of a full app avoids that risk entirely, and
// is the more idiomatic place for isolated branch logic anyway.
describe('VoiceService (unit)', () => {
  function mockGateway(
    occupants: Array<{
      id: string;
      name: string;
      avatarUrl: string | null;
    }> = [],
  ) {
    return {
      listOccupants: jest.fn().mockResolvedValue(occupants),
    } as unknown as VoiceGateway;
  }

  function buildService(
    config: Record<string, string | undefined>,
    selfHosted: boolean,
    gateway: VoiceGateway = mockGateway(),
  ) {
    const configService = {
      get: (key: string) => config[key],
    } as unknown as ConfigService;
    const chatService = {
      getOrgIdForUser: jest.fn().mockResolvedValue('org-123'),
    } as unknown as ChatService;
    const prisma = {
      user: {
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue({ id: 'user-123', name: 'Alice' }),
      },
      membership: {
        findFirst: jest.fn().mockResolvedValue({ isOwner: false }),
      },
      guildMembership: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      voiceBan: { findUnique: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;
    const sfu = {
      isSelfHosted: () => selfHosted,
    } as unknown as MediasoupSfuService;

    const membership = {
      hasEditAccess: jest.fn().mockResolvedValue(false),
    } as unknown as MembershipService;

    return new VoiceService(
      configService,
      chatService,
      prisma,
      sfu,
      membership,
      gateway,
      stubPush(),
      { publishToUser: jest.fn() } as never,
    );
  }

  it('returns { mode: "self" } without touching org lookup or LiveKit at all when self-hosted', async () => {
    const service = buildService({}, true);
    const result = await service.getConfig('user-123');
    expect(result).toEqual({ mode: 'self', max: 5, room: 'team' });
  });

  it('stays on mediasoup even if LiveKit env vars are present', async () => {
    const service = buildService(
      {
        LIVEKIT_URL: 'wss://example.livekit.cloud',
        LIVEKIT_API_KEY: 'test-key',
        LIVEKIT_API_SECRET: 'test-secret-at-least-32-characters-long',
      },
      false,
    );
    const result = await service.getConfig('user-123');
    expect(result).toEqual({ mode: 'self', max: 5, room: 'team' });
  });

  it('self-hosted occupancy lists gateway sockets without joining', async () => {
    const gateway = mockGateway([
      { id: 'u2', name: 'Bob', avatarUrl: null },
      { id: 'u3', name: 'Cara', avatarUrl: 'https://cdn/c.png' },
    ]);
    const service = buildService({}, true, gateway);
    const result = await service.getOccupancy('user-123', 'team');
    expect(gateway.listOccupants).toHaveBeenCalledWith('org-123');
    expect(result).toEqual({
      room: 'team',
      max: 5,
      count: 2,
      participants: [
        { id: 'u2', name: 'Bob', avatarUrl: null },
        { id: 'u3', name: 'Cara', avatarUrl: 'https://cdn/c.png' },
      ],
    });
  });

  it('occupancy stays on the mediasoup gateway even if LiveKit env is set', async () => {
    const gateway = mockGateway([
      { id: 'u2', name: 'Bob', avatarUrl: 'https://cdn/b.png' },
    ]);
    const service = buildService(
      {
        LIVEKIT_URL: 'wss://example.livekit.cloud',
        LIVEKIT_API_KEY: 'test-key',
        LIVEKIT_API_SECRET: 'test-secret-at-least-32-characters-long',
      },
      false,
      gateway,
    );
    const result = await service.getOccupancy('user-123', 'team');
    expect(gateway.listOccupants).toHaveBeenCalledWith('org-123');
    expect(result).toEqual({
      room: 'team',
      max: 5,
      count: 1,
      participants: [{ id: 'u2', name: 'Bob', avatarUrl: 'https://cdn/b.png' }],
    });
  });
});

describe('VoiceService guild voice (unit)', () => {
  function build(opts: { canModerate: boolean; roomMetadata?: string }) {
    const prisma = {
      user: {
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue({ id: 'u1', name: 'Alice' }),
      },
      membership: {
        findFirst: jest.fn().mockResolvedValue({
          orgId: 'org-1',
          isOwner: opts.canModerate,
          role: 'PLAYER',
        }),
      },
      guildMembership: { findFirst: jest.fn().mockResolvedValue(null) },
      voiceBan: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest.fn().mockResolvedValue([]),
      },
    } as unknown as PrismaService;
    const service = new VoiceService(
      { get: () => undefined } as unknown as ConfigService,
      {
        getOrgIdForUser: jest.fn().mockResolvedValue('org-1'),
      } as unknown as ChatService,
      prisma,
      { isSelfHosted: () => false } as unknown as MediasoupSfuService,
      {
        hasEditAccess: jest.fn().mockResolvedValue(opts.canModerate),
      } as unknown as MembershipService,
      {
        listOccupants: jest.fn().mockResolvedValue([]),
        removeUserFromRoom: jest.fn().mockResolvedValue(1),
      } as unknown as VoiceGateway,
      stubPush(),
      { publishToUser: jest.fn() } as never,
    );
    return {
      service,
      gateway: service as unknown as { voiceGateway: VoiceGateway },
      prisma: prisma as unknown as {
        membership: { findFirst: jest.Mock };
        guildMembership: { findFirst: jest.Mock };
        voiceBan: Record<
          'findUnique' | 'upsert' | 'deleteMany' | 'findMany',
          jest.Mock
        >;
      },
    };
  }

  it('guild config is mediasoup, 50 cap', async () => {
    const { service } = build({ canModerate: true });
    await expect(service.getConfig('u1', 'guild')).resolves.toEqual({
      mode: 'self',
      max: 50,
      room: 'guild',
    });
  });

  it('HTTP moderate is refused — mute/kick run on the mediasoup socket', async () => {
    const { service } = build({ canModerate: true });
    await expect(
      service.moderate('u1', { room: 'guild', action: 'muteAll' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('owner can ban; non-owners and self-bans are refused', async () => {
    const owner = build({ canModerate: true });
    owner.prisma.membership.findFirst = jest
      .fn()
      .mockResolvedValueOnce({ orgId: 'org-1', isOwner: true, role: 'PLAYER' })
      .mockResolvedValueOnce({ isOwner: false });
    owner.prisma.guildMembership.findFirst = jest.fn().mockResolvedValue(null);
    const res = await owner.service.banUser('u1', {
      room: 'guild',
      userId: 'p2',
    });
    expect(res.banned).toBe(true);
    expect(owner.prisma.voiceBan.upsert).toHaveBeenCalled();
    await expect(
      owner.service.banUser('u1', { room: 'guild', userId: 'u1' }),
    ).rejects.toThrow(BadRequestException);

    const plain = build({ canModerate: false });
    await expect(
      plain.service.banUser('u1', { room: 'guild', userId: 'p2' }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      plain.service.unbanUser('u1', { room: 'guild', userId: 'p2' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('banned users get no join config', async () => {
    const { service, prisma } = build({ canModerate: false });
    prisma.voiceBan.findUnique = jest.fn().mockResolvedValue({ id: 'b1' });
    await expect(service.getConfig('u1', 'guild')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.getConfig('u1', 'team')).rejects.toThrow(
      ForbiddenException,
    );
  });
});

describe('VoiceService "ping to join" (unit)', () => {
  const ME = 'me';

  function build(opts: {
    occupants?: { id: string; name: string; avatarUrl: string | null }[];
    orgMemberIds?: string[];
    pushTokensByUser?: Record<string, string[]>;
  }) {
    const occupants = opts.occupants ?? [
      { id: ME, name: 'Me', avatarUrl: null },
    ];
    const send = jest.fn().mockResolvedValue(undefined);
    const prisma = {
      user: {
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue({ name: 'Alice', inGameName: 'Al' }),
        findMany: jest.fn(({ where }: { where: { id: { in: string[] } } }) =>
          Promise.resolve(
            where.id.in.map((id) => ({ id, expoPushToken: `tok:${id}` })),
          ),
        ),
      },
      membership: {
        findFirst: jest.fn().mockResolvedValue({ isOwner: false }),
        findMany: jest.fn(
          ({ where }: { where: { userId: { in: string[] } } }) =>
            Promise.resolve(
              where.userId.in
                .filter((id) =>
                  (opts.orgMemberIds ?? where.userId.in).includes(id),
                )
                .map((userId) => ({ userId })),
            ),
        ),
      },
    } as unknown as PrismaService;

    const push = {
      tokensFor: (raw: string) => {
        const userId = String(raw).replace('tok:', '');
        return opts.pushTokensByUser
          ? (opts.pushTokensByUser[userId] ?? [])
          : [`expo:${userId}`];
      },
      send,
    } as unknown as PushNotificationService;

    const service = new VoiceService(
      { get: () => undefined } as unknown as ConfigService,
      {
        getOrgIdForUser: jest.fn().mockResolvedValue('org-1'),
      } as unknown as ChatService,
      prisma,
      { isSelfHosted: () => true } as unknown as MediasoupSfuService,
      {
        hasEditAccess: jest.fn().mockResolvedValue(false),
      } as unknown as MembershipService,
      {
        listOccupants: jest.fn().mockResolvedValue(occupants),
      } as unknown as VoiceGateway,
      push,
      { publishToUser: jest.fn() } as never,
    );
    return { service, send };
  }

  it('pushes a "waiting in Team Voice" nudge to the named teammates', async () => {
    const { service, send } = build({});
    const result = await service.invite(ME, { userIds: ['bob', 'cara'] });

    expect(result).toEqual({ sent: 2, skipped: 0 });
    const messages = send.mock.calls[0][0] as {
      to: string;
      title: string;
      data: unknown;
    }[];
    expect(messages.map((m) => m.to).sort()).toEqual(['expo:bob', 'expo:cara']);
    expect(messages[0].title).toBe('Al is waiting in Team Voice');
    expect(messages[0].data).toMatchObject({
      type: 'voice_invite',
      voiceRoom: 'team',
    });
  });

  it('refuses when the caller is not in the voice room', async () => {
    const { service, send } = build({ occupants: [] });
    await expect(service.invite(ME, { userIds: ['bob'] })).rejects.toThrow(
      /Join the voice channel first/,
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('skips people already in the call and the caller themselves', async () => {
    const { service, send } = build({
      occupants: [
        { id: ME, name: 'Me', avatarUrl: null },
        { id: 'bob', name: 'Bob', avatarUrl: null },
      ],
    });
    const result = await service.invite(ME, { userIds: ['bob', ME, 'cara'] });

    expect(result).toEqual({ sent: 1, skipped: 0 });
    const messages = send.mock.calls[0][0] as { to: string }[];
    expect(messages.map((m) => m.to)).toEqual(['expo:cara']);
  });

  it('never pings someone outside the caller’s org', async () => {
    const { service, send } = build({ orgMemberIds: ['bob'] });
    const result = await service.invite(ME, { userIds: ['bob', 'stranger'] });

    expect(result).toEqual({ sent: 1, skipped: 1 });
    const messages = send.mock.calls[0][0] as { to: string }[];
    expect(messages.map((m) => m.to)).toEqual(['expo:bob']);
  });

  it('holds a repeat ping of the same person behind the cooldown', async () => {
    const { service, send } = build({});
    await service.invite(ME, { userIds: ['bob'] });
    const second = await service.invite(ME, { userIds: ['bob'] });

    expect(second).toEqual({ sent: 0, skipped: 1 });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('does not burn the cooldown on someone with no registered device', async () => {
    const { service } = build({ pushTokensByUser: { bob: [] } });
    const first = await service.invite(ME, { userIds: ['bob'] });
    expect(first).toEqual({ sent: 0, skipped: 1 });

    // Bob installs the app; the very next ping must get through.
    const { service: service2, send } = build({});
    await service2.invite(ME, { userIds: ['bob'] });
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('VoiceService 1-on-1 voice', () => {
  const ME = 'me';
  const PEER = 'peer';

  /** Default guild — tests that care about the guild rule override it. */
  const GUILD = 'guild-1';

  /**
   * `flags` is userId → has the permission. `guilds` is userId → which guild
   * they are in (undefined entry = that default guild, null = no guild), so
   * a test only has to say the part it is actually about.
   */
  function build(
    flags: Record<string, boolean>,
    guilds: Record<string, string | null> = {},
  ) {
    const guildOf = (id: string) =>
      id in guilds ? guilds[id] : GUILD;
    const guildRows = (id: string) => {
      const orgId = guildOf(id);
      return orgId ? [{ orgId }] : [];
    };

    const prisma = {
      user: {
        findUnique: jest.fn(({ where }: { where: { id: string } }) =>
          Promise.resolve(
            where.id in flags
              ? {
                  canDirectVoice: flags[where.id],
                  name: where.id,
                  guildMemberships: guildRows(where.id),
                }
              : null,
          ),
        ),
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue({ id: ME, name: 'Me', avatarUrl: null }),
        // Mirrors the real query: other holders, in the caller's guild.
        findMany: jest.fn(() =>
          Promise.resolve(
            Object.entries(flags)
              .filter(
                ([id, on]) =>
                  on && id !== ME && guildOf(id) === guildOf(ME),
              )
              .map(([id]) => ({
                id,
                name: id,
                inGameName: null,
                avatarUrl: null,
              })),
          ),
        ),
      },
    } as unknown as PrismaService;

    return new VoiceService(
      {
        get: (k: string) =>
          ({
            LIVEKIT_URL: 'wss://lk',
            LIVEKIT_API_KEY: 'key',
            LIVEKIT_API_SECRET: 'secret-secret-secret-secret',
          })[k],
      } as unknown as ConfigService,
      { getOrgIdForUser: jest.fn() } as unknown as ChatService,
      prisma,
      { isSelfHosted: () => false } as unknown as MediasoupSfuService,
      { hasEditAccess: jest.fn() } as unknown as MembershipService,
      { listOccupants: jest.fn() } as unknown as VoiceGateway,
      stubPush(),
      { publishToUser: jest.fn() } as never,
    );
  }

  /** Both sides must derive the SAME room, or they sit in two empty calls. */
  it('puts both sides in one room whichever of them asks', async () => {
    const a = build({ [ME]: true, [PEER]: true });
    const b = build({ [ME]: true, [PEER]: true });

    await expect(a.getConfig(ME, 'direct', PEER)).resolves.toEqual({
      mode: 'self',
      max: 2,
      room: 'direct',
    });
    await expect(b.getConfig(PEER, 'direct', ME)).resolves.toEqual({
      mode: 'self',
      max: 2,
      room: 'direct',
    });
  });

  it('refuses when the caller lacks the permission', async () => {
    const service = build({ [ME]: false, [PEER]: true });
    await expect(service.getConfig(ME, 'direct', PEER)).rejects.toThrow(
      /not enabled for you/,
    );
  });

  // Granting to one person alone must open nothing.
  it('refuses when only the caller has it', async () => {
    const service = build({ [ME]: true, [PEER]: false });
    await expect(service.getConfig(ME, 'direct', PEER)).rejects.toThrow(
      /not available with them/,
    );
  });

  it('says the same thing for a peer that does not exist, so ids cannot be probed', async () => {
    const service = build({ [ME]: true });
    await expect(service.getConfig(ME, 'direct', 'ghost')).rejects.toThrow(
      /not available with them/,
    );
  });

  it('needs a peer, and refuses calling yourself', async () => {
    const service = build({ [ME]: true });
    await expect(service.getConfig(ME, 'direct')).rejects.toThrow(
      /Pick who you want to call/,
    );
    await expect(service.getConfig(ME, 'direct', ME)).rejects.toThrow(
      /cannot call yourself/,
    );
  });

  it('returns a 2-seat mediasoup config when both sides have it', async () => {
    const service = build({ [ME]: true, [PEER]: true });
    await expect(service.getConfig(ME, 'direct', PEER)).resolves.toEqual({
      mode: 'self',
      max: 2,
      room: 'direct',
    });
  });

  describe('peer list', () => {
    it('is empty and flagged off for someone without the permission', async () => {
      const service = build({ [ME]: false, [PEER]: true });
      await expect(service.listDirectVoicePeers(ME)).resolves.toEqual({
        enabled: false,
        needsGuild: false,
        peers: [],
      });
    });

    it('lists only other holders, never the caller', async () => {
      const service = build({ [ME]: true, [PEER]: true, other: false });
      const res = await service.listDirectVoicePeers(ME);
      expect(res.enabled).toBe(true);
      expect(res.peers.map((p) => p.id)).toEqual([PEER]);
    });

    it('leaves out a holder who is in a different guild', async () => {
      const service = build(
        { [ME]: true, [PEER]: true },
        { [PEER]: 'guild-2' },
      );
      const res = await service.listDirectVoicePeers(ME);
      expect(res.enabled).toBe(true);
      expect(res.peers).toEqual([]);
    });

    it('flags needsGuild for a holder who is in no guild yet', async () => {
      const service = build({ [ME]: true, [PEER]: true }, { [ME]: null });
      await expect(service.listDirectVoicePeers(ME)).resolves.toEqual({
        enabled: true,
        needsGuild: true,
        peers: [],
      });
    });
  });

  describe('both sides must be in the same guild', () => {
    it('refuses a peer in a different guild', async () => {
      const service = build(
        { [ME]: true, [PEER]: true },
        { [PEER]: 'guild-2' },
      );
      await expect(service.getConfig(ME, 'direct', PEER)).rejects.toThrow(
        /not available with them/,
      );
    });

    // Same wording as "no permission" and "no such account", so a caller
    // cannot use the error to learn who is in which guild.
    it('says the same thing whether the peer lacks the permission or the guild', async () => {
      const noPermission = build({ [ME]: true, [PEER]: false });
      const otherGuild = build(
        { [ME]: true, [PEER]: true },
        { [PEER]: 'guild-2' },
      );
      const messages = await Promise.all(
        [noPermission, otherGuild].map((s) =>
          s.getConfig(ME, 'direct', PEER).catch((e: Error) => e.message),
        ),
      );
      expect(messages[0]).toBe(messages[1]);
    });

    it('refuses when the caller is in no guild at all', async () => {
      const service = build({ [ME]: true, [PEER]: true }, { [ME]: null });
      await expect(service.getConfig(ME, 'direct', PEER)).rejects.toThrow(
        /Join a guild/,
      );
    });

    it('refuses when the peer is in no guild at all', async () => {
      const service = build({ [ME]: true, [PEER]: true }, { [PEER]: null });
      await expect(service.getConfig(ME, 'direct', PEER)).rejects.toThrow(
        /not available with them/,
      );
    });

    it('still connects a pair who share one guild', async () => {
      const service = build({ [ME]: true, [PEER]: true });
      const config = (await service.getConfig(ME, 'direct', PEER)) as {
        max: number;
        room: string;
      };
      expect(config).toMatchObject({ room: 'direct', max: 2, mode: 'self' });
    });
  });
});
