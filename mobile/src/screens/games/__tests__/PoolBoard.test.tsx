import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { PoolBoard } from '../PoolBoard';
import { PoolBall, PoolPublicState, RoomView } from '../../../api/games';
import { ThemeProvider } from '../../../theme/ThemeContext';

function balls(overrides: Partial<Record<number, Partial<PoolBall>>> = {}): PoolBall[] {
  const out: PoolBall[] = [];
  for (let id = 0; id <= 15; id++) {
    out.push({ id, x: 50, y: 50, potted: false, ...overrides[id] });
  }
  return out;
}

function pool(over: Partial<PoolPublicState> = {}): PoolPublicState {
  return {
    playerIds: ['me', 'them'],
    balls: balls({ 0: { x: 50, y: 50 } }),
    groups: { me: null, them: null },
    turnIndex: 0,
    phase: 'break',
    ballInHand: false,
    openTable: true,
    winnerId: null,
    endReason: null,
    lastShot: null,
    lastEvent: null,
    version: 1,
    powderLeft: { me: 5, them: 5 },
    powderSpots: [],
    ...over,
  };
}

function room(over: Partial<PoolPublicState> = {}): RoomView {
  return {
    id: 'r1',
    pool: pool(over),
    players: [
      { userId: 'me', name: 'Rhea', avatarUrl: null, seat: 0, connected: true },
      { userId: 'them', name: 'Vik', avatarUrl: null, seat: 1, connected: true },
    ],
  } as unknown as RoomView;
}

function renderBoard(over: Partial<PoolPublicState> = {}, busy = false) {
  const onShoot = jest.fn();
  render(
    <ThemeProvider>
      <PoolBoard room={room(over)} meId="me" busy={busy} onShoot={onShoot} />
    </ThemeProvider>,
  );
  return onShoot;
}

/**
 * The Svg's viewBox is inset by a 14×7-unit rail on every side (so a corner
 * pocket draws as a full circle), covering `POOL_TABLE_WIDTH + 2*14` = 228
 * by `POOL_TABLE_HEIGHT + 2*7` = 114 table units. Laying it out at exactly
 * that many pixels makes screen pixels map 1:1 to that padded view, so a
 * table point `(tx, ty)` is just `(tx + 14, ty + 7)` in locationX/Y.
 */
function layOutTable(el: unknown) {
  fireEvent(el, 'layout', { nativeEvent: { layout: { width: 228, height: 114 } } });
}

function grant(el: unknown, x: number, y: number) {
  fireEvent(el, 'responderGrant', { nativeEvent: { locationX: x, locationY: y } });
}
function move(el: unknown, x: number, y: number) {
  fireEvent(el, 'responderMove', { nativeEvent: { locationX: x, locationY: y } });
}
function release(el: unknown, x: number, y: number) {
  fireEvent(el, 'responderRelease', { nativeEvent: { locationX: x, locationY: y } });
}

describe('PoolBoard', () => {
  it('shows whose shot it is', () => {
    renderBoard();
    expect(screen.getByText('Your shot — pull back and release')).toBeTruthy();
  });

  it("shows the opponent's name when it is their shot", () => {
    renderBoard({ turnIndex: 1 });
    expect(screen.getByText("Vik's shot")).toBeTruthy();
  });

  it('pulls back from the cue ball and shoots on release, straight across from it', () => {
    const onShoot = renderBoard();
    const table = screen.getByLabelText('Pool table');
    layOutTable(table);
    // Cue ball sits at table (50, 50) → locationX/Y (64, 57).
    grant(table, 84, 57); // table (70, 50)
    move(table, 89, 57); // table (75, 50) — past the tap threshold, a drag now
    release(table, 84, 57); // table (70, 50): a +20 pull on x

    expect(onShoot).toHaveBeenCalledTimes(1);
    const [angle, power, spot] = onShoot.mock.calls[0];
    // ±π point the same way (along -x) — atan2's sign at that exact branch
    // cut depends on the sign of a zero, which is not what this is testing.
    expect(Math.abs(angle)).toBeCloseTo(Math.PI);
    expect(power).toBeCloseTo(20 / 45);
    expect(spot).toBeUndefined();
  });

  it('never shoots on a plain tap — only a real pull-back counts', () => {
    const onShoot = renderBoard();
    const table = screen.getByLabelText('Pool table');
    layOutTable(table);
    grant(table, 84, 57);
    release(table, 84, 57); // no movement at all
    expect(onShoot).not.toHaveBeenCalled();
  });

  it("won't let you touch the table when it isn't your shot, or a move is in flight", () => {
    const onShoot = renderBoard({ turnIndex: 1 });
    const table = screen.getByLabelText('Pool table');
    layOutTable(table);
    grant(table, 84, 57);
    move(table, 89, 57);
    release(table, 84, 57);
    expect(onShoot).not.toHaveBeenCalled();
  });

  it('spots the cue ball on a tap while ball-in-hand, then shoots from there', () => {
    const onShoot = renderBoard({ ballInHand: true });
    const table = screen.getByLabelText('Pool table');
    layOutTable(table);

    // A tap just places the cue ball — no shot yet. Table (30, 40) → (44, 47).
    grant(table, 44, 47);
    release(table, 44, 47);
    expect(onShoot).not.toHaveBeenCalled();

    // Now pull back from that new spot and shoot.
    grant(table, 44, 47); // table (30, 40)
    move(table, 49, 47); // table (35, 40)
    release(table, 34, 47); // table (20, 40): a -10 pull on x from the spotted (30,40)

    expect(onShoot).toHaveBeenCalledTimes(1);
    const [angle, power, spot] = onShoot.mock.calls[0];
    expect(angle).toBeCloseTo(0); // pulled back along -x, so it fires along +x
    expect(power).toBeCloseTo(10 / 45);
    expect(spot).toEqual({ x: 30, y: 40 });
  });

  it('announces a win', () => {
    renderBoard({ phase: 'done', winnerId: 'me' });
    expect(screen.getByText('🏆 You win!')).toBeTruthy();
  });

  it("announces the opponent's win", () => {
    renderBoard({ phase: 'done', winnerId: 'them' });
    expect(screen.getByText('Vik wins')).toBeTruthy();
  });

  it('shows the last foul or event message', () => {
    renderBoard({ lastEvent: 'Scratched — opponent gets ball in hand' });
    expect(screen.getByText('Scratched — opponent gets ball in hand')).toBeTruthy();
  });

  it('shows the assigned group once the table is no longer open', () => {
    renderBoard({ openTable: false, groups: { me: 'stripes', them: 'solids' } });
    expect(screen.getByText('You: Stripes')).toBeTruthy();
  });
});
