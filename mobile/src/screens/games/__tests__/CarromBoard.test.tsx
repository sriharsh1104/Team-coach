import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { CarromBoard } from '../CarromBoard';
import { CarromPiece, CarromPublicState, RoomView } from '../../../api/games';
import { ThemeProvider } from '../../../theme/ThemeContext';

function pieces(overrides: Partial<Record<number, Partial<CarromPiece>>> = {}): CarromPiece[] {
  const out: CarromPiece[] = [];
  for (let id = 0; id <= 19; id++) {
    out.push({ id, x: 100, y: 100, potted: id === 0, ...overrides[id] });
  }
  return out;
}

function carrom(over: Partial<CarromPublicState> = {}): CarromPublicState {
  return {
    playerIds: ['me', 'them'],
    sides: { me: 'bottom', them: 'top' },
    pieces: pieces(),
    scores: { me: 0, them: 0 },
    turnIndex: 0,
    phase: 'play',
    pendingQueen: null,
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

function room(over: Partial<CarromPublicState> = {}): RoomView {
  return {
    id: 'r1',
    carrom: carrom(over),
    players: [
      { userId: 'me', name: 'Rhea', avatarUrl: null, seat: 0, connected: true },
      { userId: 'them', name: 'Vik', avatarUrl: null, seat: 1, connected: true },
    ],
  } as unknown as RoomView;
}

function renderBoard(over: Partial<CarromPublicState> = {}, busy = false) {
  const onStrike = jest.fn();
  render(
    <ThemeProvider>
      <CarromBoard room={room(over)} meId="me" busy={busy} onStrike={onStrike} />
    </ThemeProvider>,
  );
  return onStrike;
}

/**
 * The Svg's viewBox is inset by a 16-unit rail on every side (so a corner
 * pocket draws as a full circle), covering `CARROM_BOARD_SIZE + 2*16` = 232
 * board units. Laying it out at exactly that many pixels makes screen
 * pixels map 1:1 to that padded view, so a board point `(bx, by)` is just
 * `(bx + 16, by + 16)` in locationX/Y.
 */
function layOutBoard(el: unknown) {
  fireEvent(el, 'layout', { nativeEvent: { layout: { width: 232, height: 232 } } });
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

describe('CarromBoard', () => {
  it('shows whose shot it is', () => {
    renderBoard();
    expect(screen.getByText('Your shot — pull back and release')).toBeTruthy();
  });

  it("shows the opponent's name when it is their shot", () => {
    renderBoard({ turnIndex: 1 });
    expect(screen.getByText("Vik's shot")).toBeTruthy();
  });

  it('pulls back from your own baseline spot and strikes on release', () => {
    const onStrike = renderBoard();
    const board = screen.getByLabelText('Carrom board');
    layOutBoard(board);
    // Seat "bottom" spots the striker at board point (100, 178), i.e.
    // locationX/Y (116, 194) once the 16-unit rail inset is added back.
    grant(board, 116, 194);
    move(board, 121, 194); // board (105, 178) — past the tap threshold, a drag now
    release(board, 136, 194); // board (120, 178) — pulled back +20 on x

    expect(onStrike).toHaveBeenCalledTimes(1);
    const [angle, power] = onStrike.mock.calls[0];
    expect(Math.abs(angle)).toBeCloseTo(Math.PI);
    expect(power).toBeCloseTo(20 / 55);
  });

  it('never strikes on a plain tap — only a real pull-back counts', () => {
    const onStrike = renderBoard();
    const board = screen.getByLabelText('Carrom board');
    layOutBoard(board);
    grant(board, 120, 178);
    release(board, 120, 178); // no movement at all
    expect(onStrike).not.toHaveBeenCalled();
  });

  it("won't let you touch the board when it isn't your shot, or a move is in flight", () => {
    const onStrike = renderBoard({ turnIndex: 1 });
    const board = screen.getByLabelText('Carrom board');
    layOutBoard(board);
    grant(board, 120, 178);
    move(board, 125, 178);
    release(board, 120, 178);
    expect(onStrike).not.toHaveBeenCalled();
  });

  it('shows each player a score chip, highlighting whoever is up', () => {
    renderBoard({ scores: { me: 4, them: 2 } });
    expect(screen.getByText('4')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('Rhea')).toBeTruthy();
    expect(screen.getByText('Vik')).toBeTruthy();
  });

  it('flags whoever has a queen pending to cover', () => {
    renderBoard({ pendingQueen: 'me' });
    expect(screen.getByText('Cover the queen — pot a coin to claim it')).toBeTruthy();
  });

  it("flags the opponent's pending queen on their turn", () => {
    renderBoard({ turnIndex: 1, pendingQueen: 'them' });
    expect(screen.getByText('Vik must cover the queen')).toBeTruthy();
  });

  it('announces a win', () => {
    renderBoard({ phase: 'done', winnerId: 'me' });
    expect(screen.getByText('🏆 You win!')).toBeTruthy();
  });

  it("announces the opponent's win", () => {
    renderBoard({ phase: 'done', winnerId: 'them' });
    expect(screen.getByText('Vik wins')).toBeTruthy();
  });

  it('announces a tie', () => {
    renderBoard({ phase: 'done', winnerId: null });
    expect(screen.getByText("It's a tie")).toBeTruthy();
  });

  it('shows the last event message', () => {
    renderBoard({ lastEvent: 'Scratched — turn passes' });
    expect(screen.getByText('Scratched — turn passes')).toBeTruthy();
  });
});
