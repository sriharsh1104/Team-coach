import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MembershipRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { MembershipService } from '../membership/membership.service';
import { UpsertTournamentRecordDto } from './dto/upsert-tournament-record.dto';
import { SACRED_TOURNAMENT_RECORD_SEED } from './tournament-records.seed';

export type TournamentRecordsPage = {
  items: Array<{
    id: string;
    name: string;
    status: string;
    kind: string;
    progress: string | null;
    qualifierDate: string | null;
    sortOrder: number;
    createdAt: Date;
    updatedAt: Date;
  }>;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

@Injectable()
export class WebsiteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly memberships: MembershipService,
    private readonly configService: ConfigService,
  ) {}

  /** If coaches wipe the table (or migration seed never ran), restore sheet. */
  private async ensureSeeded() {
    const count = await this.prisma.websiteTournamentRecord.count();
    if (count > 0) return;
    await this.prisma.websiteTournamentRecord.createMany({
      data: SACRED_TOURNAMENT_RECORD_SEED,
      skipDuplicates: true,
    });
  }

  /**
   * Public Sacred Esports guild + esports roster for the marketing site.
   * No auth and no PRIMARY_ORG_ID — resolves the Sacred org by display name
   * (case-insensitive) or Free Fire guild id `3015174327`.
   */
  async listPublicRoster(): Promise<{
    orgName: string;
    freeFireGuildId: string | null;
    roster: Array<{
      userId: string;
      name: string;
      inGameName: string | null;
      avatarUrl: string | null;
      role: string;
      isOwner: boolean;
      inGameRoles: string[];
      game: string | null;
    }>;
    /** Guild community seats (includes people not on the esports roster). */
    members: Array<{
      userId: string;
      name: string;
      inGameName: string | null;
      avatarUrl: string | null;
      guildRole: string;
      onRoster: boolean;
      rosterRole: string | null;
      isOwner: boolean;
      inGameRoles: string[];
      game: string | null;
    }>;
    achievements: Array<{
      id: string;
      name: string;
      standing: string;
      playedAt: string;
      grandFinalLink: string | null;
    }>;
    /** @deprecated Prefer `roster` — kept so older web clients keep working. */
    players: Array<{
      userId: string;
      name: string;
      inGameName: string | null;
      avatarUrl: string | null;
      role: string;
      isOwner: boolean;
      inGameRoles: string[];
      game: string | null;
    }>;
  }> {
    const empty = {
      orgName: 'Sacred Esports',
      freeFireGuildId: '3015174327' as string | null,
      roster: [] as Array<{
        userId: string;
        name: string;
        inGameName: string | null;
        avatarUrl: string | null;
        role: string;
        isOwner: boolean;
        inGameRoles: string[];
        game: string | null;
      }>,
      members: [] as Array<{
        userId: string;
        name: string;
        inGameName: string | null;
        avatarUrl: string | null;
        guildRole: string;
        onRoster: boolean;
        rosterRole: string | null;
        isOwner: boolean;
        inGameRoles: string[];
        game: string | null;
      }>,
      achievements: [] as Array<{
        id: string;
        name: string;
        standing: string;
        playedAt: string;
        grandFinalLink: string | null;
      }>,
      players: [] as Array<{
        userId: string;
        name: string;
        inGameName: string | null;
        avatarUrl: string | null;
        role: string;
        isOwner: boolean;
        inGameRoles: string[];
        game: string | null;
      }>,
    };

    const org =
      (await this.prisma.org.findFirst({
        where: { name: { equals: 'Sacred Esports', mode: 'insensitive' } },
        select: {
          id: true,
          name: true,
          freeFireGuildId: true,
        },
      })) ??
      (await this.prisma.org.findFirst({
        where: { freeFireGuildId: '3015174327' },
        select: {
          id: true,
          name: true,
          freeFireGuildId: true,
        },
      }));

    if (!org) return empty;

    const [rosterRows, guildRows, achievementRows] = await Promise.all([
      this.prisma.membership.findMany({
        where: { orgId: org.id },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              inGameName: true,
              avatarUrl: true,
              roles: true,
            },
          },
        },
        orderBy: [{ isOwner: 'desc' }, { createdAt: 'asc' }],
      }),
      this.prisma.guildMembership.findMany({
        where: { orgId: org.id },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              inGameName: true,
              avatarUrl: true,
              roles: true,
            },
          },
        },
        orderBy: [{ createdAt: 'asc' }],
      }),
      this.prisma.orgAchievement.findMany({
        where: { orgId: org.id },
        orderBy: [{ playedAt: 'desc' }, { createdAt: 'desc' }],
        take: 24,
      }),
    ]);

    const rosterByUser = new Map(rosterRows.map((m) => [m.userId, m]));
    const roster = rosterRows.map((m) => ({
      userId: m.user.id,
      name: m.user.name,
      inGameName: m.user.inGameName,
      avatarUrl: m.user.avatarUrl,
      role: m.role,
      isOwner: m.isOwner,
      inGameRoles: m.user.roles ?? [],
      game: m.game,
    }));
    const members = guildRows.map((m) => {
      const seat = rosterByUser.get(m.userId);
      return {
        userId: m.user.id,
        name: m.user.name,
        inGameName: m.user.inGameName,
        avatarUrl: m.user.avatarUrl,
        guildRole: m.role,
        onRoster: !!seat,
        rosterRole: seat?.role ?? null,
        isOwner: seat?.isOwner ?? false,
        inGameRoles: m.user.roles ?? [],
        game: m.game,
      };
    });
    const achievements = achievementRows.map((a) => ({
      id: a.id,
      name: a.name,
      standing: a.standing,
      playedAt: a.playedAt.toISOString().slice(0, 10),
      grandFinalLink: a.grandFinalLink,
    }));

    return {
      orgName: org.name,
      freeFireGuildId: org.freeFireGuildId ?? '3015174327',
      roster,
      members,
      achievements,
      players: roster,
    };
  }

  async listTournamentRecords(
    page = 1,
    pageSize = 10,
  ): Promise<TournamentRecordsPage> {
    await this.ensureSeeded();
    const safePage = Math.max(1, page);
    const safeSize = Math.min(50, Math.max(1, pageSize));
    const [total, items] = await this.prisma.$transaction([
      this.prisma.websiteTournamentRecord.count(),
      this.prisma.websiteTournamentRecord.findMany({
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        skip: (safePage - 1) * safeSize,
        take: safeSize,
      }),
    ]);
    return {
      items,
      total,
      page: safePage,
      pageSize: safeSize,
      totalPages: Math.max(1, Math.ceil(total / safeSize)),
    };
  }

  // WebsiteTournamentRecord has no orgId — it's a single global table backing
  // the public sacredesports.com Records tab, not per-org data. Without this
  // check, "coach/owner of *any* org" would let anyone sign up, create a
  // throwaway org (free and instant via POST /orgs), and edit/delete the
  // public site's content. PRIMARY_ORG_ID pins writes to the one real org.
  private async assertCoachOrOwner(userId: string) {
    const membership = await this.memberships.getMembership(userId);
    const primaryOrgId = this.configService.get<string>('PRIMARY_ORG_ID');
    const allowed =
      !!primaryOrgId &&
      membership.orgId === primaryOrgId &&
      (membership.isOwner || membership.role === MembershipRole.COACH);
    if (!allowed) {
      throw new ForbiddenException(
        'Only coaches can update tournament records',
      );
    }
    return membership;
  }

  async createTournamentRecord(userId: string, dto: UpsertTournamentRecordDto) {
    await this.assertCoachOrOwner(userId);
    const max = await this.prisma.websiteTournamentRecord.aggregate({
      _max: { sortOrder: true },
    });
    return this.prisma.websiteTournamentRecord.create({
      data: {
        name: dto.name.trim(),
        status: dto.status.trim(),
        kind: dto.kind,
        progress: dto.progress?.trim() || null,
        qualifierDate: dto.qualifierDate?.trim() || null,
        sortOrder: dto.sortOrder ?? (max._max.sortOrder ?? 0) + 1,
      },
    });
  }

  async updateTournamentRecord(
    userId: string,
    id: string,
    dto: UpsertTournamentRecordDto,
  ) {
    await this.assertCoachOrOwner(userId);
    const existing = await this.prisma.websiteTournamentRecord.findUnique({
      where: { id },
    });
    if (!existing) throw new NotFoundException('Record not found');
    return this.prisma.websiteTournamentRecord.update({
      where: { id },
      data: {
        name: dto.name.trim(),
        status: dto.status.trim(),
        kind: dto.kind,
        progress: dto.progress?.trim() || null,
        qualifierDate: dto.qualifierDate?.trim() || null,
        ...(dto.sortOrder != null ? { sortOrder: dto.sortOrder } : {}),
      },
    });
  }

  async removeTournamentRecord(userId: string, id: string) {
    await this.assertCoachOrOwner(userId);
    const existing = await this.prisma.websiteTournamentRecord.findUnique({
      where: { id },
    });
    if (!existing) throw new NotFoundException('Record not found');
    await this.prisma.websiteTournamentRecord.delete({ where: { id } });
    return { ok: true };
  }
}
