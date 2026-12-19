import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { TryoutApplicationStatus } from '@prisma/client';
import { MailerService } from '../mailer/mailer.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTryoutDto } from './dto/create-tryout.dto';

@Injectable()
export class TryoutsService {
  private readonly logger = new Logger(TryoutsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: MailerService,
  ) {}

  async submit(dto: CreateTryoutDto) {
    const row = await this.prisma.tryoutApplication.create({
      data: {
        ign: dto.ign,
        realName: dto.realName,
        email: dto.email,
        contact: dto.contact,
        uid: dto.uid,
        role: dto.role,
        clipsUrl: dto.clipsUrl,
      },
    });

    let emailed = false;
    try {
      await this.mailer.sendTryoutReceived(dto.email, dto.realName);
      emailed = true;
    } catch (err) {
      this.logger.warn(
        `Tryout confirmation email failed for ${dto.email}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }

    return { id: row.id, emailed };
  }

  async listForOwner(userId: string) {
    await this.assertOwner(userId);
    const rows = await this.prisma.tryoutApplication.findMany({
      orderBy: { createdAt: 'desc' },
    });
    return { applications: rows };
  }

  async markReviewed(userId: string, id: string) {
    await this.assertOwner(userId);
    const existing = await this.prisma.tryoutApplication.findUnique({
      where: { id },
    });
    if (!existing) throw new NotFoundException('Tryout request not found');
    return this.prisma.tryoutApplication.update({
      where: { id },
      data: {
        status: TryoutApplicationStatus.REVIEWED,
        reviewedAt: existing.reviewedAt ?? new Date(),
      },
    });
  }

  private async assertOwner(userId: string) {
    const membership = await this.prisma.membership.findFirst({
      where: { userId, isOwner: true },
      select: { id: true },
    });
    if (!membership) {
      throw new ForbiddenException('Only the org owner can view tryout requests');
    }
  }
}
