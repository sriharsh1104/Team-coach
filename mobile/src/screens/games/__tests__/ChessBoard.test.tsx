import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ChessBoard } from '../ChessBoard';
import {
  ChessPiece,
  ChessPublicState,
  RoomView,
  chessSquareToIndex,
} from '../../../api/games';
import { ThemeProvider } from '../../../theme/ThemeContext';

function board(pieces: Record<string, string>): (ChessPiece | null)[] {
  const squares: (ChessPiece | null)[] = Array(64).fill(null);
  for (const [square, code] of Object.entries(pieces)) {
    squares[chessSquareToIndex(square)] = {
      color: code[0] as 'w',
      type: code[1] as 'p',
    };
  }
  return squares;
}

function room(over: Partial<ChessPublicState> = {}): RoomView {
  const chess: ChessPublicState = {
    playerIds: ['me', 'them'],
    board: board({ e1: 'wk', e8: 'bk', e2: 'wp' }),
    turn: 'w',
    yourColor: 'w',
    legalMoves: [
      { from: 'e2', to: 'e3' },
      { from: 'e2', to: 'e4' },
    ],
    inCheck: false,
    phase: 'play',
    winnerId: null,
    endReason: null,
    lastMove: null,
    history: [],
    halfmoveClock: 0,
    fullmove: 1,
    captured: { w: [], b: [] },
    ...over,
  };
  return { id: 'r1', chess } as unknown as RoomView;
}

function renderBoard(state: Partial<ChessPublicState>, onMove = jest.fn()) {
  render(
    <ThemeProvider>
      <ChessBoard room={room(state)} meId="me" busy={false} onMove={onMove} />
    </ThemeProvider>,
  );
  return onMove;
}

/** Squares carry an accessibility label of "e2, white p" / "e3, empty". */
const cell = (square: string) =>
  screen.getByLabelText(new RegExp(`^${square},`));

