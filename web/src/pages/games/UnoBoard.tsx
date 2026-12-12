/**
 * UNO board — web port of mobile's UnoBoard.tsx.
 *
 * Opponents around the top/sides, your hand fans along the bottom.
 * Playable cards lift and glow; wilds open a colour picker; a spinning
 * direction ring shows whether play is clockwise or counter-clockwise.
 * CSS 3D tilt on card hover, `prefers-reduced-motion` skips transitions.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  RoomView,
  UNO_COLORS,
  UnoCard,
  UnoColor,
  UnoPublicState,
  unoLabel,
} from '../../api/games';

type Props = {
  room: RoomView;
  meId: string;
  busy: boolean;
  isSpectating: boolean;
  onPlay: (cardId: string, color?: UnoColor) => void;
  onDraw: () => void;
  onPass: () => void;
  onCallUno?: () => void;
  onRematch?: () => void;
};

/** Face gradient palette — mirrors the mobile FACE map. */
const FACE: Record<UnoColor | 'wild', { from: string; to: string; ink: string }> = {
  red:    { from: '#ef4444', to: '#b91c1c', ink: '#dc2626' },
  blue:   { from: '#3b82f6', to: '#1d4ed8', ink: '#2563eb' },
  green:  { from: '#22c55e', to: '#15803d', ink: '#16a34a' },
  yellow: { from: '#facc15', to: '#ca8a04', ink: '#ca8a04' },
  wild:   { from: '#1e293b', to: '#090d16', ink: '#f8fafc' },
};

/** Colour chip styles for the active-colour banner. */
const COLOR_CHIP: Record<UnoColor, { bg: string; fg: string; border: string; dot: string }> = {
  red:    { bg: 'rgba(239,68,68,0.2)',   fg: '#fca5a5', border: 'rgba(239,68,68,0.4)',   dot: '#ef4444' },
  blue:   { bg: 'rgba(59,130,246,0.2)',  fg: '#93c5fd', border: 'rgba(59,130,246,0.4)',  dot: '#3b82f6' },
  green:  { bg: 'rgba(16,185,129,0.2)',  fg: '#6ee7b7', border: 'rgba(16,185,129,0.4)',  dot: '#22c55e' },
  yellow: { bg: 'rgba(250,204,21,0.2)',  fg: '#fde68a', border: 'rgba(250,204,21,0.4)',  dot: '#facc15' },
};

/** The four-colour wheel on a plain Wild card. */
function WildWheel({ size }: { size: number }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 34 34"
      style={{ display: 'block', pointerEvents: 'none' }}
      aria-hidden="true"
    >
      <path d="M17 17 L17 0 A17 17 0 0 1 34 17 Z" fill="#ef4444" />
      <path d="M17 17 L34 17 A17 17 0 0 1 17 34 Z" fill="#3b82f6" />
      <path d="M17 17 L17 34 A17 17 0 0 1 0 17 Z" fill="#facc15" />
      <path d="M17 17 L0 17 A17 17 0 0 1 17 0 Z" fill="#22c55e" />
      <circle cx={17} cy={17} r={16} fill="none" stroke="#0f172a" strokeWidth={2} />
    </svg>
  );
}

/** One face-up UNO card. */
export function UnoCardFace({ card, dim, playable: canPlay }: {
  card: UnoCard;
  dim?: boolean;
  playable?: boolean;
}) {
  const isWild = card.value === 'wild' || card.value === 'wild4';
  const key = (isWild && card.color === null ? 'wild' : (card.color ?? 'wild')) as UnoColor | 'wild';
  const paint = FACE[key];
  const label = unoLabel(card);
  const id = `ugrad-${card.id.replace(/[^a-z0-9]/gi, '')}`;

  return (
    <div className={`uno-card${dim ? ' dim' : ''}${canPlay ? ' playable' : ''}`}>
      <svg
        className="uno-card-bg"
        viewBox="0 0 66 99"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={paint.from} />
            <stop offset="1" stopColor={paint.to} />
          </linearGradient>
        </defs>
        <rect width={66} height={99} fill={`url(#${id})`} rx={2} />
        {/* Classic tilted white oval — wilds keep the dark ground bare */}
        {!isWild && (
          <ellipse
            cx={33} cy={49.5}
            rx={27} ry={32.5}
            fill="#ffffff"
            transform="rotate(-28 33 49.5)"
          />
        )}
      </svg>

      <span className="uno-card-corner tl" style={{ color: '#fff' }}>{label}</span>

      <div className="uno-card-center">
        {card.value === 'wild' ? (
          <WildWheel size={34} />
        ) : (
          <span
            className="uno-card-label"
            style={{
              color: card.value === 'wild4' ? '#f43f5e' : paint.ink,
              fontSize: card.value === 'wild4' ? '1.6rem' : '2rem',
            }}
          >
            {label}
          </span>
        )}
      </div>

      <span className="uno-card-corner br" style={{ color: '#fff' }}>{label}</span>
    </div>
  );
}

