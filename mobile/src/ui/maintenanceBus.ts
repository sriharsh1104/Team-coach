type MaintenanceListener = (active: boolean) => void;

let active = false;
const listeners = new Set<MaintenanceListener>();

export function isMaintenanceActive(): boolean {
  return active;
}

/** React hosts subscribe so axios (and recovery polls) can flip the lock UI. */
export function subscribeMaintenance(listener: MaintenanceListener): () => void {
  listeners.add(listener);
  listener(active);
  return () => {
    listeners.delete(listener);
  };
}

/** Gateway 502/503 — show the full-screen lock and block the app. */
export function emitMaintenance() {
  if (active) return;
  active = true;
  for (const listener of listeners) listener(true);
}

/** Server responded again — drop the lock so the user can continue. */
export function clearMaintenance() {
  if (!active) return;
  active = false;
  for (const listener of listeners) listener(false);
}

/** Test helper — reset module state between Jest cases. */
export function resetMaintenanceBus() {
  active = false;
  listeners.clear();
}