describe('ChessBoard', () => {
  it('draws all 64 squares and the pieces on them', () => {
    renderBoard({});
    expect(cell('e1')).toBeTruthy();
    expect(screen.getByLabelText('e2, white p')).toBeTruthy();
    expect(screen.getByLabelText('e8, black k')).toBeTruthy();
    expect(screen.getByLabelText('a4, empty')).toBeTruthy();
  });

  it('gives every square a real, square, identical size', () => {
    // Regression: squares were sized with `width: '12.5%'` + `aspectRatio: 1`
    // inside an `aspectRatio: 1` wrapping flex container, and Yoga never
    // resolved a height from that — empty squares collapsed to nothing, so
    // the four empty middle ranks vanished and the whole 2D board rendered
    // as a letterbox strip. In 3D, where no glyphs are drawn, every square
    // collapsed and the tap grid became an empty black box.
    const sizeOf = (square: string) => {
      const style = StyleSheet.flatten(cell(square).props.style) as {
        width?: number;
        height?: number;
      };
      return { width: style.width, height: style.height };
    };

    renderBoard({});
    const corner = sizeOf('a1');
    expect(typeof corner.width).toBe('number');
    expect(corner.width).toBeGreaterThan(0);
    expect(corner.height).toBe(corner.width);

    // An empty middle square must measure exactly the same as an occupied
    // one — that equality is the thing that used to break.
    expect(sizeOf('d4')).toEqual(corner);
    expect(sizeOf('e2')).toEqual(corner);
    expect(sizeOf('h8')).toEqual(corner);
  });

  it('shows both players with what they captured and who leads on material', () => {
    renderBoard({
      // White took a knight and a pawn (4), Black took a pawn (1).
      captured: { w: ['n', 'p'], b: ['p'] },
    });

    // The fixture has no room.players, so the seats fall back to You /
    // Opponent — the strips must still render rather than blowing up on an
    // undefined player list.
    expect(screen.getByText('You')).toBeTruthy();
    expect(screen.getByText('Opponent')).toBeTruthy();
    // 4 − 1 = 3, shown once, against the side that is actually ahead.
    expect(screen.getByText('+3')).toBeTruthy();
  });

  it('sends the move when you tap a piece and then a legal square', () => {
    const onMove = renderBoard({});
    fireEvent.press(cell('e2'));
    fireEvent.press(cell('e4'));
    expect(onMove).toHaveBeenCalledWith('e2', 'e4');
  });

  it('ignores a square the selected piece cannot reach', () => {
    const onMove = renderBoard({});
    fireEvent.press(cell('e2'));
    fireEvent.press(cell('h5'));
    expect(onMove).not.toHaveBeenCalled();
  });

  it('does nothing at all when it is not your turn', () => {
    // The server sends no legal moves to the side that is not to move, so
    // there is nothing to select in the first place.
    const onMove = renderBoard({ turn: 'b', legalMoves: [] });
    fireEvent.press(cell('e2'));
    fireEvent.press(cell('e4'));
    expect(onMove).not.toHaveBeenCalled();
    expect(screen.getByText('Waiting for their move')).toBeTruthy();
  });

  /**
   * Four legal moves share one target square when a pawn promotes, so the
   * board has to ask instead of guessing a queen.
   */
  it('asks which piece to promote to, then sends that choice', () => {
    const onMove = renderBoard({
      board: board({ e1: 'wk', e8: 'bk', a7: 'wp' }),
      legalMoves: [
        { from: 'a7', to: 'a8', promotion: 'q' },
        { from: 'a7', to: 'a8', promotion: 'r' },
        { from: 'a7', to: 'a8', promotion: 'b' },
        { from: 'a7', to: 'a8', promotion: 'n' },
      ],
    });

    fireEvent.press(cell('a7'));
    fireEvent.press(cell('a8'));
    // Nothing sent yet — the choice is still open.
    expect(onMove).not.toHaveBeenCalled();
    expect(screen.getByText('Pawn Promotion')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Promote to Knight'));
    expect(onMove).toHaveBeenCalledWith('a7', 'a8', 'n');
  });

  it('calls out check, and the result once the game ends', () => {
    renderBoard({ inCheck: true });
    expect(screen.getByText('You are in check')).toBeTruthy();

    screen.unmount();
    renderBoard({
      phase: 'done',
      winnerId: 'me',
      endReason: 'checkmate',
      legalMoves: [],
    });
    expect(screen.getByText(/You won — Checkmate/)).toBeTruthy();
    expect(screen.getByText('You won')).toBeTruthy();
  });

  it('names a draw as a draw rather than a loss', () => {
    renderBoard({
      phase: 'done',
      winnerId: null,
      endReason: 'stalemate',
      legalMoves: [],
    });
    expect(screen.getByText('Stalemate — draw')).toBeTruthy();
    expect(screen.getByText('Draw')).toBeTruthy();
  });

  it('tells the losing side they lost, and offers a rematch', () => {
    const onRematch = jest.fn();
    render(
      <ThemeProvider>
        <ChessBoard
          room={room({
            phase: 'done',
            winnerId: 'them',
            endReason: 'checkmate',
            legalMoves: [],
          })}
          meId="me"
          busy={false}
          onMove={jest.fn()}
          onRematch={onRematch}
        />
      </ThemeProvider>,
    );
    expect(screen.getByText('You lost')).toBeTruthy();
    fireEvent.press(screen.getByText('Play again'));
    expect(onRematch).toHaveBeenCalled();
  });

  it('toggles hint mode on your turn and shows movable piece count', () => {
    renderBoard({});
    const beforeCount = screen.getAllByText('1').length;
    fireEvent.press(screen.getByLabelText('HINT'));
    // Only e2 has legal moves in the default fixture -> adds badge "1".
    expect(screen.getAllByText('1').length).toBe(beforeCount + 1);
  });

  it('flips player strips when FLIP is pressed', () => {
    renderBoard({});
    fireEvent.press(screen.getByLabelText('FLIP'));
    expect(screen.getByText('You')).toBeTruthy();
    expect(screen.getByText('Opponent')).toBeTruthy();
  });
});
