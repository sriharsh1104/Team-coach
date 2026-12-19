import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { StatusService } from './status.service';

describe('StatusService', () => {
  const prisma = {
    membership: { findUnique: jest.fn(), findMany: jest.fn() },
    guildMembership: { findUnique: jest.fn(), findMany: jest.fn() },
    userStatus: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      upsert: jest.fn(),
      delete: jest.fn(),
      deleteMany: jest.fn(),
    },
  };
  const storage = {
    storeUploadedFile: jest.fn(),
    deleteFile: jest.fn().mockResolvedValue(undefined),
  };
  const jwt = { signAsync: jest.fn().mockResolvedValue('tok') };
  let service: StatusService;

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.membership.findUnique.mockResolvedValue({ orgId: 'org-1' });
    prisma.guildMembership.findUnique.mockResolvedValue(null);
    prisma.membership.findMany.mockResolvedValue([{ userId: 'u1' }, { userId: 'u2' }]);
    prisma.guildMembership.findMany.mockResolvedValue([]);
    prisma.userStatus.findMany.mockResolvedValue([]);
    service = new StatusService(prisma as any, storage as any, jwt as any);
  });

  it('rejects status when the user is not in an org', async () => {
    prisma.membership.findUnique.mockResolvedValue(null);
    prisma.guildMembership.findUnique.mockResolvedValue(null);
    await expect(service.list('u1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lists only live statuses in the viewer org', async () => {
    prisma.userStatus.findMany
      .mockResolvedValueOnce([]) // purgeExpired
      .mockResolvedValueOnce([
        {
          userId: 'u1',
          text: 'Mine',
          imageFileKey: null,
          createdAt: new Date('2026-12-18T10:00:00Z'),
          expiresAt: new Date('2026-12-19T10:00:00Z'),
          user: { id: 'u1', name: 'Me', avatarUrl: null, avatarFileKey: null },
        },
        {
          userId: 'u2',
          text: 'Hi',
          imageFileKey: null,
          createdAt: new Date('2026-12-18T11:00:00Z'),
          expiresAt: new Date('2026-12-19T11:00:00Z'),
          user: { id: 'u2', name: 'Pal', avatarUrl: null, avatarFileKey: null },
        },
      ]);

    const feed = await service.list('u1');
    expect(prisma.userStatus.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: { in: expect.arrayContaining(['u1', 'u2']) },
        }),
      }),
    );
    expect(feed.mine?.text).toBe('Mine');
    expect(feed.others).toHaveLength(1);
    expect(feed.others[0].name).toBe('Pal');
  });

  it('rejects video uploads', async () => {
    prisma.userStatus.findUnique.mockResolvedValue(null);
    await expect(
      service.upsert(
        'u1',
        'clip',
        { mimetype: 'video/mp4' } as Express.Multer.File,
        false,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('deletes stored image when the owner clears status', async () => {
    prisma.userStatus.findUnique.mockResolvedValue({
      userId: 'u1',
      imageFileKey: 'img-1',
    });
    prisma.userStatus.delete.mockResolvedValue({});
    await service.clear('u1');
    expect(storage.deleteFile).toHaveBeenCalledWith('img-1');
  });
});
