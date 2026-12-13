import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/**
 * UNO board — web port of mobile's UnoBoard.tsx.
 *
 * Opponents around the top/sides, your hand fans along the bottom.
 * Playable cards lift and glow; wilds open a colour picker; a spinning
 * direction ring shows whether play is clockwise or counter-clockwise.
 * CSS 3D tilt on card hover, `prefers-reduced-motion` skips transitions.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { UNO_COLORS, unoLabel, } from '../../api/games';
/** Face gradient palette — mirrors the mobile FACE map. */
const FACE = {
    red: { from: '#ef4444', to: '#b91c1c', ink: '#dc2626' },
    blue: { from: '#3b82f6', to: '#1d4ed8', ink: '#2563eb' },
    green: { from: '#22c55e', to: '#15803d', ink: '#16a34a' },
    yellow: { from: '#facc15', to: '#ca8a04', ink: '#ca8a04' },
    wild: { from: '#1e293b', to: '#090d16', ink: '#f8fafc' },
};
/** Colour chip styles for the active-colour banner. */
const COLOR_CHIP = {
    red: { bg: 'rgba(239,68,68,0.2)', fg: '#fca5a5', border: 'rgba(239,68,68,0.4)', dot: '#ef4444' },
    blue: { bg: 'rgba(59,130,246,0.2)', fg: '#93c5fd', border: 'rgba(59,130,246,0.4)', dot: '#3b82f6' },
    green: { bg: 'rgba(16,185,129,0.2)', fg: '#6ee7b7', border: 'rgba(16,185,129,0.4)', dot: '#22c55e' },
    yellow: { bg: 'rgba(250,204,21,0.2)', fg: '#fde68a', border: 'rgba(250,204,21,0.4)', dot: '#facc15' },
};
/** The four-colour wheel on a plain Wild card. */
function WildWheel({ size }) {
    return (_jsxs("svg", { width: size, height: size, viewBox: "0 0 34 34", style: { display: 'block', pointerEvents: 'none' }, "aria-hidden": "true", children: [_jsx("path", { d: "M17 17 L17 0 A17 17 0 0 1 34 17 Z", fill: "#ef4444" }), _jsx("path", { d: "M17 17 L34 17 A17 17 0 0 1 17 34 Z", fill: "#3b82f6" }), _jsx("path", { d: "M17 17 L17 34 A17 17 0 0 1 0 17 Z", fill: "#facc15" }), _jsx("path", { d: "M17 17 L0 17 A17 17 0 0 1 17 0 Z", fill: "#22c55e" }), _jsx("circle", { cx: 17, cy: 17, r: 16, fill: "none", stroke: "#0f172a", strokeWidth: 2 })] }));
}
/** One face-up UNO card. */
export function UnoCardFace({ card, dim, playable: canPlay }) {
    const isWild = card.value === 'wild' || card.value === 'wild4';
    const key = (isWild && card.color === null ? 'wild' : (card.color ?? 'wild'));
    const paint = FACE[key];
    const label = unoLabel(card);
    const id = `ugrad-${card.id.replace(/[^a-z0-9]/gi, '')}`;
    return (_jsxs("div", { className: `uno-card${dim ? ' dim' : ''}${canPlay ? ' playable' : ''}`, children: [_jsxs("svg", { className: "uno-card-bg", viewBox: "0 0 66 99", preserveAspectRatio: "none", "aria-hidden": "true", children: [_jsx("defs", { children: _jsxs("linearGradient", { id: id, x1: "0", y1: "0", x2: "1", y2: "1", children: [_jsx("stop", { offset: "0", stopColor: paint.from }), _jsx("stop", { offset: "1", stopColor: paint.to })] }) }), _jsx("rect", { width: 66, height: 99, fill: `url(#${id})`, rx: 2 }), !isWild && (_jsx("ellipse", { cx: 33, cy: 49.5, rx: 27, ry: 32.5, fill: "#ffffff", transform: "rotate(-28 33 49.5)" }))] }), _jsx("span", { className: "uno-card-corner tl", style: { color: '#fff' }, children: label }), _jsx("div", { className: "uno-card-center", children: card.value === 'wild' ? (_jsx(WildWheel, { size: 34 })) : (_jsx("span", { className: "uno-card-label", style: {
                        color: card.value === 'wild4' ? '#f43f5e' : paint.ink,
                        fontSize: card.value === 'wild4' ? '1.6rem' : '2rem',
                    }, children: label })) }), _jsx("span", { className: "uno-card-corner br", style: { color: '#fff' }, children: label })] }));
}
/** Card back face. */
function UnoCardBack({ compact }) {
    return (_jsxs("div", { className: `uno-card uno-card-back${compact ? ' compact' : ''}`, children: [_jsxs("svg", { className: "uno-card-bg", viewBox: "0 0 66 99", preserveAspectRatio: "none", "aria-hidden": "true", children: [_jsx("defs", { children: _jsxs("linearGradient", { id: "unoBack", x1: "0", y1: "0", x2: "1", y2: "1", children: [_jsx("stop", { offset: "0", stopColor: "#18181b" }), _jsx("stop", { offset: "1", stopColor: "#09090b" })] }) }), _jsx("rect", { width: 66, height: 99, fill: "url(#unoBack)", rx: 2 }), _jsx("ellipse", { cx: 33, cy: 49.5, rx: 27, ry: 30.5, fill: "#dc2626", stroke: "#facc15", strokeWidth: 2, transform: "rotate(-28 33 49.5)" })] }), !compact && _jsx("span", { className: "uno-card-back-text", children: "UNO" })] }));
}
/** One opponent seat (top or side). */
function OpponentChip({ name, count, isTurn, calledUno, showBacks, align = 'left' }) {
    const initials = (name.trim()[0] ?? '?').toUpperCase();
    return (_jsxs("div", { className: `uno-opp-chip${isTurn ? ' active' : ''}${align === 'right' ? ' right' : ''}`, children: [_jsx("div", { className: `uno-opp-avatar${isTurn ? ' active' : ''}`, children: initials }), _jsxs("div", { className: "uno-opp-info", children: [_jsxs("div", { className: "uno-opp-name-row", children: [_jsx("span", { className: "uno-opp-name", children: name }), calledUno && _jsx("span", { className: "uno-opp-uno-badge", children: "UNO!" })] }), showBacks ? (_jsxs("div", { className: "uno-opp-backs", children: [Array.from({ length: Math.min(count, 7) }, (_, i) => (_jsx("div", { className: "uno-opp-back-mini" }, i))), _jsx("span", { className: "uno-opp-count-pill", children: count })] })) : (_jsxs("span", { className: "uno-opp-count", children: [_jsx("strong", { children: count }), " cards"] }))] })] }));
}
export function UnoBoard({ room, meId, busy, isSpectating, onPlay, onDraw, onPass, onCallUno, onRematch }) {
    const uno = room.uno;
    const [wildFor, setWildFor] = useState(null);
    const [resultDismissed, setResultDismissed] = useState(false);
    const dirRingRef = useRef(null);
    const rafRef = useRef(0);
    useEffect(() => {
        if (uno.phase === 'play')
            setResultDismissed(false);
    }, [uno.phase]);
    // Spinning direction ring (CSS animation is simpler here — avoids RAF)
    // The direction prop changes: cancel and restart the CSS animation.
    const spinDir = uno.direction === 1 ? 'normal' : 'reverse';
    const nameOf = (id) => room.players?.find((p) => p.userId === id)?.name?.trim() || (id === meId ? 'You' : 'Player');
    const myTurn = uno.phase === 'play' && uno.turnId === meId;
    const playable = useMemo(() => new Set(uno.playable), [uno.playable]);
    const myCount = uno.counts[meId] ?? uno.hand.length;
    const iCalledUno = !!uno.calledUno[meId];
    const mustPass = myTurn && uno.youDrew && playable.size === 0;
    const shoutDue = uno.phase === 'play' && myCount <= 2 && !iCalledUno;
    const opponents = useMemo(() => {
        const ids = uno.playerIds;
        const mine = ids.indexOf(meId);
        const start = mine < 0 ? 0 : mine;
        const out = [];
        for (let i = 1; i < ids.length; i++) {
            const id = ids[(start + i) % ids.length];
            out.push({
                id,
                name: nameOf(id),
                count: uno.counts[id] ?? 0,
                isTurn: uno.turnId === id,
                uno: !!uno.calledUno[id],
            });
        }
        return out;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [uno.playerIds, uno.counts, uno.turnId, uno.calledUno, meId, room.players]);
    // Two players: opponent sits across. Three: left+right. Four: left+top+right.
    const [left, top, right] = useMemo(() => {
        if (opponents.length <= 1)
            return [null, opponents[0] ?? null, null];
        if (opponents.length === 2)
            return [opponents[0], null, opponents[1]];
        return [opponents[0], opponents[1], opponents[2]];
    }, [opponents]);
    const chip = COLOR_CHIP[uno.activeColor];
    const status = useMemo(() => {
        if (uno.phase === 'done') {
            return uno.winnerId === meId
                ? 'You won the round!'
                : `${nameOf(uno.winnerId ?? '')} won the round`;
        }
        if (!myTurn)
            return `${nameOf(uno.turnId)}'s turn`;
        if (mustPass)
            return 'Nothing to play — pass the turn';
        const face = uno.topCard ? ` or ${unoLabel(uno.topCard)}` : '';
        return `Your turn — match ${uno.activeColor.toUpperCase()}${face}`;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [uno.phase, uno.winnerId, uno.turnId, uno.activeColor, myTurn, mustPass, uno.topCard, meId]);
    function tapCard(card) {
        if (busy || !myTurn || !playable.has(card.id))
            return;
        if (card.value === 'wild' || card.value === 'wild4') {
            setWildFor(card.id);
            return;
        }
        onPlay(card.id);
    }
    // Cancel RAF on unmount
    useEffect(() => () => { cancelAnimationFrame(rafRef.current); }, []);
    const showResult = uno.phase === 'done' && !resultDismissed;
    return (_jsxs("div", { className: "uno-page", children: [_jsx("div", { className: "uno-header", children: _jsxs("div", { className: "uno-brand", children: [_jsx("div", { className: "uno-logo-outer", children: _jsx("div", { className: "uno-logo-inner", children: _jsx("span", { children: "UNO" }) }) }), _jsxs("div", { className: "uno-brand-text", children: [_jsx("span", { className: "uno-wordmark", children: "UNO ROYAL" }), _jsxs("span", { className: "uno-wordmark-sub", children: [uno.playerIds.length, " players \u00B7 Official rules"] })] })] }) }), _jsxs("div", { className: "uno-opp-arena", children: [top && (_jsx(OpponentChip, { name: top.name, count: top.count, isTurn: top.isTurn, calledUno: top.uno, showBacks: true })), (left || right) && (_jsxs("div", { className: "uno-side-row", children: [left
                                ? _jsx(OpponentChip, { name: left.name, count: left.count, isTurn: left.isTurn, calledUno: left.uno })
                                : _jsx("div", {}), right
                                ? _jsx(OpponentChip, { name: right.name, count: right.count, isTurn: right.isTurn, calledUno: right.uno, align: "right" })
                                : _jsx("div", {})] }))] }), _jsxs("div", { className: "uno-table", children: [_jsxs("div", { className: "uno-status-banner", children: [_jsx("span", { className: "uno-status-dot", style: { backgroundColor: chip.dot } }), _jsx("span", { className: "uno-status-text", children: status })] }), _jsxs("div", { className: "uno-felt-wrap", children: [_jsxs("div", { ref: dirRingRef, className: "uno-direction-ring", style: { animationDirection: spinDir }, "aria-hidden": "true", children: [_jsx("span", { className: "uno-dir-arrow", children: uno.direction === 1 ? '↻' : '↺' }), _jsx("span", { className: "uno-dir-arrow", children: uno.direction === 1 ? '↻' : '↺' })] }), _jsxs("div", { className: "uno-piles", children: [_jsxs("div", { className: "uno-pile", children: [_jsxs("button", { type: "button", className: `uno-pile-btn${(!myTurn || uno.youDrew || busy) ? ' dim' : ''}`, onClick: onDraw, disabled: !myTurn || uno.youDrew || busy, "aria-label": `Draw a card. ${uno.drawPileCount} cards left`, children: [_jsx(UnoCardBack, {}), _jsx("span", { className: "uno-deck-badge", children: uno.drawPileCount })] }), _jsx("span", { className: "uno-pile-label", children: "Draw Deck" })] }), _jsxs("div", { className: "uno-pile", children: [uno.topCard ? _jsx(UnoCardFace, { card: uno.topCard }) : _jsx("div", { className: "uno-empty-pile" }), _jsx("div", { className: "uno-color-label", style: { backgroundColor: chip.bg, borderColor: chip.border, color: chip.fg }, children: uno.activeColor.toUpperCase() })] })] })] }), _jsx("p", { className: "uno-coach-tip", children: myTurn
                            ? mustPass
                                ? "That card won't go either — tap Pass Turn."
                                : 'Glowing cards can be played. If none match, tap Draw Deck.'
                            : (uno.lastEvent ?? 'Waiting for the next player…') })] }), _jsxs("div", { className: "uno-footer", children: [_jsxs("div", { className: "uno-you-row", children: [_jsxs("div", { className: "uno-you-left", children: [_jsx("span", { className: `uno-turn-dot${myTurn ? ' live' : ''}` }), _jsx("strong", { className: "uno-you-name", children: "You" }), _jsxs("span", { className: "uno-you-count", children: ["(", _jsx("strong", { style: { color: '#fbbf24' }, children: myCount }), " cards)"] }), iCalledUno && _jsx("span", { className: "uno-called-pill", children: "UNO CALLED!" })] }), _jsxs("div", { className: "uno-you-actions", children: [mustPass && (_jsx("button", { type: "button", className: "uno-pass-btn", onClick: onPass, disabled: busy, "aria-label": "Pass the turn", children: "Pass Turn \u2192" })), !isSpectating && onCallUno && (_jsx("button", { type: "button", className: `uno-shout-btn${shoutDue ? ' pulse' : ''}${(myCount > 2 || iCalledUno) ? ' off' : ''}`, onClick: onCallUno, disabled: busy || myCount > 2 || iCalledUno || uno.phase !== 'play', "aria-label": "Shout UNO", children: "SHOUT UNO!" }))] })] }), _jsx("div", { className: "uno-hand", role: "list", "aria-label": "Your hand", children: uno.hand.length === 0 ? (_jsx("span", { className: "uno-hand-empty", children: "No cards left." })) : (uno.hand.map((card, i) => {
                            const isPlayable = myTurn && playable.has(card.id);
                            return (_jsx("button", { type: "button", role: "listitem", className: `uno-hand-card${i > 0 ? ' stacked' : ''}${isPlayable ? ' playable-lift' : ''}`, onClick: () => tapCard(card), disabled: busy || !isPlayable, "aria-label": `${card.color ?? 'wild'} ${unoLabel(card)}${isPlayable ? ', playable' : ''}`, "aria-pressed": false, children: _jsx(UnoCardFace, { card: card, dim: !isPlayable, playable: isPlayable }) }, card.id));
                        })) })] }), wildFor && (_jsx("div", { className: "uno-scrim", role: "dialog", "aria-modal": "true", "aria-label": "Choose active color", onClick: (e) => { if (e.target === e.currentTarget)
                    setWildFor(null); }, children: _jsxs("div", { className: "uno-color-picker-card", children: [_jsx("h2", { className: "uno-modal-title", children: "Choose Active Color" }), _jsx("p", { className: "uno-modal-sub", children: "Select the next color to be played" }), _jsx("div", { className: "uno-color-grid", children: UNO_COLORS.map((color) => (_jsx("button", { type: "button", className: "uno-color-btn", style: { background: FACE[color].from }, onClick: () => {
                                    const id = wildFor;
                                    setWildFor(null);
                                    if (id)
                                        onPlay(id, color);
                                }, "aria-label": `Choose ${color}`, children: color.toUpperCase() }, color))) }), _jsx("button", { type: "button", className: "uno-ghost-btn", onClick: () => setWildFor(null), children: "Cancel" })] }) })), showResult && (_jsx("div", { className: "uno-scrim", role: "dialog", "aria-modal": "true", "aria-label": "Round result", children: _jsxs("div", { className: "uno-result-card", children: [_jsx("div", { className: "uno-trophy-badge", children: "\uD83C\uDFC6" }), _jsx("h2", { className: "uno-result-title", children: uno.winnerId === meId
                                ? 'You won'
                                : uno.winnerId
                                    ? uno.playerIds.includes(meId) ? 'You lost' : `${nameOf(uno.winnerId)} won`
                                    : 'Draw' }), _jsx("p", { className: "uno-modal-sub", children: uno.endReason === 'forfeit'
                                ? 'Everyone else left the table.'
                                : uno.winnerId === meId
                                    ? 'You emptied your hand first.'
                                    : uno.winnerId
                                        ? 'They emptied their hand first.'
                                        : 'The round ended without a winner.' }), !isSpectating && onRematch && (_jsx("button", { type: "button", className: "btn btn-primary", onClick: onRematch, disabled: busy, style: { width: '100%', marginTop: 8 }, children: "Play again" })), _jsx("button", { type: "button", className: "uno-ghost-btn", onClick: () => setResultDismissed(true), style: { marginTop: 8 }, children: "Close" })] }) }))] }));
}
