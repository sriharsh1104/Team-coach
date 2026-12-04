import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PushNotificationService } from '../common/push-notification.service';
import {
  CompleteRoutineDto,
  CreateRoutineDto,
  UpdateHealthGoalsDto,
  UpdateRoutineDto,
  UpsertHealthDayDto,
} from './dto';
import { mergeDeviceSteps } from './merge-device-steps';

const DEFAULT_STEP_GOAL = 10000;
const DEFAULT_HEART_GOAL = 40;

// Rough kcal-per-step-per-kg used by most consumer fitness apps: ~350 kcal
// for a 70kg person walking 10,000 steps.
const CALORIES_PER_STEP_PER_KG = 0.0005;

/**
 * Heart points when the client only syncs steps (phone sensor has no HP).
 * Approximate Google Fit moderate-intensity walking: ~1 point per 100 steps.
 */
export function heartPointsFromSteps(steps: number): number {
  return Math.max(0, Math.floor(steps / 100));
}

// Consecutive goal-met days worth a permanent badge.
const STREAK_BADGE_MILESTONES = [7, 30, 90, 180, 365];

const STEP_THRESHOLD_COPY: Record<number, { title: string; body: string }> = {
  50: { title: 'Halfway there', body: 'Good work, keep going!' },
  75: { title: 'Almost there', body: 'Just a few more steps — you got this!' },
  100: { title: 'Goal achieved', body: 'Good work today — milestone achieved!' },
};

/** Local calendar day ("YYYY-MM-DD") shifted by `delta` days. */
function shiftDay(day: string, delta: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + delta);
  const yy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function caloriesBurned(
  steps: number,
  weightKg: number | null | undefined,
): number | null {
  if (!weightKg) return null;
  return Math.round(steps * weightKg * CALORIES_PER_STEP_PER_KG);
}

