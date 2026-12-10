import { useMemo, useState } from 'react';
import {
  ChessPieceType,
  ChessPromotion,
  RoomView,
  chessIndexToSquare,
} from '../../api/games';
import { ChessPieceSvg } from '../../games/ChessPieceSvg';

const PROMOTIONS: ChessPromotion[] = ['q', 'r', 'b', 'n'];
const PROMOTION_LABEL: Record<ChessPromotion, string> = {
  q: 'Queen',
  r: 'Rook',
  b: 'Bishop',
  n: 'Knight',
};

/** Render position (row/col in the 8×8 grid as actually laid out) for a board index. */
function visualPos(index: number, flip: boolean): { row: number; col: number } {
  const pos = flip ? 63 - index : index;
  return { row: Math.floor(pos / 8), col: pos % 8 };
}

const END_TEXT: Record<string, string> = {
  checkmate: 'Checkmate',
  stalemate: 'Stalemate — draw',
  'fifty-move': 'Draw — fifty-move rule',
  threefold: 'Draw — threefold repetition',
  'insufficient-material': 'Draw — not enough material',
  forfeit: 'Opponent left',
};

const PIECE_VALUE: Record<ChessPieceType, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

function materialOf(pieces: ChessPieceType[]): number {
  return pieces.reduce((sum, type) => sum + PIECE_VALUE[type], 0);
}

type Props = {
  room: RoomView;
  meId: string;
  busy: boolean;
  isSpectating: boolean;
  onMove: (from: string, to: string, promotion?: ChessPromotion) => void;
  onRematch: () => void;
};

/**
 * Chess board — web port of mobile's 2D grid (ChessBoard.tsx). No 3D view,
 * no move-slide animation and no voice bar yet; the move logic (legal-move
 * lookup, promotion prompt, check/result text) is a straight port.
 */
