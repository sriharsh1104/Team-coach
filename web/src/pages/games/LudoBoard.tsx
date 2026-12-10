import { useEffect, useMemo, useState } from 'react';
import { LudoColor, RoomView } from '../../api/games';

/**
 * Ludo board — web port of mobile's LudoBoard.tsx (2D SVG path only; no 3D
 * view on web, same policy as Chess). Board geometry (track layout, home
 * columns, base slots) is copied verbatim — it's pure data, no RN dependency.
 */

const COLOR_HEX: Record<LudoColor, string> = {
  red: '#f43f5e',
  green: '#22c55e',
  yellow: '#facc15',
  blue: '#0ea5e9',
};
const COLOR_DEEP: Record<LudoColor, string> = {
  red: '#be123c',
  green: '#15803d',
  yellow: '#ca8a04',
  blue: '#0369a1',
};
const COLOR_LABEL: Record<LudoColor, string> = {
  red: '#fb7185',
  green: '#34d399',
  yellow: '#fcd34d',
  blue: '#38bdf8',
};

const START: Record<LudoColor, number> = { red: 0, green: 13, yellow: 26, blue: 39 };
const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
const HOME_STEP = 57;

function buildTrack(): Array<[number, number]> {
  const t: Array<[number, number]> = [];
  for (let x = 1; x <= 5; x++) t.push([x, 6]);
  for (let y = 5; y >= 0; y--) t.push([6, y]);
  t.push([7, 0]);
  for (let y = 0; y <= 5; y++) t.push([8, y]);
  for (let x = 9; x <= 14; x++) t.push([x, 6]);
  t.push([14, 7]);
  for (let x = 14; x >= 9; x--) t.push([x, 8]);
  for (let y = 9; y <= 14; y++) t.push([8, y]);
  t.push([7, 14]);
  for (let y = 14; y >= 9; y--) t.push([6, y]);
  for (let x = 5; x >= 0; x--) t.push([x, 8]);
  t.push([0, 7]);
  t.push([0, 6]);
  return t;
}
const TRACK = buildTrack();
if (TRACK.length !== 52) throw new Error(`Ludo track must have 52 squares, has ${TRACK.length}`);

const HOME_COL: Record<LudoColor, Array<[number, number]>> = {
  red: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7], [6, 7]],
  green: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5], [7, 6]],
  yellow: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7], [8, 7]],
  blue: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9], [7, 8]],
};
const HOME_SEAT: Record<LudoColor, [number, number]> = {
  red: [6.8, 7.5],
  green: [7.5, 6.8],
  yellow: [8.2, 7.5],
  blue: [7.5, 8.2],
};
const BASE_ORIGIN: Record<LudoColor, [number, number]> = {
  red: [0, 0],
  green: [9, 0],
  yellow: [9, 9],
  blue: [0, 9],
};
const BASE_SLOTS: Array<[number, number]> = [[2, 2], [4, 2], [2, 4], [4, 4]];

function cellFor(color: LudoColor, step: number, tokenIndex: number): [number, number] {
  if (step < 0) {
    const [bx, by] = BASE_ORIGIN[color];
    const [sx, sy] = BASE_SLOTS[tokenIndex];
    return [bx + sx, by + sy];
  }
  if (step <= 50) {
    const [x, y] = TRACK[(START[color] + step) % 52];
    return [x + 0.5, y + 0.5];
  }
  if (step <= 56) {
    const [x, y] = HOME_COL[color][step - 51];
    return [x + 0.5, y + 0.5];
  }
  return HOME_SEAT[color];
}

function star(cx: number, cy: number, outer: number, inner: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    pts.push(`${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`);
  }
  return pts.join(' ');
}

const SIZE = 420;
const CELL = SIZE / 15;

type Props = {
  room: RoomView;
  meId: string;
  busy: boolean;
  isSpectating: boolean;
  onRoll: () => void;
  onMove: (tokenIndex: number) => void;
  onRematch: () => void;
};

