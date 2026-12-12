import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { OrgService } from './org.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { PushNotificationService } from '../common/push-notification.service';

describe('OrgService content creators', () => {
  function build(opts: {
    callerRoster?: { orgId: string; isOwner?: boolean } | null;
    callerGuild?: { orgId: string } | null;
    targetRoster?: { orgId: string } | null;
    targetGuild?: { orgId: string } | null;
    contentCreatorRow?: Record<string, unknown> | null;
    liveSessions?: Array<{
      id: string;
      userId: string;
      startedAt: Date;
      endedAt: Date | null;
      durationSec: number | null;
      platforms?: string[];
    }>;
  }) {
    const upsert = jest.fn().mockResolvedValue({
      id: 'cc1',
      userId: 'target',
      games: ['FREE_FIRE'],
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      user: { id: 'target', name: 'Target', avatarUrl: null },
    });
    const create = jest.fn();
    const deleteCc = jest.fn().mockResolvedValue({});
    const findUnique = jest.fn().mockResolvedValue(opts.contentCreatorRow ?? null);
    const findMany = jest.fn().mockResolvedValue([]);

    const prisma = {
      membership: {
        findFirst: jest.fn((args: { where: { userId?: string; orgId?: string } }) => {
          const uid = args?.where?.userId;
          if (uid === 'target') return Promise.resolve(opts.targetRoster ?? null);
          return Promise.resolve(opts.callerRoster ?? null);
        }),
      },
      guildMembership: {
        findFirst: jest.fn((args: { where: { userId?: string; orgId?: string } }) => {
          const uid = args?.where?.userId;
          if (uid === 'target') return Promise.resolve(opts.targetGuild ?? null);
          return Promise.resolve(opts.callerGuild ?? null);
        }),
      },
      contentCreator: {
        upsert,
        create,
        delete: deleteCc,
        findUnique,
        findMany,
      },
      liveSession: {
        findMany: jest.fn().mockResolvedValue(opts.liveSessions ?? []),
      },
    } as unknown as PrismaService;

    const service = new OrgService(
      prisma,
      { publish: jest.fn(), publishToUser: jest.fn() } as unknown as RealtimeService,
      { tokensFor: () => [], send: jest.fn() } as unknown as PushNotificationService,
      { buildDeliveryUrl: jest.fn().mockReturnValue(null) } as any,
      { signAsync: jest.fn().mockResolvedValue('tok') } as any,
    );
    return { service, prisma, upsert, deleteCc, findMany };
  }

  describe('addContentCreator', () => {
    it('refuses anyone but the owner', async () => {
      const { service } = build({ callerRoster: { orgId: 'o1', isOwner: false } });
      await expect(
        service.addContentCreator('u1', 'target', ['FREE_FIRE']),
      ).rejects.toThrow(ForbiddenException);
    });

    it('refuses to add someone outside the org', async () => {
      const { service } = build({
        callerRoster: { orgId: 'o1', isOwner: true },
        targetRoster: null,
        targetGuild: null,
      });
      await expect(service.addContentCreator('u1', 'target', [])).rejects.toThrow(
        BadRequestException,
      );
    });

    it('upserts the content creator row, deduping games, and returns zeroed stats', async () => {
      const { service, upsert } = build({
        callerRoster: { orgId: 'o1', isOwner: true },
        targetGuild: { orgId: 'o1' },
      });
      const row = await service.addContentCreator('u1', 'target', [
        'FREE_FIRE',
        'FREE_FIRE',
        ' BGMI ',
      ]);
      expect(upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { orgId_userId: { orgId: 'o1', userId: 'target' } },
          create: expect.objectContaining({ games: ['FREE_FIRE', 'BGMI'] }),
          update: { games: ['FREE_FIRE', 'BGMI'] },
        }),
      );
      expect(row.stats).toEqual({
        totalSessions: 0,
        totalMinutes: 0,
        avgMinutesPerDay: 0,
        perPlatform: {
          youtube: { totalSessions: 0, totalMinutes: 0 },
          twitch: { totalSessions: 0, totalMinutes: 0 },
          kick: { totalSessions: 0, totalMinutes: 0 },
        },
      });
    });
  });

  describe('removeContentCreator', () => {
    it('refuses anyone but the owner', async () => {
      const { service } = build({ callerRoster: { orgId: 'o1', isOwner: false } });
      await expect(service.removeContentCreator('u1', 'target')).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('404s when the target is not a content creator', async () => {
      const { service } = build({
        callerRoster: { orgId: 'o1', isOwner: true },
        contentCreatorRow: null,
      });
      await expect(service.removeContentCreator('u1', 'target')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('deletes the row once found', async () => {
      const { service, deleteCc } = build({
        callerRoster: { orgId: 'o1', isOwner: true },
        contentCreatorRow: { id: 'cc1' },
      });
      await service.removeContentCreator('u1', 'target');
      expect(deleteCc).toHaveBeenCalledWith({ where: { id: 'cc1' } });
    });
  });

  describe('live stats', () => {
    it('computes total minutes and an average per day actually streamed, ignoring an in-progress session', async () => {
      const { service } = build({
        callerRoster: { orgId: 'o1' },
        contentCreatorRow: {
          id: 'cc1',
          userId: 'target',
          games: ['FREE_FIRE'],
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          user: { id: 'target', name: 'Target', avatarUrl: null },
        },
        liveSessions: [
          {
            id: 's1',
            userId: 'target',
            startedAt: new Date('2026-01-01T10:00:00.000Z'),
            endedAt: new Date('2026-01-01T11:00:00.000Z'),
            durationSec: 3600,
            platforms: ['youtube', 'twitch'],
          },
          {
            id: 's2',
            userId: 'target',
            startedAt: new Date('2026-01-02T10:00:00.000Z'),
            endedAt: new Date('2026-01-02T10:30:00.000Z'),
            durationSec: 1800,
            platforms: ['kick'],
          },
          // Still live — no duration yet, must not break the average.
          {
            id: 's3',
            userId: 'target',
            startedAt: new Date('2026-01-03T10:00:00.000Z'),
            endedAt: null,
            durationSec: null,
            platforms: ['youtube'],
          },
        ],
      });

      const profile = await service.getContentCreatorProfile('u1', 'target');

      expect(profile.stats).toEqual({
        totalSessions: 3,
        totalMinutes: 90, // OR / wall-clock: 60 + 30
        avgMinutesPerDay: 45, // 90 minutes over 2 distinct days actually ended
        perPlatform: {
          // Multi-platform session credits full duration to each destination.
          youtube: { totalSessions: 1, totalMinutes: 60 },
          twitch: { totalSessions: 1, totalMinutes: 60 },
          kick: { totalSessions: 1, totalMinutes: 30 },
        },
      });
      expect(profile.history).toHaveLength(3);
      expect(profile.history.map((h) => h.platforms)).toEqual([
        ['youtube', 'twitch'],
        ['kick'],
        ['youtube'],
      ]);
    });
  });
});
