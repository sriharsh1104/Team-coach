import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { StatusService } from './status.service';

describe('StatusService', () => {
  const prisma: any = {
    membership: { findUnique: jest.fn(), findMany: jest.fn() },
    guildMembership: { findUnique: jest.fn(), findMany: jest.fn() },
    userStatus: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      count: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    statusPrivacy: { findUnique: jest.fn(), upsert: jest.fn() },
    statusMute: { findMany: jest.fn(), upsert: jest.fn(), deleteMany: jest.fn() },
    statusView: { findMany: jest.fn(), findUnique: jest.fn(), upsert: jest.fn(), count: jest.fn() },
    statusReaction: { upsert: jest.fn(), deleteMany: jest.fn(), findMany: jest.fn() },
    statusReply: { create: jest.fn() },
    statusReport: { upsert: jest.fn() },
    userBlock: { findMany: jest.fn(), findFirst: jest.fn() },
    user: { findMany: jest.fn(), findUnique: jest.fn() },
    userReport: { create: jest.fn() },
  };
  const storage = {
    storeUploadedFile: jest.fn(),
    deleteFile: jest.fn().mockResolvedValue(undefined),
  };
  const jwt = { signAsync: jest.fn().mockResolvedValue('tok') };
  const realtime = { publishToUser: jest.fn() };
  const push = { tokensFor: jest.fn().mockReturnValue([]), send: jest.fn() };
  const chat = {
    dmChannelKey: jest.fn().mockReturnValue('dm:a:b'),
    createMessage: jest.fn(),
  };
  const chatGateway = { broadcastNewMessage: jest.fn() };
  let service: StatusService;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.membership.findUnique.mockResolvedValue({ orgId: 'org-1' });
    prisma.guildMembership.findUnique.mockResolvedValue(null);
    prisma.membership.findMany.mockResolvedValue([
      { userId: 'u1', orgId: 'org-1' },
      { userId: 'u2', orgId: 'org-1' },
    ]);
    prisma.guildMembership.findMany.mockResolvedValue([]);
    prisma.userStatus.findMany.mockResolvedValue([]);
    prisma.statusPrivacy.findUnique.mockResolvedValue(null);
    prisma.statusMute.findMany.mockResolvedValue([]);
    prisma.statusView.findMany.mockResolvedValue([]);
    prisma.userBlock.findMany.mockResolvedValue([]);
    prisma.userBlock.findFirst.mockResolvedValue(null);
    prisma.userStatus.count.mockResolvedValue(0);
    service = new StatusService(
      prisma,
      storage as any,
      jwt as any,
      realtime as any,
      push as any,
      chat as any,
      chatGateway as any,
    );
  });

  it('rejects status when the user is not in an org', async () => {
    prisma.membership.findUnique.mockResolvedValue(null);
    prisma.guildMembership.findUnique.mockResolvedValue(null);
    await expect(service.list('u1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lists live statuses the viewer is allowed to see', async () => {
    prisma.userStatus.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: 's1',
          userId: 'u1',
          orgId: 'org-1',
          kind: 'TEXT',
          text: 'Mine',
          caption: '',
          mediaFileKey: null,
          imageFileKey: null,
          gifUrl: null,
          backgroundColor: '#111',
          fontStyle: 'bold',
          textAlign: 'center',
          overlaysJson: null,
          audienceMode: 'CONTACTS',
          audienceUserIds: ['u2'],
          allowReshare: false,
          sourceStatusId: null,
          createdAt: new Date(Date.now() - 60_000),
          expiresAt: new Date(Date.now() + 23 * 60 * 60 * 1000),
          deletedAt: null,
          user: { id: 'u1', name: 'Me', avatarUrl: null, avatarFileKey: null },
          views: [],
          reactions: [],
          mentions: [],
        },
        {
          id: 's2',
          userId: 'u2',
          orgId: 'org-1',
          kind: 'TEXT',
          text: 'Hi',
          caption: '',
          mediaFileKey: null,
          imageFileKey: null,
          gifUrl: null,
          backgroundColor: '#111',
          fontStyle: 'bold',
          textAlign: 'center',
          overlaysJson: null,
          audienceMode: 'CONTACTS',
          audienceUserIds: ['u1'],
          allowReshare: false,
          sourceStatusId: null,
          createdAt: new Date(Date.now() - 30_000),
          expiresAt: new Date(Date.now() + 23 * 60 * 60 * 1000),
          deletedAt: null,
          user: { id: 'u2', name: 'Pal', avatarUrl: null, avatarFileKey: null },
          views: [],
          reactions: [],
          mentions: [],
        },
      ]);

    const feed = await service.list('u1');
    expect(feed.mine?.items[0].text).toBe('Mine');
    expect(feed.recent).toHaveLength(1);
    expect(feed.recent[0].name).toBe('Pal');
  });

  it('hides a restricted status from someone outside the audience', async () => {
    prisma.userStatus.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: 's2',
          userId: 'u2',
          orgId: 'org-1',
          kind: 'TEXT',
          text: 'Secret',
          caption: '',
          mediaFileKey: null,
          imageFileKey: null,
          gifUrl: null,
          backgroundColor: null,
          fontStyle: null,
          textAlign: null,
          overlaysJson: null,
          audienceMode: 'ONLY_SHARE_WITH',
          audienceUserIds: ['u3'],
          allowReshare: false,
          sourceStatusId: null,
          createdAt: new Date(),
          expiresAt: new Date(Date.now() + 100000),
          deletedAt: null,
          user: { id: 'u2', name: 'Pal', avatarUrl: null, avatarFileKey: null },
          views: [],
          reactions: [],
          mentions: [],
        },
      ]);
    prisma.membership.findMany.mockResolvedValue([
      { userId: 'u1', orgId: 'org-1' },
      { userId: 'u2', orgId: 'org-1' },
      { userId: 'u3', orgId: 'org-1' },
    ]);
    const feed = await service.list('u1');
    expect(feed.recent).toHaveLength(0);
    expect(feed.viewed).toHaveLength(0);
  });

  it('rejects empty text statuses', async () => {
    await expect(service.create('u1', { text: '   ' }, undefined)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('soft-deletes every live item the owner clears', async () => {
    prisma.userStatus.findMany.mockResolvedValue([
      {
        id: 's1',
        orgId: 'org-1',
        audienceUserIds: ['u2'],
        mentions: [],
      },
    ]);
    prisma.userStatus.updateMany.mockResolvedValue({ count: 1 });
    await service.clear('u1');
    expect(prisma.userStatus.updateMany).toHaveBeenCalled();
  });
});
