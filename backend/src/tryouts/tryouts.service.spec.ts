import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TryoutApplicationStatus } from '@prisma/client';
import { TryoutsService } from './tryouts.service';

describe('TryoutsService', () => {
  const prisma = {
    tryoutApplication: {
      create: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    membership: { findFirst: jest.fn() },
  };
  const mailer = { sendTryoutReceived: jest.fn() };
  let service: TryoutsService;

  const dto = {
    ign: 'SES-ACE',
    realName: 'Asha Rao',
    email: 'asha@example.com',
    contact: '9876543210',
    uid: '1234567890',
    role: 'SNIPER' as const,
    clipsUrl: 'https://youtube.com/watch?v=abc',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    service = new TryoutsService(prisma as never, mailer as never);
  });

  it('saves the application and emails the applicant', async () => {
    prisma.tryoutApplication.create.mockResolvedValue({ id: 't1' });
    mailer.sendTryoutReceived.mockResolvedValue(undefined);
    await expect(service.submit(dto)).resolves.toEqual({
      id: 't1',
      emailed: true,
    });
    expect(mailer.sendTryoutReceived).toHaveBeenCalledWith(
      dto.email,
      dto.realName,
    );
  });

  it('keeps the application when the confirmation email fails', async () => {
    prisma.tryoutApplication.create.mockResolvedValue({ id: 't1' });
    mailer.sendTryoutReceived.mockRejectedValue(new Error('resend down'));
    await expect(service.submit(dto)).resolves.toEqual({
      id: 't1',
      emailed: false,
    });
  });

  it('hides the inbox from non-owners', async () => {
    prisma.membership.findFirst.mockResolvedValue(null);
    await expect(service.listForOwner('u1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('lists applications for the owner', async () => {
    prisma.membership.findFirst.mockResolvedValue({ id: 'm1' });
    prisma.tryoutApplication.findMany.mockResolvedValue([{ id: 't1' }]);
    await expect(service.listForOwner('owner')).resolves.toEqual({
      applications: [{ id: 't1' }],
    });
  });

  it('marks a request reviewed for the owner', async () => {
    prisma.membership.findFirst.mockResolvedValue({ id: 'm1' });
    prisma.tryoutApplication.findUnique.mockResolvedValue({
      id: 't1',
      reviewedAt: null,
    });
    prisma.tryoutApplication.update.mockResolvedValue({
      id: 't1',
      status: TryoutApplicationStatus.REVIEWED,
    });
    await expect(service.markReviewed('owner', 't1')).resolves.toMatchObject({
      status: TryoutApplicationStatus.REVIEWED,
    });
  });

  it('404s when reviewing a missing request', async () => {
    prisma.membership.findFirst.mockResolvedValue({ id: 'm1' });
    prisma.tryoutApplication.findUnique.mockResolvedValue(null);
    await expect(service.markReviewed('owner', 'missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
