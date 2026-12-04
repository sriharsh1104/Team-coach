import { AppState, AppStateStatus, Platform } from 'react-native';
import { localDay, upsertHealthDay } from '../api/tracker';
import { getToken } from '../storage/tokenStorage';
import { readPhoneTodaySteps } from './phoneSteps';
import { getStepDeviceId } from './stepDevice';

let lastSyncAt = 0;
let inFlight: Promise<void> | null = null;
const MIN_INTERVAL_MS = 45_000;

/**
 * Push this phone's today step count to the backend (multi-device merge happens
 * server-side). Silent — no toast, no Health screen required.
 */
export async function syncStepsQuietly(force = false): Promise<void> {
  if (Platform.OS === 'web') return;
  const now = Date.now();
  if (!force && now - lastSyncAt < MIN_INTERVAL_MS) return;
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      const token = await getToken();
      if (!token) return;

      const steps = await readPhoneTodaySteps();
      if (steps == null) return;

      const deviceId = await getStepDeviceId();
      await upsertHealthDay(
        {
          day: localDay(),
          steps,
          source: deviceId,
        },
        { quiet: true },
      );
      lastSyncAt = Date.now();
    } catch {
      // Silent — Health screen still works as a manual path.
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}

/** Sync when the app returns to foreground (no tracking notification). */
export function startStepSyncOnAppActive(): () => void {
  if (Platform.OS === 'web') return () => undefined;

  void syncStepsQuietly(true);

  const onChange = (state: AppStateStatus) => {
    if (state === 'active') void syncStepsQuietly();
  };
  const sub = AppState.addEventListener('change', onChange);
  return () => sub.remove();
}
