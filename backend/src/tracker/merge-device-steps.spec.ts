import { mergeDeviceSteps } from './merge-device-steps';

describe('mergeDeviceSteps', () => {
  it('returns 0 for empty input', () => {
    expect(mergeDeviceSteps([])).toBe(0);
  });

  it('returns the only device total unchanged', () => {
    expect(mergeDeviceSteps([4200])).toBe(4200);
  });

  it('sums very different phones (separate walks): 500 + 4000 ≈ 4500', () => {
    expect(mergeDeviceSteps([500, 4000])).toBe(4500);
  });

  it('does not double-count near-identical phones (both in pocket)', () => {
    expect(mergeDeviceSteps([4000, 4000])).toBe(4000);
    expect(mergeDeviceSteps([3980, 4020])).toBe(4020);
  });

  it('ignores zeros and negatives', () => {
    expect(mergeDeviceSteps([0, -5, 1200])).toBe(1200);
  });
});
