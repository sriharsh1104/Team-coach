import { apiClient } from './client';

export type BodyCategory =
  | 'underweight'
  | 'healthy'
  | 'overweight'
  | 'obesity'
  | 'severeObesity';

/** Calculated by the backend from saved height + weight (null until both are set). */
export type BodyMetrics = {
  heightCm: number;
  weightKg: number;
  bmi: number;
  category: BodyCategory;
  categoryLabel: string;
  healthyMinKg: number;
  healthyMaxKg: number;
  excessKg: number;
  belowHealthyKg: number;
  firstLossKg: number | null;
  proteinFloorG: number;
  proteinCerealFloorG: number;
  proteinMinG: number;
  proteinMaxG: number;
  proteinSuggestG: number;
  proteinRefKg: number;
  weeklyActivityMin: number;
  strengthDaysPerWeek: number;
  extraModerateMinPerDay: number;
  goalWalkMin: number;
  startGently: boolean;
  weightLossPlan: boolean;
};

export type HealthGoals = {
  stepGoal: number;
  heartGoal: number;
  weightKg: number | null;
  heightCm: number | null;
  body: BodyMetrics | null;
  currentStreak: number;
  longestStreak: number;
};

export type HealthToday = HealthGoals & {
  day: string;
  steps: number;
  heartPoints: number;
  source: string | null;
  syncedAt: string | null;
  calories: number | null;
  stepsRemaining: number;
  heartRemaining: number;
};

export type StepBadge = {
  /** Streak length in days this badge represents: 7, 30, 90, 180, 365. */
  milestone: number;
  earnedAt: string;
};

export type HealthHistoryDay = {
  day: string;
  steps: number;
  heartPoints: number;
  source: string | null;
  syncedAt: string;
  calories: number | null;
  stepGoal: number;
  heartGoal: number;
};

export type RoutineHistoryDay = {
  day: string;
  due: number;
  done: number;
  skipped: number;
  pending: number;
};

export type RoutineDayStatus = 'DONE' | 'SKIPPED';

export type RoutineRow = {
  id: string;
  title: string;
  timeLocal: string;
  alarmEnabled: boolean;
  sortOrder: number;
  /** 0=Sun .. 6=Sat. All 7 = every day. */
  daysOfWeek: number[];
  /** Local calendar day "YYYY-MM-DD" this routine starts applying from. */
  startDate: string;
  /** Whether today's weekday + startDate make this routine apply today. */
  dueToday: boolean;
  /** Mark for the requested day, if any. */
  statusToday: RoutineDayStatus | null;
  doneToday: boolean;
  skippedToday: boolean;
  completedAt: string | null;
};

/** Local calendar day YYYY-MM-DD in the device timezone. */
export function localDay(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getHealthToday(day = localDay()) {
  return apiClient
    .get<HealthToday>('/tracker/health/today', { params: { day } })
    .then((res) => res.data);
}

export function upsertHealthDay(
  body: {
    day: string;
    steps: number;
    heartPoints?: number;
    source?: string;
  },
  opts?: { quiet?: boolean },
) {
  return apiClient
    .put<HealthToday>('/tracker/health/day', body, {
      ...(opts?.quiet
        ? ({ skipErrorToast: true, skipLoader: true } as Record<string, unknown>)
        : {}),
    })
    .then((res) => res.data);
}

export function updateHealthGoals(
  body: Partial<
    Pick<HealthGoals, 'stepGoal' | 'heartGoal' | 'weightKg' | 'heightCm'>
  >,
) {
  return apiClient
    .patch<HealthGoals>('/tracker/health/goals', body)
    .then((res) => res.data);
}

export function listStepBadges() {
  return apiClient
    .get<StepBadge[]>('/tracker/health/badges')
    .then((res) => res.data);
}

export function listHealthHistory(days = 30) {
  return apiClient
    .get<HealthHistoryDay[]>('/tracker/health/history', { params: { days } })
    .then((res) => res.data);
}

export function listRoutineHistory(days = 14) {
  return apiClient
    .get<RoutineHistoryDay[]>('/tracker/routines/history', { params: { days } })
    .then((res) => res.data);
}

export function listRoutines(day = localDay()) {
  return apiClient
    .get<RoutineRow[]>('/tracker/routines', { params: { day } })
    .then((res) => res.data);
}

export function createRoutine(body: {
  title: string;
  timeLocal: string;
  alarmEnabled?: boolean;
  daysOfWeek?: number[];
  startDate?: string;
}) {
  return apiClient
    .post<RoutineRow>('/tracker/routines', body)
    .then((res) => res.data);
}

export function updateRoutine(
  id: string,
  body: {
    title?: string;
    timeLocal?: string;
    alarmEnabled?: boolean;
    active?: boolean;
    daysOfWeek?: number[];
    startDate?: string;
  },
) {
  return apiClient
    .patch<RoutineRow>(`/tracker/routines/${id}`, body)
    .then((res) => res.data);
}

export function deleteRoutine(id: string) {
  return apiClient
    .delete<{ ok: boolean }>(`/tracker/routines/${id}`)
    .then((res) => res.data);
}

export function completeRoutine(
  id: string,
  day = localDay(),
  status: RoutineDayStatus = 'DONE',
) {
  return apiClient
    .post<{
      routineItemId: string;
      day: string;
      status: RoutineDayStatus;
      completedAt: string;
      statusToday: RoutineDayStatus;
      doneToday: boolean;
      skippedToday: boolean;
    }>(`/tracker/routines/${id}/complete`, { day, status })
    .then((res) => res.data);
}

export function uncompleteRoutine(id: string, day = localDay()) {
  return apiClient
    .delete<{
      routineItemId: string;
      day: string;
      statusToday: null;
      doneToday: boolean;
      skippedToday: boolean;
    }>(`/tracker/routines/${id}/complete`, { data: { day } })
    .then((res) => res.data);
}