export function LudoBoard({ room, meId, busy, isSpectating, onRoll, onMove, onRematch }: Props) {
  const st = room.ludo!;
  const current = st.turnOrder[st.turnIndex];
  const myTurn = current === meId && st.phase !== 'done';
  const myColor = st.colors[meId];
  const nameOf = (id: string) => room.players.find((p) => p.userId === id)?.name ?? '…';

  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!room.deadline || st.phase === 'done') return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [room.deadline, st.phase]);
  const secondsLeft = room.deadline ? Math.max(0, Math.ceil((room.deadline - now) / 1000)) : null;

  const tokens = useMemo(() => {
    const out: Array<{
      userId: string;
      color: LudoColor;
      index: number;
      x: number;
      y: number;
      movable: boolean;
    }> = [];
    for (const uid of st.turnOrder) {
      const color = st.colors[uid];
      st.tokens[uid].forEach((step, i) => {
        const [cx, cy] = cellFor(color, step, i);
        out.push({
          userId: uid,
          color,
          index: i,
          x: cx * CELL,
          y: cy * CELL,
          movable: myTurn && uid === meId && st.phase === 'move' && st.movable.includes(i),
        });
      });
    }
    const groups = new Map<string, typeof out>();
    for (const t of out) {
      const k = `${Math.round(t.x)}:${Math.round(t.y)}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(t);
    }
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      const off = CELL * 0.18;
      g.forEach((t, i) => {
        t.x += ((i % 2) - 0.5) * off * 2;
        t.y += (Math.floor(i / 2) - 0.5) * off * 2;
      });
    }
    return out;
  }, [st, myTurn, meId]);

  const canRoll = myTurn && st.phase === 'roll' && !busy;
  const currentColor = st.colors[current];

  const status = st.winnerId
    ? st.winnerId === meId
      ? '🏆 You won!'
      : `${nameOf(st.winnerId)} won the game`
    : myTurn
      ? st.phase === 'roll'
        ? 'Your turn — roll (1 or 6 leaves base)'
        : 'Tap a highlighted token to move'
      : `${nameOf(current)}'s turn`;

  const footerHint =
    st.phase === 'done'
      ? 'Match over'
      : myTurn
        ? st.phase === 'roll'
          ? 'Tap Roll Dice (6 opens a token!)'
          : 'Choose a glowing token'
        : `Waiting on ${nameOf(current)}`;

  const seats = st.turnOrder;

  return (
    <div className="ludo-page">
      <div className="ludo-seats">
        {seats.map((uid) => (
          <div
            key={uid}
            className={`ludo-seat${uid === current && st.phase !== 'done' ? ' active' : ''}`}
            style={uid === current && st.phase !== 'done' ? { borderColor: COLOR_HEX[st.colors[uid]] } : undefined}
          >
            <span className="ludo-seat-dot" style={{ backgroundColor: COLOR_HEX[st.colors[uid]] }} />
            <div className="ludo-seat-main">
              <strong style={{ color: COLOR_LABEL[st.colors[uid]] }}>
                {uid === meId ? 'You' : nameOf(uid)}
              </strong>
              <span>{st.tokens[uid].filter((s) => s === HOME_STEP).length}/4</span>
            </div>
            <span className="ludo-seat-badge">
              {uid === meId ? 'YOU' : uid === current && st.phase !== 'done' ? 'TURN' : ''}
            </span>
          </div>
        ))}
      </div>

      <div className="ludo-status-pill">
        <span className="ludo-status-dot" style={{ backgroundColor: COLOR_HEX[currentColor] }} />
        {status}
      </div>

      <div className="ludo-board-wrap">
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
          <BoardSvg colorsInPlay={new Set(Object.values(st.colors))} />
          {tokens.map((t) => (
            <g key={`${t.userId}-${t.index}`}>
              {t.movable ? (
                <circle
                  cx={t.x}
                  cy={t.y}
                  r={CELL * 0.52}
                  fill="none"
                  stroke="#facc15"
                  strokeWidth={2.4}
                  opacity={0.95}
                />
              ) : null}
              <circle cx={t.x} cy={t.y} r={CELL * 0.36} fill={COLOR_HEX[t.color]} stroke="#0f172a" strokeWidth={1.4} />
              <circle cx={t.x - CELL * 0.1} cy={t.y - CELL * 0.1} r={CELL * 0.1} fill="rgba(255,255,255,0.6)" />
            </g>
          ))}
        </svg>
        {tokens
          .filter((t) => t.movable)
          .map((t) => (
            <button
              type="button"
              key={`tap-${t.index}`}
              className="ludo-token-hit"
              onClick={() => onMove(t.index)}
              disabled={busy}
              aria-label={`Move token ${t.index + 1}`}
              style={{
                left: t.x - CELL * 0.7,
                top: t.y - CELL * 0.7,
                width: CELL * 1.4,
                height: CELL * 1.4,
                borderRadius: CELL * 0.7,
              }}
            />
          ))}

        {st.phase === 'done' ? (
          <div className="chess-result-overlay">
            <div className="chess-result-card">
              <p className="chess-result-trophy">🏆</p>
              <h2>{st.winnerId === meId ? 'You won' : st.winnerId ? 'You lost' : 'Game over'}</h2>
              {!isSpectating ? (
                <button type="button" className="btn btn-primary" onClick={onRematch} disabled={busy}>
                  Play again
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      <div className="ludo-footer">
        <div className="ludo-footer-text">
          <strong>
            {st.phase === 'done' ? 'Game Over' : myTurn ? 'Your Turn' : `${nameOf(current)}'s Turn`}
          </strong>
          <span>
            {footerHint}
            {secondsLeft != null && st.phase !== 'done' ? ` · ${secondsLeft}s` : ''}
          </span>
          {st.lastEvent ? <span className="ludo-footer-event">{st.lastEvent}</span> : null}
        </div>

        <button
          type="button"
          className="ludo-roll-btn"
          style={{ backgroundColor: myColor ? COLOR_HEX[myColor] : COLOR_HEX.red, opacity: canRoll ? 1 : 0.45 }}
          disabled={!canRoll}
          onClick={onRoll}
          aria-label={st.dice ? `Dice showing ${st.dice}` : 'Roll dice'}
        >
          <span className="ludo-dice-face">{st.dice != null ? st.dice : '🎲'}</span>
          <span>{st.dice != null ? `ROLLED ${st.dice}` : 'ROLL DICE'}</span>
        </button>
      </div>
    </div>
  );
}

function BoardSvg({ colorsInPlay }: { colorsInPlay: Set<LudoColor> }) {
  const s = CELL;
  const base = (color: LudoColor) => {
    const [x, y] = BASE_ORIGIN[color];
    const dim = !colorsInPlay.has(color);
    const gid = `base${color}`;
    return (
      <g key={color} opacity={dim ? 0.35 : 1}>
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={COLOR_HEX[color]} />
            <stop offset="1" stopColor={COLOR_DEEP[color]} />
          </linearGradient>
        </defs>
        <rect x={x * s} y={y * s} width={6 * s} height={6 * s} fill={`url(#${gid})`} />
        <rect x={(x + 1) * s} y={(y + 1) * s} width={4 * s} height={4 * s} rx={s * 0.4} fill="#fffbeb" />
        {BASE_SLOTS.map(([sx, sy], i) => (
          <circle key={i} cx={(x + sx) * s} cy={(y + sy) * s} r={s * 0.42} fill="none" stroke={COLOR_HEX[color]} strokeWidth={2} />
        ))}
      </g>
    );
  };
  const trackCells = TRACK.map(([x, y], i) => {
    const startColor = (Object.keys(START) as LudoColor[]).find((c) => START[c] === i);
    const fill = startColor ? COLOR_HEX[startColor] : '#fef3c7';
    return (
      <g key={`t${i}`}>
        <rect x={x * s} y={y * s} width={s} height={s} fill={fill} stroke="rgba(15,23,42,0.18)" strokeWidth={0.6} />
        {SAFE.has(i) && !startColor ? (
          <polygon points={star(x * s + s / 2, y * s + s / 2, s * 0.34, s * 0.15)} fill="#d97706" opacity={0.75} />
        ) : null}
      </g>
    );
  });
  const homeCols = (Object.keys(HOME_COL) as LudoColor[]).flatMap((color) =>
    HOME_COL[color].slice(0, 5).map(([x, y], i) => (
      <rect
        key={`${color}h${i}`}
        x={x * s}
        y={y * s}
        width={s}
        height={s}
        fill={COLOR_HEX[color]}
        stroke="rgba(15,23,42,0.18)"
        strokeWidth={0.6}
      />
    )),
  );
  return (
    <g>
      <rect x={0} y={0} width={15 * s} height={15 * s} fill="#fffbeb" rx={s * 0.35} />
      {(['red', 'green', 'yellow', 'blue'] as LudoColor[]).map(base)}
      {trackCells}
      {homeCols}
      <polygon points={`${6 * s},${6 * s} ${9 * s},${6 * s} ${7.5 * s},${7.5 * s}`} fill={COLOR_HEX.green} />
      <polygon points={`${9 * s},${6 * s} ${9 * s},${9 * s} ${7.5 * s},${7.5 * s}`} fill={COLOR_HEX.yellow} />
      <polygon points={`${9 * s},${9 * s} ${6 * s},${9 * s} ${7.5 * s},${7.5 * s}`} fill={COLOR_HEX.blue} />
      <polygon points={`${6 * s},${9 * s} ${6 * s},${6 * s} ${7.5 * s},${7.5 * s}`} fill={COLOR_HEX.red} />
      <line x1={6 * s} y1={6 * s} x2={9 * s} y2={9 * s} stroke="#fff" strokeWidth={1} />
      <line x1={9 * s} y1={6 * s} x2={6 * s} y2={9 * s} stroke="#fff" strokeWidth={1} />
    </g>
  );
}