/** Card back face. */
function UnoCardBack({ compact }: { compact?: boolean }) {
  return (
    <div className={`uno-card uno-card-back${compact ? ' compact' : ''}`}>
      <svg
        className="uno-card-bg"
        viewBox="0 0 66 99"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="unoBack" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#18181b" />
            <stop offset="1" stopColor="#09090b" />
          </linearGradient>
        </defs>
        <rect width={66} height={99} fill="url(#unoBack)" rx={2} />
        <ellipse cx={33} cy={49.5} rx={27} ry={30.5}
          fill="#dc2626" stroke="#facc15" strokeWidth={2}
          transform="rotate(-28 33 49.5)" />
      </svg>
      {!compact && <span className="uno-card-back-text">UNO</span>}
    </div>
  );
}

/** One opponent seat (top or side). */
function OpponentChip({ name, count, isTurn, calledUno, showBacks, align = 'left' }: {
  name: string;
  count: number;
  isTurn: boolean;
  calledUno: boolean;
  showBacks?: boolean;
  align?: 'left' | 'right';
}) {
  const initials = (name.trim()[0] ?? '?').toUpperCase();
  return (
    <div className={`uno-opp-chip${isTurn ? ' active' : ''}${align === 'right' ? ' right' : ''}`}>
      <div className={`uno-opp-avatar${isTurn ? ' active' : ''}`}>{initials}</div>
      <div className="uno-opp-info">
        <div className="uno-opp-name-row">
          <span className="uno-opp-name">{name}</span>
          {calledUno && <span className="uno-opp-uno-badge">UNO!</span>}
        </div>
        {showBacks ? (
          <div className="uno-opp-backs">
            {Array.from({ length: Math.min(count, 7) }, (_, i) => (
              <div key={i} className="uno-opp-back-mini" />
            ))}
            <span className="uno-opp-count-pill">{count}</span>
          </div>
        ) : (
          <span className="uno-opp-count"><strong>{count}</strong> cards</span>
        )}
      </div>
    </div>
  );
}