/** Weekday of a local calendar day ("YYYY-MM-DD"): 0=Sun .. 6=Sat. */
function weekdayOf(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Server-local day fallback for a routine's startDate when the client omits it. */
function todayDay(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

@Injectable()
export class TrackerService {
  private readonly logger = new Logger(TrackerService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pushNotifications: PushNotificationService,
  ) {}

  async getGoals(userId: string) {
    const row = await this.prisma.healthGoal.findUnique({ where: { userId } });
    // Bump the previous product default (30) to 40 once for existing rows.
    let heartGoal = row?.heartGoal ?? DEFAULT_HEART_GOAL;
    if (row && row.heartGoal === 30) {
      await this.prisma.healthGoal.update({
        where: { userId },
        data: { heartGoal: DEFAULT_HEART_GOAL },
      });
      heartGoal = DEFAULT_HEART_GOAL;
    }
    return {
      stepGoal: row?.stepGoal ?? DEFAULT_STEP_GOAL,
      heartGoal,
      weightKg: row?.weightKg ?? null,
      currentStreak: row?.currentStreak ?? 0,
      longestStreak: row?.longestStreak ?? 0,
    };
  }

  async updateGoals(userId: string, dto: UpdateHealthGoalsDto) {
    const current = await this.getGoals(userId);
    const stepGoal = dto.stepGoal ?? current.stepGoal;
    const heartGoal = dto.heartGoal ?? current.heartGoal;
    const weightKg = dto.weightKg ?? current.weightKg ?? undefined;
    const row = await this.prisma.healthGoal.upsert({
      where: { userId },
      create: { userId, stepGoal, heartGoal, weightKg },
      update: { stepGoal, heartGoal, weightKg },
    });
    return {
      stepGoal: row.stepGoal,
      heartGoal: row.heartGoal,
      weightKg: row.weightKg,
      currentStreak: row.currentStreak,
      longestStreak: row.longestStreak,
    };
  }

  async listBadges(userId: string) {
    const badges = await this.prisma.stepBadge.findMany({
      where: { userId },
      orderBy: { milestone: 'asc' },
    });
    return badges.map((b) => ({
      milestone: b.milestone,
      earnedAt: b.earnedAt.toISOString(),
    }));
  }

  async getToday(userId: string, day: string) {
    const [goals, sample] = await Promise.all([
      this.getGoals(userId),
      this.prisma.dailyHealthSample.findUnique({
        where: { userId_day: { userId, day } },
      }),
    ]);
    const steps = sample?.steps ?? 0;
    const heartPoints = sample?.heartPoints ?? 0;
    return {
      day,
      steps,
      heartPoints,
      source: sample?.source ?? null,
      syncedAt: sample?.syncedAt?.toISOString() ?? null,
      stepGoal: goals.stepGoal,
      heartGoal: goals.heartGoal,
      weightKg: goals.weightKg,
      calories: caloriesBurned(steps, goals.weightKg),
      currentStreak: goals.currentStreak,
      longestStreak: goals.longestStreak,
      stepsRemaining: Math.max(0, goals.stepGoal - steps),
      heartRemaining: Math.max(0, goals.heartGoal - heartPoints),
    };
  }

  /**
   * Past daily samples stay in the DB forever (per-user cascade only).
   * Sync only upserts the requested day — never deletes other days.
   */
  async listHealthHistory(userId: string, days = 30) {
    const goals = await this.getGoals(userId);
    const end = todayDay();
    const start = shiftDay(end, -(Math.max(1, Math.min(90, days)) - 1));
    const samples = await this.prisma.dailyHealthSample.findMany({
      where: { userId, day: { gte: start, lte: end } },
      orderBy: { day: 'desc' },
    });
    return samples.map((s) => ({
      day: s.day,
      steps: s.steps,
      heartPoints: s.heartPoints,
      source: s.source,
      syncedAt: s.syncedAt.toISOString(),
      calories: caloriesBurned(s.steps, goals.weightKg),
      stepGoal: goals.stepGoal,
      heartGoal: goals.heartGoal,
    }));
  }

  async upsertDay(userId: string, dto: UpsertHealthDayDto) {
    const deviceId = dto.source?.trim() || null;

    let mergedSteps = dto.steps;
    let sourceLabel = deviceId;

    if (deviceId) {
      // Per-phone absolute "steps today", then merge across phones on this account.
      await this.prisma.deviceHealthSample.upsert({
        where: {
          userId_day_deviceId: { userId, day: dto.day, deviceId },
        },
        create: {
          userId,
          day: dto.day,
          deviceId,
          steps: dto.steps,
        },
        update: {
          steps: dto.steps,
          syncedAt: new Date(),
        },
      });

      const deviceRows = await this.prisma.deviceHealthSample.findMany({
        where: { userId, day: dto.day },
        select: { steps: true, deviceId: true },
      });
      mergedSteps = mergeDeviceSteps(deviceRows.map((r) => r.steps));
      sourceLabel =
        deviceRows.length > 1
          ? `multi:${deviceRows.length}`
          : deviceId;
    }

    // Phone syncs often omit heartPoints; never zero them out — derive from steps.
    const heartPoints =
      dto.heartPoints != null
        ? dto.heartPoints
        : heartPointsFromSteps(mergedSteps);

    // Upsert only this calendar day — other days' rows are left untouched.
    const sample = await this.prisma.dailyHealthSample.upsert({
      where: { userId_day: { userId, day: dto.day } },
      create: {
        userId,
        day: dto.day,
        steps: mergedSteps,
        heartPoints,
        source: sourceLabel,
      },
      update: {
        steps: mergedSteps,
        heartPoints,
        source: sourceLabel,
        syncedAt: new Date(),
      },
    });

    const goals = await this.getGoals(userId);
    if (sample.steps >= goals.stepGoal && !sample.streakCounted) {
      await this.extendStreak(
        userId,
        dto.day,
        goals.currentStreak,
        goals.longestStreak,
      );
    }
    await this.maybeNotifyThreshold(userId, sample, goals.stepGoal);

    return this.getToday(userId, sample.day);
  }

  /** Runs once per day, the first time that day's goal is met. */
  private async extendStreak(
    userId: string,
    day: string,
    currentStreak: number,
    longestStreak: number,
  ) {
    const prevDay = await this.prisma.dailyHealthSample.findUnique({
      where: { userId_day: { userId, day: shiftDay(day, -1) } },
      select: { streakCounted: true },
    });
    const newStreak = prevDay?.streakCounted ? currentStreak + 1 : 1;
    const newLongest = Math.max(longestStreak, newStreak);

    await this.prisma.$transaction([
      this.prisma.dailyHealthSample.update({
        where: { userId_day: { userId, day } },
        data: { streakCounted: true },
      }),
      this.prisma.healthGoal.upsert({
        where: { userId },
        create: {
          userId,
          currentStreak: newStreak,
          longestStreak: newStreak,
          lastStreakDay: day,
        },
        update: {
          currentStreak: newStreak,
          longestStreak: newLongest,
          lastStreakDay: day,
        },
      }),
    ]);

    const earned = STREAK_BADGE_MILESTONES.filter((m) => newStreak >= m);
    if (earned.length) {
      await this.prisma.stepBadge.createMany({
        data: earned.map((milestone) => ({ userId, milestone })),
        skipDuplicates: true,
      });
    }
  }

  private async maybeNotifyThreshold(
    userId: string,
    sample: { day: string; steps: number; notifiedPct: number },
    stepGoal: number,
  ) {
    if (stepGoal <= 0) return;
    const pct = Math.floor((sample.steps / stepGoal) * 100);
    const crossed = Object.keys(STEP_THRESHOLD_COPY)
      .map(Number)
      .filter((t) => pct >= t && t > sample.notifiedPct)
      .sort((a, b) => a - b);
    if (!crossed.length) return;

    const highest = crossed[crossed.length - 1];
    await this.prisma.dailyHealthSample.update({
      where: { userId_day: { userId, day: sample.day } },
      data: { notifiedPct: highest },
    });

    try {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { expoPushToken: true },
      });
      const tokens = this.pushNotifications.tokensFor(user?.expoPushToken);
      if (!tokens.length) return;
      const copy = STEP_THRESHOLD_COPY[highest];
      await this.pushNotifications.send(
        tokens.map((to) => ({
          to,
          title: copy.title,
          body: copy.body,
          data: { type: 'step-goal', pct: highest },
          collapseId: `step-goal:${userId}:${sample.day}`,
          channelId: 'health',
        })),
      );
    } catch (err) {
      this.logger.error(
        `Step-goal push failed for user ${userId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /**
   * Per-day done/skipped/pending counts for the day planner history panel.
   * Completions are kept per (item, day) and are never wiped by listing.
   */
  async listRoutineHistory(userId: string, days = 14) {
    const span = Math.max(1, Math.min(60, days));
    const end = todayDay();
    const start = shiftDay(end, -(span - 1));
    const [items, completions] = await Promise.all([
      this.prisma.routineItem.findMany({
        where: { userId, active: true },
        select: { id: true, daysOfWeek: true, startDate: true },
      }),
      this.prisma.routineCompletion.findMany({
        where: { userId, day: { gte: start, lte: end } },
        select: { routineItemId: true, day: true, status: true },
      }),
    ]);

    const completionByDay = new Map<
      string,
      Map<string, 'DONE' | 'SKIPPED'>
    >();
    for (const row of completions) {
      let map = completionByDay.get(row.day);
      if (!map) {
        map = new Map();
        completionByDay.set(row.day, map);
      }
      map.set(row.routineItemId, row.status);
    }

    const out: {
      day: string;
      due: number;
      done: number;
      skipped: number;
      pending: number;
    }[] = [];

    for (let i = 0; i < span; i++) {
      const day = shiftDay(end, -i);
      const weekday = weekdayOf(day);
      const dueItems = items.filter(
        (item) => item.daysOfWeek.includes(weekday) && item.startDate <= day,
      );
      const statusMap = completionByDay.get(day);
      let done = 0;
      let skipped = 0;
      for (const item of dueItems) {
        const status = statusMap?.get(item.id);
        if (status === 'DONE') done += 1;
        else if (status === 'SKIPPED') skipped += 1;
      }
      const due = dueItems.length;
      out.push({
        day,
        due,
        done,
        skipped,
        pending: Math.max(0, due - done - skipped),
      });
    }
    return out;
  }

  async listRoutines(userId: string, day: string) {
    const items = await this.prisma.routineItem.findMany({
      where: { userId, active: true },
      orderBy: [{ timeLocal: 'asc' }, { createdAt: 'asc' }],
      include: {
        completions: {
          where: { day },
          take: 1,
        },
      },
    });
    const weekday = weekdayOf(day);
    return items.map((item) => {
      const completion = item.completions[0];
      const statusToday = completion?.status ?? null;
      return {
        id: item.id,
        title: item.title,
        timeLocal: item.timeLocal,
        alarmEnabled: item.alarmEnabled,
        sortOrder: item.sortOrder,
        daysOfWeek: item.daysOfWeek,
        startDate: item.startDate,
        dueToday: item.daysOfWeek.includes(weekday) && item.startDate <= day,
        statusToday,
        doneToday: statusToday === 'DONE',
        skippedToday: statusToday === 'SKIPPED',
        completedAt: completion?.completedAt.toISOString() ?? null,
      };
    });
  }

  async createRoutine(userId: string, dto: CreateRoutineDto) {
    const count = await this.prisma.routineItem.count({
      where: { userId, active: true },
    });
    if (count >= 40) {
      throw new ForbiddenException('You can have at most 40 active routines');
    }
    const today = todayDay();
    const item = await this.prisma.routineItem.create({
      data: {
        userId,
        title: dto.title.trim(),
        timeLocal: dto.timeLocal,
        alarmEnabled: dto.alarmEnabled ?? true,
        sortOrder: count,
        daysOfWeek: dto.daysOfWeek?.length ? dto.daysOfWeek : [0, 1, 2, 3, 4, 5, 6],
        startDate: dto.startDate ?? today,
      },
    });
    return {
      id: item.id,
      title: item.title,
      timeLocal: item.timeLocal,
      alarmEnabled: item.alarmEnabled,
      sortOrder: item.sortOrder,
      daysOfWeek: item.daysOfWeek,
      startDate: item.startDate,
      dueToday: item.daysOfWeek.includes(weekdayOf(today)) && item.startDate <= today,
      statusToday: null,
      doneToday: false,
      skippedToday: false,
      completedAt: null,
    };
  }

  async updateRoutine(userId: string, id: string, dto: UpdateRoutineDto) {
    await this.requireOwnedRoutine(userId, id);
    const item = await this.prisma.routineItem.update({
      where: { id },
      data: {
        ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
        ...(dto.timeLocal !== undefined ? { timeLocal: dto.timeLocal } : {}),
        ...(dto.alarmEnabled !== undefined
          ? { alarmEnabled: dto.alarmEnabled }
          : {}),
        ...(dto.active !== undefined ? { active: dto.active } : {}),
        ...(dto.daysOfWeek !== undefined
          ? { daysOfWeek: dto.daysOfWeek }
          : {}),
        ...(dto.startDate !== undefined ? { startDate: dto.startDate } : {}),
      },
    });
    const today = todayDay();
    return {
      id: item.id,
      title: item.title,
      timeLocal: item.timeLocal,
      alarmEnabled: item.alarmEnabled,
      sortOrder: item.sortOrder,
      active: item.active,
      daysOfWeek: item.daysOfWeek,
      startDate: item.startDate,
      dueToday: item.daysOfWeek.includes(weekdayOf(today)) && item.startDate <= today,
    };
  }

  async deleteRoutine(userId: string, id: string) {
    await this.requireOwnedRoutine(userId, id);
    await this.prisma.routineItem.delete({ where: { id } });
    return { ok: true };
  }

  async completeRoutine(userId: string, id: string, dto: CompleteRoutineDto) {
    await this.requireOwnedRoutine(userId, id);
    const status = dto.status ?? 'DONE';
    const row = await this.prisma.routineCompletion.upsert({
      where: {
        routineItemId_day: { routineItemId: id, day: dto.day },
      },
      create: { routineItemId: id, userId, day: dto.day, status },
      update: { status, completedAt: new Date() },
    });
    return {
      routineItemId: id,
      day: row.day,
      status: row.status,
      completedAt: row.completedAt.toISOString(),
      statusToday: row.status,
      doneToday: row.status === 'DONE',
      skippedToday: row.status === 'SKIPPED',
    };
  }

  async uncompleteRoutine(userId: string, id: string, day: string) {
    await this.requireOwnedRoutine(userId, id);
    await this.prisma.routineCompletion.deleteMany({
      where: { routineItemId: id, userId, day },
    });
    return {
      routineItemId: id,
      day,
      statusToday: null,
      doneToday: false,
      skippedToday: false,
    };
  }

  private async requireOwnedRoutine(userId: string, id: string) {
    const item = await this.prisma.routineItem.findUnique({ where: { id } });
    if (!item || item.userId !== userId) {
      throw new NotFoundException('Routine not found');
    }
    return item;
  }
}
