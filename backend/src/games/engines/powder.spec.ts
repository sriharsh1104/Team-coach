import { clampPowderPos, frictionAt } from './powder';

describe('powder helpers', () => {
  it('clamps a tap onto the playable surface', () => {
    expect(clampPowderPos(-10, 999, 200, 100, 3)).toEqual({ x: 3, y: 97 });
  });

  it('is dry far from any spot and slick at the centre', () => {
    const spots = [{ x: 50, y: 50, by: 'a' }];
    expect(frictionAt(70, 50, 50, spots)).toBeLessThan(frictionAt(70, 50, 50, []) * 0.7);
    expect(frictionAt(70, 120, 80, spots)).toBe(70);
  });
});