export function UnoBoard({ room, meId, busy, isSpectating, onPlay, onDraw, onPass, onCallUno, onRematch }: Props) {
  const uno = room.uno as UnoPublicState;
  const [wildFor, setWildFor] = useState<string | null>(null);
  const [resultDismissed, setResultDismissed] = useState(false);
  const dirRingRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef(0);

  useEffect(() => {
    if (uno.phase === 'play') setResultDismissed(false);
  }, [uno.phase]);

  // Spinning direction ring (CSS animation is simpler here — avoids RAF)
  // The direction prop changes: cancel and restart the CSS animation.
  const spinDir = uno.direction === 1 ? 'normal' : 'reverse';

  const nameOf = (id: string) =>
    room.players?.find((p) => p.userId === id)?.name?.trim() || (id === meId ? 'You' : 'Player');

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
    const out: { id: string; name: string; count: number; isTurn: boolean; uno: boolean }[] = [];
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
    if (opponents.length <= 1) return [null, opponents[0] ?? null, null];
    if (opponents.length === 2) return [opponents[0], null, opponents[1]];
    return [opponents[0], opponents[1], opponents[2]];
  }, [opponents]);

  const chip = COLOR_CHIP[uno.activeColor];

  const status = useMemo(() => {
    if (uno.phase === 'done') {
      return uno.winnerId === meId
        ? 'You won the round!'
        : `${nameOf(uno.winnerId ?? '')} won the round`;
    }
    if (!myTurn) return `${nameOf(uno.turnId)}'s turn`;
    if (mustPass) return 'Nothing to play — pass the turn';
    const face = uno.topCard ? ` or ${unoLabel(uno.topCard)}` : '';
    return `Your turn — match ${uno.activeColor.toUpperCase()}${face}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uno.phase, uno.winnerId, uno.turnId, uno.activeColor, myTurn, mustPass, uno.topCard, meId]);

  function tapCard(card: UnoCard) {
    if (busy || !myTurn || !playable.has(card.id)) return;
    if (card.value === 'wild' || card.value === 'wild4') {
      setWildFor(card.id);
      return;
    }
    onPlay(card.id);
  }

  // Cancel RAF on unmount
  useEffect(() => () => { cancelAnimationFrame(rafRef.current); }, []);

  const showResult = uno.phase === 'done' && !resultDismissed;

  return (
    <div className="uno-page">
      {/* ── Header ───────────────────────────────────────────────── */}
      <div className="uno-header">
        <div className="uno-brand">
          <div className="uno-logo-outer">
            <div className="uno-logo-inner"><span>UNO</span></div>
          </div>
          <div className="uno-brand-text">
            <span className="uno-wordmark">UNO ROYAL</span>
            <span className="uno-wordmark-sub">{uno.playerIds.length} players · Official rules</span>
          </div>
        </div>
      </div>

      {/* ── Opponents ────────────────────────────────────────────── */}
      <div className="uno-opp-arena">
        {top && (
          <OpponentChip
            name={top.name} count={top.count}
            isTurn={top.isTurn} calledUno={top.uno} showBacks
          />
        )}
        {(left || right) && (
          <div className="uno-side-row">
            {left
              ? <OpponentChip name={left.name} count={left.count} isTurn={left.isTurn} calledUno={left.uno} />
              : <div />}
            {right
              ? <OpponentChip name={right.name} count={right.count} isTurn={right.isTurn} calledUno={right.uno} align="right" />
              : <div />}
          </div>
        )}
      </div>

      {/* ── Table ────────────────────────────────────────────────── */}
      <div className="uno-table">
        {/* Status pill */}
        <div className="uno-status-banner">
          <span className="uno-status-dot" style={{ backgroundColor: chip.dot }} />
          <span className="uno-status-text">{status}</span>
        </div>

        {/* Felt area: direction ring + piles */}
        <div className="uno-felt-wrap">
          <div
            ref={dirRingRef}
            className="uno-direction-ring"
            style={{ animationDirection: spinDir }}
            aria-hidden="true"
          >
            <span className="uno-dir-arrow">{uno.direction === 1 ? '↻' : '↺'}</span>
            <span className="uno-dir-arrow">{uno.direction === 1 ? '↻' : '↺'}</span>
          </div>

          <div className="uno-piles">
            {/* Draw pile */}
            <div className="uno-pile">
              <button
                type="button"
                className={`uno-pile-btn${(!myTurn || uno.youDrew || busy) ? ' dim' : ''}`}
                onClick={onDraw}
                disabled={!myTurn || uno.youDrew || busy}
                aria-label={`Draw a card. ${uno.drawPileCount} cards left`}
              >
                <UnoCardBack />
                <span className="uno-deck-badge">{uno.drawPileCount}</span>
              </button>
              <span className="uno-pile-label">Draw Deck</span>
            </div>

            {/* Discard pile */}
            <div className="uno-pile">
              {uno.topCard ? <UnoCardFace card={uno.topCard} /> : <div className="uno-empty-pile" />}
              <div
                className="uno-color-label"
                style={{ backgroundColor: chip.bg, borderColor: chip.border, color: chip.fg }}
              >
                {uno.activeColor.toUpperCase()}
              </div>
            </div>
          </div>
        </div>

        <p className="uno-coach-tip">
          {myTurn
            ? mustPass
              ? "That card won't go either — tap Pass Turn."
              : 'Glowing cards can be played. If none match, tap Draw Deck.'
            : (uno.lastEvent ?? 'Waiting for the next player…')}
        </p>
      </div>

      {/* ── Your seat ────────────────────────────────────────────── */}
      <div className="uno-footer">
        <div className="uno-you-row">
          <div className="uno-you-left">
            <span className={`uno-turn-dot${myTurn ? ' live' : ''}`} />
            <strong className="uno-you-name">You</strong>
            <span className="uno-you-count">
              (<strong style={{ color: '#fbbf24' }}>{myCount}</strong> cards)
            </span>
            {iCalledUno && <span className="uno-called-pill">UNO CALLED!</span>}
          </div>

          <div className="uno-you-actions">
            {mustPass && (
              <button
                type="button"
                className="uno-pass-btn"
                onClick={onPass}
                disabled={busy}
                aria-label="Pass the turn"
              >
                Pass Turn →
              </button>
            )}
            {!isSpectating && onCallUno && (
              <button
                type="button"
                className={`uno-shout-btn${shoutDue ? ' pulse' : ''}${(myCount > 2 || iCalledUno) ? ' off' : ''}`}
                onClick={onCallUno}
                disabled={busy || myCount > 2 || iCalledUno || uno.phase !== 'play'}
                aria-label="Shout UNO"
              >
                SHOUT UNO!
              </button>
            )}
          </div>
        </div>

        {/* Hand */}
        <div className="uno-hand" role="list" aria-label="Your hand">
          {uno.hand.length === 0 ? (
            <span className="uno-hand-empty">No cards left.</span>
          ) : (
            uno.hand.map((card, i) => {
              const isPlayable = myTurn && playable.has(card.id);
              return (
                <button
                  type="button"
                  key={card.id}
                  role="listitem"
                  className={`uno-hand-card${i > 0 ? ' stacked' : ''}${isPlayable ? ' playable-lift' : ''}`}
                  onClick={() => tapCard(card)}
                  disabled={busy || !isPlayable}
                  aria-label={`${card.color ?? 'wild'} ${unoLabel(card)}${isPlayable ? ', playable' : ''}`}
                  aria-pressed={false}
                >
                  <UnoCardFace card={card} dim={!isPlayable} playable={isPlayable} />
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* ── Wild colour picker ─────────────────────────────────── */}
      {wildFor && (
        <div
          className="uno-scrim"
          role="dialog"
          aria-modal="true"
          aria-label="Choose active color"
          onClick={(e) => { if (e.target === e.currentTarget) setWildFor(null); }}
        >
          <div className="uno-color-picker-card">
            <h2 className="uno-modal-title">Choose Active Color</h2>
            <p className="uno-modal-sub">Select the next color to be played</p>
            <div className="uno-color-grid">
              {UNO_COLORS.map((color) => (
                <button
                  type="button"
                  key={color}
                  className="uno-color-btn"
                  style={{ background: FACE[color].from }}
                  onClick={() => {
                    const id = wildFor;
                    setWildFor(null);
                    if (id) onPlay(id, color);
                  }}
                  aria-label={`Choose ${color}`}
                >
                  {color.toUpperCase()}
                </button>
              ))}
            </div>
            <button type="button" className="uno-ghost-btn" onClick={() => setWildFor(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* ── Result overlay ─────────────────────────────────────── */}
      {showResult && (
        <div
          className="uno-scrim"
          role="dialog"
          aria-modal="true"
          aria-label="Round result"
        >
          <div className="uno-result-card">
            <div className="uno-trophy-badge">🏆</div>
            <h2 className="uno-result-title">
              {uno.winnerId === meId
                ? 'You won'
                : uno.winnerId
                  ? uno.playerIds.includes(meId) ? 'You lost' : `${nameOf(uno.winnerId)} won`
                  : 'Draw'}
            </h2>
            <p className="uno-modal-sub">
              {uno.endReason === 'forfeit'
                ? 'Everyone else left the table.'
                : uno.winnerId === meId
                  ? 'You emptied your hand first.'
                  : uno.winnerId
                    ? 'They emptied their hand first.'
                    : 'The round ended without a winner.'}
            </p>
            {!isSpectating && onRematch && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={onRematch}
                disabled={busy}
                style={{ width: '100%', marginTop: 8 }}
              >
                Play again
              </button>
            )}
            <button
              type="button"
              className="uno-ghost-btn"
              onClick={() => setResultDismissed(true)}
              style={{ marginTop: 8 }}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