export function ChessBoard({ room, meId, busy, isSpectating, onMove, onRematch }: Props) {
  const chess = room.chess!;
  const [selected, setSelected] = useState<string | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{ from: string; to: string } | null>(
    null,
  );
  const [manualFlip, setManualFlip] = useState(false);

  const myTurn = chess.phase === 'play' && !!chess.yourColor && chess.yourColor === chess.turn;
  const flip = (chess.yourColor === 'b') !== manualFlip;

  const movesFrom = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const move of chess.legalMoves) {
      const list = map.get(move.from) ?? [];
      if (!list.includes(move.to)) list.push(move.to);
      map.set(move.from, list);
    }
    return map;
  }, [chess.legalMoves]);

  const targets = selected ? (movesFrom.get(selected) ?? []) : [];

  function tap(square: string) {
    if (busy || !myTurn) return;
    if (selected === square) {
      setSelected(null);
      return;
    }
    if (selected && targets.includes(square)) {
      const promotes = chess.legalMoves.some(
        (m) => m.from === selected && m.to === square && m.promotion,
      );
      if (promotes) {
        setPendingPromotion({ from: selected, to: square });
        return;
      }
      onMove(selected, square);
      setSelected(null);
      return;
    }
    if (movesFrom.has(square)) setSelected(square);
    else setSelected(null);
  }

  function pickPromotion(promotion: ChessPromotion) {
    if (!pendingPromotion) return;
    onMove(pendingPromotion.from, pendingPromotion.to, promotion);
    setPendingPromotion(null);
    setSelected(null);
  }

  const nameOf = (id: string | null | undefined) =>
    (id && room.players.find((p) => p.userId === id)?.name?.trim()) ||
    (id === meId ? 'You' : 'Opponent');

  const whiteId = chess.playerIds?.[0];
  const blackId = chess.playerIds?.[1];
  const whiteMaterial = materialOf(chess.captured?.w ?? []);
  const blackMaterial = materialOf(chess.captured?.b ?? []);

  // Seat 0 is White, and the viewer always sits at the bottom — so the strip
  // at row 0 (top) is whichever colour that leaves facing them across the
  // board, same convention as mobile.
  const topSeat = {
    id: flip ? whiteId : blackId,
    isTurn: chess.phase === 'play' && chess.turn === (flip ? 'w' : 'b'),
    lead: flip ? whiteMaterial - blackMaterial : blackMaterial - whiteMaterial,
  };
  const bottomSeat = {
    id: flip ? blackId : whiteId,
    isTurn: chess.phase === 'play' && chess.turn === (flip ? 'b' : 'w'),
    lead: flip ? blackMaterial - whiteMaterial : whiteMaterial - blackMaterial,
  };

  const status = chess.winnerId
    ? chess.winnerId === meId
      ? `You won — ${END_TEXT[chess.endReason ?? ''] ?? 'game over'}`
      : `${END_TEXT[chess.endReason ?? ''] ?? 'Game over'} — you lost`
    : chess.phase === 'done'
      ? (END_TEXT[chess.endReason ?? ''] ?? 'Draw')
      : chess.inCheck
        ? myTurn
          ? 'You are in check'
          : 'Check'
        : myTurn
          ? 'Your move'
          : 'Waiting for their move';

  const checkIndex = useMemo(() => {
    if (!chess.inCheck) return -1;
    return chess.board.findIndex((p) => p?.type === 'k' && p.color === chess.turn);
  }, [chess.inCheck, chess.board, chess.turn]);

  const order = Array.from({ length: 64 }, (_, i) => i);

  return (
    <div className="chess-page">
      <div className="chess-topbar">
        <div className="chess-strip">
          <span className={`chess-dot${topSeat.isTurn ? ' live' : ''}`} />
          <strong>
            {nameOf(topSeat.id)}
            {topSeat.id === meId ? ' (You)' : ''}
          </strong>
          {topSeat.lead > 0 ? <span className="chess-lead">+{topSeat.lead}</span> : null}
        </div>
        <button
          type="button"
          className="btn-icon chess-flip-btn"
          onClick={() => setManualFlip((v) => !v)}
          aria-label="Flip board"
          title="Flip board"
        >
          ⇅
        </button>
      </div>

      <div className={`chess-status-pill${chess.inCheck ? ' alert' : myTurn ? ' live' : ''}`}>
        {status}
      </div>

      <div className="chess-board-wrap">
        <div className="chess-board">
          {order.map((index) => {
            const square = chessIndexToSquare(index);
            const piece = chess.board[index];
            const { row, col } = visualPos(index, flip);
            const light = (Math.floor(index / 8) + (index % 8)) % 2 === 0;
            const isTarget = targets.includes(square);
            const isSelected = selected === square;
            const isLast = chess.lastMove?.from === square || chess.lastMove?.to === square;
            const isCheck = index === checkIndex;
            return (
              <button
                type="button"
                key={square}
                className={`chess-cell ${light ? 'light' : 'dark'}${isSelected ? ' selected' : ''}${isLast ? ' last-move' : ''}${isCheck ? ' in-check' : ''}`}
                style={{ gridRow: row + 1, gridColumn: col + 1 }}
                onClick={() => tap(square)}
                aria-label={`${square}${piece ? `, ${piece.color === 'w' ? 'white' : 'black'} ${piece.type}` : ', empty'}`}
              >
                {piece ? (
                  <ChessPieceSvg type={piece.type} color={piece.color} size={100} />
                ) : null}
                {isTarget ? (
                  <span className={`chess-target-dot${piece ? ' capture' : ''}`} />
                ) : null}
              </button>
            );
          })}
        </div>

        {pendingPromotion ? (
          <div className="chess-promo-overlay">
            <div className="chess-promo-card">
              <p>Promote to</p>
              <div className="chess-promo-row">
                {PROMOTIONS.map((p) => (
                  <button
                    type="button"
                    key={p}
                    className="chess-promo-btn"
                    onClick={() => pickPromotion(p)}
                    aria-label={`Promote to ${PROMOTION_LABEL[p]}`}
                  >
                    <ChessPieceSvg type={p} color={chess.yourColor ?? 'w'} size={44} />
                    <span>{PROMOTION_LABEL[p]}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {chess.phase === 'done' ? (
          <div className="chess-result-overlay">
            <div className="chess-result-card">
              <p className="chess-result-trophy">🏆</p>
              <h2>
                {chess.winnerId
                  ? chess.winnerId === meId
                    ? 'You won'
                    : 'You lost'
                  : 'Draw'}
              </h2>
              <p>{END_TEXT[chess.endReason ?? ''] ?? ''}</p>
              {!isSpectating ? (
                <button type="button" className="btn btn-primary" onClick={onRematch} disabled={busy}>
                  Play again
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      <div className="chess-strip">
        <span className={`chess-dot${bottomSeat.isTurn ? ' live' : ''}`} />
        <strong>
          {nameOf(bottomSeat.id)}
          {bottomSeat.id === meId ? ' (You)' : ''}
        </strong>
        {bottomSeat.lead > 0 ? <span className="chess-lead">+{bottomSeat.lead}</span> : null}
      </div>
    </div>
  );
}
