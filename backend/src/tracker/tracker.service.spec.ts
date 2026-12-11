import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { TrackerService } from './tracker.service';

describe('TrackerService', () => {
  const prisma = {
    healthGoal: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
    },
    dailyHealthSample: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
      deleteMany: jest.fn(),
    },
    deviceHealthSample: {
      upsert: jest.fn(),
      findMany: jest.fn(),
    },
    stepBadge: { createMany: jest.fn() },
    user: { findUnique: jest.fn() },
    $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
    routineItem: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    routineCompletion: {
      findMany: jest.fn(),
      upsert: jest.fn(),
      deleteMany: jest.fn(),
    },
  };
  let service: TrackerService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new TrackerService(prisma as any);
  });

  describe('getGoals / getToday', () => {
    it('returns defaults when the user has no HealthGoal row yet', async () => {
      prisma.healthGoal.findUnique.mockResolvedValue(null);
      await expect(service.getGoals('u1')).resolves.toEqual({
        stepGoal: 10000,
        heartGoal: 40,
        weightKg: null,
        heightCm: null,
        body: null,
        currentStreak: 0,
        longestStreak: 0,
      });
    });

    it('returns body metrics in goals and today once height and weight are saved', async () => {
      prisma.healthGoal.findUnique.mockResolvedValue({
        stepGoal: 8000,
        heartGoal: 40,
        weightKg: 80,
        heightCm: 170,
        currentStreak: 0,
        longestStreak: 0,
      });
      prisma.dailyHealthSample.findUnique.mockResolvedValue(null);

      const goals = await service.getGoals('u1');
      expect(goals.heightCm).toBe(170);
      expect(goals.body).toMatchObject({
        bmi: 27.7,
        category: 'obesity',
        excessKg: 13.8,
      });

      const today = await service.getToday('u1', '2026-11-26');
      expect(today.heightCm).toBe(170);
      expect(today.body?.proteinSuggestG).toBe(89);
    });

    it('stores height with the other goals and returns the calculated body', async () => {
      prisma.healthGoal.findUnique.mockResolvedValue({
        stepGoal: 10000,
        heartGoal: 40,
        weightKg: 62,
        heightCm: null,
        currentStreak: 0,
        longestStreak: 0,
      });
      prisma.healthGoal.upsert.mockResolvedValue({
        stepGoal: 6000,
        heartGoal: 40,
        weightKg: 62,
        heightCm: 170,
        currentStreak: 0,
        longestStreak: 0,
      });

      const out = await service.updateGoals('u1', {
        stepGoal: 6000,
        heightCm: 170,
      });

      expect(prisma.healthGoal.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: expect.objectContaining({
            stepGoal: 6000,
            weightKg: 62,
            heightCm: 170,
          }),
        }),
      );
      expect(out.heightCm).toBe(170);
      expect(out.body).toMatchObject({ bmi: 21.5, category: 'healthy' });
    });

    it('computes calories burned from steps and the user-set weight', async () => {
      prisma.healthGoal.findUnique.mockResolvedValue({
        stepGoal: 10000,
        heartGoal: 40,
        weightKg: 70,
      });
      prisma.dailyHealthSample.findUnique.mockResolvedValue({
        steps: 10000,
        heartPoints: 0,
        source: 'phone',
        syncedAt: new Date(),
      });

      const today = await service.getToday('u1', '2026-11-26');
      expect(today.calories).toBe(Math.round(10000 * 70 * 0.0005));
    });

    it('omits calories when no weight has been set', async () => {
      prisma.healthGoal.findUnique.mockResolvedValue({
        stepGoal: 10000,
        heartGoal: 40,
      });
      prisma.dailyHealthSample.findUnique.mockResolvedValue({
        steps: 5000,
        heartPoints: 0,
        source: 'phone',
        syncedAt: new Date(),
      });

      const today = await service.getToday('u1', '2026-11-26');
      expect(today.calories).toBeNull();
    });

    it('computes remaining steps and heart points from the synced sample', async () => {
      prisma.healthGoal.findUnique.mockResolvedValue({
        stepGoal: 10000,
        heartGoal: 40,
      });
      prisma.dailyHealthSample.findUnique.mockResolvedValue({
        steps: 7500,
        heartPoints: 12,
        source: 'health_connect',
        syncedAt: new Date('2026-11-26T10:00:00Z'),
      });

      const today = await service.getToday('u1', '2026-11-26');
      expect(today).toMatchObject({
        day: '2026-11-26',
        steps: 7500,
        heartPoints: 12,
        stepsRemaining: 2500,
        heartRemaining: 28,
        stepGoal: 10000,
        heartGoal: 40,
      });
    });
  });

  describe('upsertDay', () => {
    it('upserts the sample then returns the today view', async () => {
      prisma.deviceHealthSample.upsert.mockResolvedValue({});
      prisma.deviceHealthSample.findMany.mockResolvedValue([
        { steps: 100, deviceId: 'phone-a' },
      ]);
      prisma.dailyHealthSample.upsert.mockResolvedValue({
        day: '2026-11-26',
        steps: 100,
        heartPoints: 2,
      });
      prisma.healthGoal.findUnique.mockResolvedValue(null);
      prisma.dailyHealthSample.findUnique.mockResolvedValue({
        steps: 100,
        heartPoints: 2,
        source: 'phone-a',
        syncedAt: new Date(),
      });

      const result = await service.upsertDay('u1', {
        day: '2026-11-26',
        steps: 100,
        heartPoints: 2,
        source: 'phone-a',
      });
      expect(prisma.deviceHealthSample.upsert).toHaveBeenCalled();
      expect(prisma.dailyHealthSample.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ steps: 100 }),
          update: expect.objectContaining({ steps: 100 }),
        }),
      );
      expect(result.steps).toBe(100);
      expect(result.stepsRemaining).toBe(9900);
    });

    it('merges two phones: 500 + 4000 → 4500', async () => {
      prisma.deviceHealthSample.upsert.mockResolvedValue({});
      prisma.deviceHealthSample.findMany.mockResolvedValue([
        { steps: 500, deviceId: 'phone-a' },
        { steps: 4000, deviceId: 'phone-b' },
      ]);
      prisma.dailyHealthSample.upsert.mockResolvedValue({
        day: '2026-11-26',
        steps: 4500,
        heartPoints: 0,
        streakCounted: false,
        notifiedPct: 0,
      });
      prisma.healthGoal.findUnique.mockResolvedValue(null);
      prisma.dailyHealthSample.findUnique.mockResolvedValue({
        steps: 4500,
        heartPoints: 0,
        source: 'multi:2',
        syncedAt: new Date(),
      });

      const result = await service.upsertDay('u1', {
        day: '2026-11-26',
        steps: 4000,
        source: 'phone-b',
      });
      expect(prisma.dailyHealthSample.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: expect.objectContaining({
            steps: 4500,
            // 4500 steps → floor(4500/100) when client omits heartPoints
            heartPoints: 45,
          }),
        }),
      );
      expect(result.steps).toBe(4500);
    });

    it('extends the streak once per day and awards the 7-day badge', async () => {
      prisma.deviceHealthSample.upsert.mockResolvedValue({});
      prisma.deviceHealthSample.findMany.mockResolvedValue([
        { steps: 10000, deviceId: 'deviceA' },
      ]);
      prisma.dailyHealthSample.upsert.mockResolvedValue({
        day: '2026-11-27',
        steps: 10000,
        heartPoints: 0,
        streakCounted: false,
        notifiedPct: 0,
      });
      prisma.healthGoal.findUnique
        .mockResolvedValueOnce({ stepGoal: 10000, heartGoal: 40, currentStreak: 6, longestStreak: 6 })
        .mockResolvedValueOnce({ stepGoal: 10000, heartGoal: 40, currentStreak: 7, longestStreak: 7 });
      prisma.dailyHealthSample.findUnique
        .mockResolvedValueOnce({ streakCounted: true }) // yesterday
        .mockResolvedValueOnce({
          steps: 10000,
          heartPoints: 0,
          source: 'deviceA',
          syncedAt: new Date(),
        }); // final getToday read
      prisma.dailyHealthSample.update.mockResolvedValue({});
      prisma.healthGoal.upsert.mockResolvedValue({});
      prisma.stepBadge.createMany.mockResolvedValue({ count: 1 });

      const result = await service.upsertDay('u1', {
        day: '2026-11-27',
        steps: 10000,
        source: 'deviceA',
      });

      expect(prisma.healthGoal.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: expect.objectContaining({ currentStreak: 7, longestStreak: 7 }),
        }),
      );
      expect(prisma.stepBadge.createMany).toHaveBeenCalledWith({
        data: [{ userId: 'u1', milestone: 7 }],
        skipDuplicates: true,
      });
      expect(result.currentStreak).toBe(7);
    });

    it('resets the streak to 1 after a missed day', async () => {
      prisma.dailyHealthSample.upsert.mockResolvedValue({
        day: '2026-11-27',
        steps: 10000,
        heartPoints: 0,
        streakCounted: false,
        notifiedPct: 0,
      });
      prisma.healthGoal.findUnique
        .mockResolvedValueOnce({ stepGoal: 10000, heartGoal: 40, currentStreak: 6, longestStreak: 6 })
        .mockResolvedValueOnce({ stepGoal: 10000, heartGoal: 40, currentStreak: 1, longestStreak: 6 });
      prisma.dailyHealthSample.findUnique
        .mockResolvedValueOnce(null) // no sample yesterday — gap in the streak
        .mockResolvedValueOnce({
          steps: 10000,
          heartPoints: 0,
          source: 'deviceA',
          syncedAt: new Date(),
        });
      prisma.dailyHealthSample.update.mockResolvedValue({});
      prisma.healthGoal.upsert.mockResolvedValue({});
      prisma.stepBadge.createMany.mockResolvedValue({ count: 0 });

      await service.upsertDay('u1', { day: '2026-11-27', steps: 10000 });

      expect(prisma.healthGoal.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          update: expect.objectContaining({ currentStreak: 1, longestStreak: 6 }),
        }),
      );
    });

    it('does not re-count the streak on a second sync for the same day', async () => {
      prisma.dailyHealthSample.upsert.mockResolvedValue({
        day: '2026-11-27',
        steps: 10500,
        heartPoints: 0,
        streakCounted: true, // already counted earlier today
        notifiedPct: 100,
      });
      prisma.healthGoal.findUnique.mockResolvedValue({
        stepGoal: 10000,
        heartGoal: 40,
        currentStreak: 7,
        longestStreak: 7,
      });
      prisma.dailyHealthSample.findUnique.mockResolvedValue({
        steps: 10500,
        heartPoints: 0,
        source: 'deviceA',
        syncedAt: new Date(),
      });

      await service.upsertDay('u1', { day: '2026-11-27', steps: 10500 });

      expect(prisma.healthGoal.upsert).not.toHaveBeenCalled();
      expect(prisma.stepBadge.createMany).not.toHaveBeenCalled();
    });

    it('does not send step-goal progress notifications when a threshold is crossed', async () => {
      prisma.dailyHealthSample.upsert.mockResolvedValue({
        day: '2026-11-27',
        steps: 5000,
        heartPoints: 0,
        streakCounted: false,
        notifiedPct: 0,
      });
      prisma.healthGoal.findUnique.mockResolvedValue({
        stepGoal: 10000,
        heartGoal: 40,
        currentStreak: 0,
        longestStreak: 0,
      });
      prisma.dailyHealthSample.findUnique.mockResolvedValue({
        steps: 5000,
        heartPoints: 0,
        source: 'deviceA',
        syncedAt: new Date(),
      });

      await service.upsertDay('u1', { day: '2026-11-27', steps: 5000 });

      expect(prisma.dailyHealthSample.update).not.toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ notifiedPct: expect.anything() }),
        }),
      );
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('routines', () => {
    it('lists active routines with doneToday from completions for that day', async () => {
      prisma.routineItem.findMany.mockResolvedValue([
        {
          id: 'r1',
          title: 'Stretch',
          timeLocal: '07:00',
          alarmEnabled: true,
          sortOrder: 0,
          daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
          startDate: '1970-01-01',
          completions: [
            {
              status: 'DONE',
              completedAt: new Date('2026-11-26T07:05:00Z'),
            },
          ],
        },
        {
          id: 'r2',
          title: 'Read',
          timeLocal: '21:00',
          alarmEnabled: false,
          sortOrder: 1,
          daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
          startDate: '1970-01-01',
          completions: [],
        },
        {
          id: 'r3',
          title: 'Meditate',
          timeLocal: '06:00',
          alarmEnabled: true,
          sortOrder: 2,
          daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
          startDate: '1970-01-01',
          completions: [
            {
              status: 'SKIPPED',
              completedAt: new Date('2026-11-26T06:30:00Z'),
            },
          ],
        },
      ]);

      const list = await service.listRoutines('u1', '2026-11-26');
      expect(list[0].doneToday).toBe(true);
      expect(list[0].statusToday).toBe('DONE');
      expect(list[1].doneToday).toBe(false);
      expect(list[1].statusToday).toBeNull();
      expect(list[1].title).toBe('Read');
      expect(list[2].skippedToday).toBe(true);
      expect(list[2].statusToday).toBe('SKIPPED');
    });

    it('marks a routine not due today when its weekday or start date excludes it', async () => {
      prisma.routineItem.findMany.mockResolvedValue([
        {
          id: 'r1',
          title: 'Weekend hike',
          timeLocal: '08:00',
          alarmEnabled: true,
          sortOrder: 0,
          daysOfWeek: [6], // Saturday only
          startDate: '1970-01-01',
          completions: [],
        },
        {
          id: 'r2',
          title: 'Starts next month',
          timeLocal: '08:00',
          alarmEnabled: true,
          sortOrder: 1,
          daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
          startDate: '2099-01-01',
          completions: [],
        },
      ]);

      // 2026-11-26 is a Thursday — not Saturday.
      const list = await service.listRoutines('u1', '2026-11-26');
      expect(list[0].dueToday).toBe(false);
      expect(list[1].dueToday).toBe(false);
    });

    it('rejects creating more than 40 active routines', async () => {
      prisma.routineItem.count.mockResolvedValue(40);
      await expect(
        service.createRoutine('u1', {
          title: 'Extra',
          timeLocal: '08:00',
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('404s when updating someone else\'s routine', async () => {
      prisma.routineItem.findUnique.mockResolvedValue({
        id: 'r1',
        userId: 'other',
      });
      await expect(
        service.updateRoutine('u1', 'r1', { title: 'Nope' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('completes a routine for a day via upsert', async () => {
      prisma.routineItem.findUnique.mockResolvedValue({
        id: 'r1',
        userId: 'u1',
      });
      prisma.routineCompletion.upsert.mockResolvedValue({
        day: '2026-11-26',
        status: 'DONE',
        completedAt: new Date('2026-11-26T08:00:00Z'),
      });

      const result = await service.completeRoutine('u1', 'r1', {
        day: '2026-11-26',
      });
      expect(result.doneToday).toBe(true);
      expect(result.statusToday).toBe('DONE');
      expect(result.routineItemId).toBe('r1');
    });

    it('marks a routine skipped for a day via upsert', async () => {
      prisma.routineItem.findUnique.mockResolvedValue({
        id: 'r1',
        userId: 'u1',
      });
      prisma.routineCompletion.upsert.mockResolvedValue({
        day: '2026-11-26',
        status: 'SKIPPED',
        completedAt: new Date('2026-11-26T08:00:00Z'),
      });

      const result = await service.completeRoutine('u1', 'r1', {
        day: '2026-11-26',
        status: 'SKIPPED',
      });
      expect(result.skippedToday).toBe(true);
      expect(result.doneToday).toBe(false);
      expect(result.statusToday).toBe('SKIPPED');
      expect(prisma.routineCompletion.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({ status: 'SKIPPED' }),
          update: expect.objectContaining({ status: 'SKIPPED' }),
        }),
      );
    });

    it('summarizes routine history without wiping completions', async () => {
      prisma.routineItem.findMany.mockResolvedValue([
        {
          id: 'r1',
          daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
          startDate: '1970-01-01',
        },
      ]);
      prisma.routineCompletion.findMany.mockResolvedValue([
        { routineItemId: 'r1', day: todayLike(), status: 'DONE' },
      ]);

      const history = await service.listRoutineHistory('u1', 1);
      expect(history).toHaveLength(1);
      expect(history[0].done).toBe(1);
      expect(history[0].skipped).toBe(0);
      expect(prisma.routineCompletion.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('health history', () => {
    it('lists saved daily samples newest first and never deletes them', async () => {
      prisma.healthGoal.findUnique.mockResolvedValue({
        stepGoal: 10000,
        heartGoal: 40,
        weightKg: 70,
        currentStreak: 2,
        longestStreak: 5,
      });
      prisma.dailyHealthSample.findMany.mockResolvedValue([
        {
          day: '2026-11-26',
          steps: 8000,
          heartPoints: 20,
          source: 'phone',
          syncedAt: new Date('2026-11-26T10:00:00Z'),
        },
      ]);

      const history = await service.listHealthHistory('u1', 7);
      expect(history).toHaveLength(1);
      expect(history[0].steps).toBe(8000);
      expect(history[0].calories).toBeGreaterThan(0);
      expect(prisma.dailyHealthSample.deleteMany).not.toHaveBeenCalled();
    });
  });
});

function todayLike(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
