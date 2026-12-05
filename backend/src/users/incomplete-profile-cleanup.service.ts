import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MediaStorageService } from '../media/media-storage.service';

/**
 * Deletes brand-new accounts that never finished IGN+UID before their
 * profileCompletionExpiresAt deadline. Legacy rows (null deadline) and
 * completed profiles are never touched.
 */
@Injectable()
export class IncompleteProfileCleanupService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(IncompleteProfileCleanupService.name);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MediaStorageService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => {
      void this.tick();
    }, 30_000);
    // First pass shortly after boot so a restart does not wait a full tick.
    void this.tick();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async tick() {
    try {
      const now = new Date();
      const expired = await this.prisma.user.findMany({
        where: {
          profileCompletionExpiresAt: { lte: now },
          OR: [{ inGameName: null }, { inGameUid: null }],
        },
        select: { id: true, email: true, avatarFileKey: true },
        take: 50,
      });
      if (expired.length === 0) return;

      let deleted = 0;
      for (const row of expired) {
        // Conditional delete races with a completing profile write: if they
        // finished IGN+UID (or cleared the deadline) since the findMany, count
        // stays 0 and we leave the avatar alone.
        const result = await this.prisma.user.deleteMany({
          where: {
            id: row.id,
            profileCompletionExpiresAt: { lte: now },
            OR: [{ inGameName: null }, { inGameUid: null }],
          },
        });
        if (result.count === 0) continue;
        deleted += 1;
        if (row.avatarFileKey) {
          await this.storage.deleteFile(row.avatarFileKey).catch(() => undefined);
        }
        this.logger.log(
          `Deleted incomplete signup ${row.email} (${row.id}) past profile deadline`,
        );
      }
      if (deleted > 0) {
        this.logger.log(`Purged ${deleted} incomplete signup(s)`);
      }
    } catch (err) {
      this.logger.warn(
        `Incomplete profile cleanup failed: ${(err as Error).message}`,
      );
    }
  }
}
