import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useMemo, useState } from 'react';
import { chessIndexToSquare, } from '../../api/games';
import { ChessPieceSvg } from '../../games/ChessPieceSvg';
const PROMOTIONS = ['q', 'r', 'b', 'n'];
const PROMOTION_LABEL = {
    q: 'Queen',
    r: 'Rook',
    b: 'Bishop',
    n: 'Knight',
};
/** Render position (row/col in the 8×8 grid as actually laid out) for a board index. */
function visualPos(index, flip) {
    const pos = flip ? 63 - index : index;
    return { row: Math.floor(pos / 8), col: pos % 8 };
}
const END_TEXT = {
    checkmate: 'Checkmate',
    stalemate: 'Stalemate — draw',
    'fifty-move': 'Draw — fifty-move rule',
    threefold: 'Draw — threefold repetition',
    'insufficient-material': 'Draw — not enough material',
    forfeit: 'Opponent left',
};
const PIECE_VALUE = {
    p: 1,
    n: 3,
    b: 3,
    r: 5,
    q: 9,
    k: 0,
};
function materialOf(pieces) {
    return pieces.reduce((sum, type) => sum + PIECE_VALUE[type], 0);
}
/**
 * Chess board — web port of mobile's 2D grid (ChessBoard.tsx). No 3D view,
 * no move-slide animation and no voice bar yet; the move logic (legal-move
 * lookup, promotion prompt, check/result text) is a straight port.
 */
export function ChessBoard({ room, meId, busy, isSpectating, onMove, onRematch }) {
    const chess = room.chess;
    const [selected, setSelected] = useState(null);
    const [pendingPromotion, setPendingPromotion] = useState(null);
    const [manualFlip, setManualFlip] = useState(false);
    const myTurn = chess.phase === 'play' && !!chess.yourColor && chess.yourColor === chess.turn;
    const flip = (chess.yourColor === 'b') !== manualFlip;
    const movesFrom = useMemo(() => {
        const map = new Map();
        for (const move of chess.legalMoves) {
            const list = map.get(move.from) ?? [];
            if (!list.includes(move.to))
                list.push(move.to);
            map.set(move.from, list);
        }
        return map;
    }, [chess.legalMoves]);
    const targets = selected ? (movesFrom.get(selected) ?? []) : [];
    function tap(square) {
        if (busy || !myTurn)
            return;
        if (selected === square) {
            setSelected(null);
            return;
        }
        if (selected && targets.includes(square)) {
            const promotes = chess.legalMoves.some((m) => m.from === selected && m.to === square && m.promotion);
            if (promotes) {
                setPendingPromotion({ from: selected, to: square });
                return;
            }
            onMove(selected, square);
            setSelected(null);
            return;
        }
        if (movesFrom.has(square))
            setSelected(square);
        else
            setSelected(null);
    }
    function pickPromotion(promotion) {
        if (!pendingPromotion)
            return;
        onMove(pendingPromotion.from, pendingPromotion.to, promotion);
        setPendingPromotion(null);
        setSelected(null);
    }
    const nameOf = (id) => (id && room.players.find((p) => p.userId === id)?.name?.trim()) ||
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
        if (!chess.inCheck)
            return -1;
        return chess.board.findIndex((p) => p?.type === 'k' && p.color === chess.turn);
    }, [chess.inCheck, chess.board, chess.turn]);
    const order = Array.from({ length: 64 }, (_, i) => i);
    return (_jsxs("div", { className: "chess-page", children: [_jsxs("div", { className: "chess-topbar", children: [_jsxs("div", { className: "chess-strip", children: [_jsx("span", { className: `chess-dot${topSeat.isTurn ? ' live' : ''}` }), _jsxs("strong", { children: [nameOf(topSeat.id), topSeat.id === meId ? ' (You)' : ''] }), topSeat.lead > 0 ? _jsxs("span", { className: "chess-lead", children: ["+", topSeat.lead] }) : null] }), _jsx("button", { type: "button", className: "btn-icon chess-flip-btn", onClick: () => setManualFlip((v) => !v), "aria-label": "Flip board", title: "Flip board", children: "\u21C5" })] }), _jsx("div", { className: `chess-status-pill${chess.inCheck ? ' alert' : myTurn ? ' live' : ''}`, children: status }), _jsxs("div", { className: "chess-board-wrap", children: [_jsx("div", { className: "chess-board", children: order.map((index) => {
                            const square = chessIndexToSquare(index);
                            const piece = chess.board[index];
                            const { row, col } = visualPos(index, flip);
                            const light = (Math.floor(index / 8) + (index % 8)) % 2 === 0;
                            const isTarget = targets.includes(square);
                            const isSelected = selected === square;
                            const isLast = chess.lastMove?.from === square || chess.lastMove?.to === square;
                            const isCheck = index === checkIndex;
                            return (_jsxs("button", { type: "button", className: `chess-cell ${light ? 'light' : 'dark'}${isSelected ? ' selected' : ''}${isLast ? ' last-move' : ''}${isCheck ? ' in-check' : ''}`, style: { gridRow: row + 1, gridColumn: col + 1 }, onClick: () => tap(square), "aria-label": `${square}${piece ? `, ${piece.color === 'w' ? 'white' : 'black'} ${piece.type}` : ', empty'}`, children: [piece ? (_jsx(ChessPieceSvg, { type: piece.type, color: piece.color, size: 100 })) : null, isTarget ? (_jsx("span", { className: `chess-target-dot${piece ? ' capture' : ''}` })) : null] }, square));
                        }) }), pendingPromotion ? (_jsx("div", { className: "chess-promo-overlay", children: _jsxs("div", { className: "chess-promo-card", children: [_jsx("p", { children: "Promote to" }), _jsx("div", { className: "chess-promo-row", children: PROMOTIONS.map((p) => (_jsxs("button", { type: "button", className: "chess-promo-btn", onClick: () => pickPromotion(p), "aria-label": `Promote to ${PROMOTION_LABEL[p]}`, children: [_jsx(ChessPieceSvg, { type: p, color: chess.yourColor ?? 'w', size: 44 }), _jsx("span", { children: PROMOTION_LABEL[p] })] }, p))) })] }) })) : null, chess.phase === 'done' ? (_jsx("div", { className: "chess-result-overlay", children: _jsxs("div", { className: "chess-result-card", children: [_jsx("p", { className: "chess-result-trophy", children: "\uD83C\uDFC6" }), _jsx("h2", { children: chess.winnerId
                                        ? chess.winnerId === meId
                                            ? 'You won'
                                            : 'You lost'
                                        : 'Draw' }), _jsx("p", { children: END_TEXT[chess.endReason ?? ''] ?? '' }), !isSpectating ? (_jsx("button", { type: "button", className: "btn btn-primary", onClick: onRematch, disabled: busy, children: "Play again" })) : null] }) })) : null] }), _jsxs("div", { className: "chess-strip", children: [_jsx("span", { className: `chess-dot${bottomSeat.isTurn ? ' live' : ''}` }), _jsxs("strong", { children: [nameOf(bottomSeat.id), bottomSeat.id === meId ? ' (You)' : ''] }), bottomSeat.lead > 0 ? _jsxs("span", { className: "chess-lead", children: ["+", bottomSeat.lead] }) : null] })] }));
}
