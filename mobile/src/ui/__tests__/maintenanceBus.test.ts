import {
  clearMaintenance,
  emitMaintenance,
  isMaintenanceActive,
  resetMaintenanceBus,
  subscribeMaintenance,
} from '../maintenanceBus';

describe('maintenanceBus', () => {
  beforeEach(() => {
    resetMaintenanceBus();
  });

  it('starts inactive', () => {
    expect(isMaintenanceActive()).toBe(false);
  });

  it('notifies subscribers when maintenance starts and clears', () => {
    const seen: boolean[] = [];
    const unsub = subscribeMaintenance((active) => seen.push(active));

    expect(seen).toEqual([false]);
    emitMaintenance();
    expect(isMaintenanceActive()).toBe(true);
    expect(seen).toEqual([false, true]);

    clearMaintenance();
    expect(isMaintenanceActive()).toBe(false);
    expect(seen).toEqual([false, true, false]);
    unsub();
  });

  it('is idempotent for repeat emit / clear', () => {
    const seen: boolean[] = [];
    subscribeMaintenance((active) => seen.push(active));
    emitMaintenance();
    emitMaintenance();
    clearMaintenance();
    clearMaintenance();
    expect(seen).toEqual([false, true, false]);
  });
});
