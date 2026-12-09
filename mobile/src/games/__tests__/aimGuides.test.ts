import { aimWithBank, findGhostBall, unitVec } from '../aimGuides';

describe('aimGuides', () => {
  it('normalises a direction vector', () => {
    const u = unitVec(3, 4);
    expect(u.x).toBeCloseTo(0.6);
    expect(u.y).toBeCloseTo(0.8);
  });

  it('finds the ghost-ball centre for a head-on shot', () => {
    const hit = findGhostBall(
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      [{ x: 20, y: 0, r: 2.5 }],
      2.5,
    );
    expect(hit).not.toBeNull();
    expect(hit!.ghost.x).toBeCloseTo(15);
    expect(hit!.ghost.y).toBeCloseTo(0);
    expect(hit!.target.x).toBe(20);
  });

  it('skips balls behind the cue', () => {
    const hit = findGhostBall(
      { x: 50, y: 50 },
      { x: 1, y: 0 },
      [{ x: 10, y: 50, r: 2.5 }],
      2.5,
    );
    expect(hit).toBeNull();
  });

  it('banks once off a cushion when the ray hits a rail', () => {
    const path = aimWithBank({ x: 160, y: 50 }, { x: 1, y: 0 }, 200, 100, 3, 80);
    expect(path.length).toBeGreaterThanOrEqual(3);
    // Hits the right cushion (~197), then reflects left.
    expect(path[1].x).toBeCloseTo(197, 0);
    expect(path[2].x).toBeLessThan(path[1].x);
  });
});
