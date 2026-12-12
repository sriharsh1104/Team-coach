import { ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LiveService } from './live.service';
import { PrismaService } from '../prisma/prisma.service';

describe('LiveService live sessions', () => {
  function build(opts: {
    roster?: { orgId: string } | null;
    guild?: { orgId: string } | null;
  }) {
    const create = jest.fn().mockResolvedValue({ id: 'sess1' });
    const update = jest.fn().mockResolvedValue({});
    const prisma = {
      membership: { findFirst: jest.fn().mockResolvedValue(opts.roster ?? null) },
      guildMembership: { findFirst: jest.fn().mockResolvedValue(opts.guild ?? null) },
      liveSession: {
        create,
        update,
        findUnique: jest.fn(),
      },
    } as unknown as PrismaService;
    const service = new LiveService({ get: jest.fn() } as unknown as ConfigService, prisma);
    return { service, prisma, create, update };
  }

  describe('startLiveSession', () => {
    it('records the session against the roster org when the caller has one', async () => {
      const { service, create } = build({ roster: { orgId: 'org-roster' } });
      await service.startLiveSession('u1', ['youtube', 'twitch', 'youtube']);
      expect(create).toHaveBeenCalledWith({
        data: {
          orgId: 'org-roster',
          userId: 'u1',
          platforms: ['youtube', 'twitch'],
        },
        select: { id: true },
      });
    });

    it('falls back to the guild org when there is no roster seat', async () => {
      const { service, create } = build({ roster: null, guild: { orgId: 'org-guild' } });
      await service.startLiveSession('u1');
      expect(create).toHaveBeenCalledWith({
        data: { orgId: 'org-guild', userId: 'u1', platforms: [] },
        select: { id: true },
      });
    });

    it('refuses someone with no org at all', async () => {
      const { service } = build({ roster: null, guild: null });
      await expect(service.startLiveSession('u1')).rejects.toThrow(
        /not part of an org/,
      );
    });
  });

  describe('endLiveSession', () => {
    it('sets endedAt and the elapsed durationSec', async () => {
      const { service, prisma, update } = build({});
      const startedAt = new Date('2026-01-01T10:00:00.000Z');
      (prisma.liveSession.findUnique as jest.Mock).mockResolvedValue({
        id: 'sess1',
        userId: 'u1',
        startedAt,
        endedAt: null,
      });
      jest.useFakeTimers().setSystemTime(new Date('2026-01-01T10:05:30.000Z'));

      await service.endLiveSession('u1', 'sess1');

      expect(update).toHaveBeenCalledWith({
        where: { id: 'sess1' },
        data: { endedAt: new Date('2026-01-01T10:05:30.000Z'), durationSec: 330 },
      });
      jest.useRealTimers();
    });

    it('refuses to end someone else’s session', async () => {
      const { service, prisma } = build({});
      (prisma.liveSession.findUnique as jest.Mock).mockResolvedValue({
        id: 'sess1',
        userId: 'other',
        startedAt: new Date(),
        endedAt: null,
      });
      await expect(service.endLiveSession('u1', 'sess1')).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('is a no-op for an already-ended session', async () => {
      const { service, prisma, update } = build({});
      (prisma.liveSession.findUnique as jest.Mock).mockResolvedValue({
        id: 'sess1',
        userId: 'u1',
        startedAt: new Date(),
        endedAt: new Date(),
      });
      await service.endLiveSession('u1', 'sess1');
      expect(update).not.toHaveBeenCalled();
    });

    it('is a no-op for an unknown session id', async () => {
      const { service, prisma, update } = build({});
      (prisma.liveSession.findUnique as jest.Mock).mockResolvedValue(null);
      await expect(service.endLiveSession('u1', 'missing')).resolves.toEqual({
        ok: true,
      });
      expect(update).not.toHaveBeenCalled();
    });
  });
});
