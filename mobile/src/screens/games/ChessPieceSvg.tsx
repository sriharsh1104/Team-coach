import React from 'react';
import Svg, { Defs, G, LinearGradient, Path, Stop } from 'react-native-svg';
import { ChessPieceType } from '../../api/games';

/**
 * The Cburnett chess set, drawn as shaded vectors instead of Unicode glyphs.
 *
 * Uses subtle ivory-marble and charcoal-obsidian linear gradients so pieces
 * carry sculptural depth on both light and dark squares while staying crisp at
 * any board size.
 */

const SLATE = '#1e293b';
const LIGHT_GRAD = 'url(#chessWhiteMarble)';
const DARK_GRAD = 'url(#chessBlackMarble)';
const EDGE = '#cbd5e1';
const ACCENT = '#f8fafc';

function WhitePawn() {
  return (
    <Path
      d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z"
      fill={LIGHT_GRAD}
      stroke={SLATE}
      strokeWidth={2}
      strokeLinecap="round"
    />
  );
}

function WhiteRook() {
  return (
    <G fill={LIGHT_GRAD} stroke={SLATE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5" />
      <Path d="M34 14l-3 3H14l-3-3" />
      <Path d="M31 17v12.5H14V17" />
      <Path d="M31 29.5l1.5 2.5h-20l1.5-2.5" />
      <Path d="M11 14h23" fill="none" strokeLinejoin="miter" />
    </G>
  );
}

function WhiteKnight() {
  return (
    <G fill="none" stroke={SLATE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" fill={LIGHT_GRAD} />
      <Path
        d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3"
        fill={LIGHT_GRAD}
      />
      <Path d="M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0z" fill={SLATE} />
      <Path d="M14.933 15.75a.5 1.5 30 1 1-.866-.5.5 1.5 30 1 1 .866.5z" fill={SLATE} />
    </G>
  );
}

function WhiteBishop() {
  return (
    <G fill="none" stroke={SLATE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <G fill={LIGHT_GRAD} strokeLinecap="butt">
        <Path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2z" />
        <Path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z" />
        <Path d="M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0z" />
      </G>
      <Path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" strokeLinejoin="miter" />
    </G>
  );
}

function WhiteQueen() {
  return (
    <G fill={LIGHT_GRAD} stroke={SLATE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M8 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM24.5 7.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM41 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM16 8.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM33 9a2 2 0 1 1-4 0 2 2 0 1 1 4 0z" />
      <Path
        d="M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V11l-5.5 13.5-3-15-3 15-5.5-14V25L7 14l2 12z"
        strokeLinecap="butt"
      />
      <Path
        d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"
        strokeLinecap="butt"
      />
      <Path d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0" fill="none" />
    </G>
  );
}

function WhiteKing() {
  return (
    <G fill="none" stroke={SLATE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M22.5 11.63V6M20 8h5" strokeLinejoin="miter" />
      <Path
        d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5"
        fill={LIGHT_GRAD}
        strokeLinecap="butt"
        strokeLinejoin="miter"
      />
      <Path
        d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z"
        fill={LIGHT_GRAD}
      />
      <Path d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0" />
    </G>
  );
}

function BlackPawn() {
  return (
    <Path
      d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z"
      fill={DARK_GRAD}
      stroke={EDGE}
      strokeWidth={1.6}
      strokeLinecap="round"
    />
  );
}

function BlackRook() {
  return (
    <G fill={DARK_GRAD} stroke={EDGE} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <Path
        d="M9 39h27v-3H9v3zM12.5 32l1.5-2.5h17l1.5 2.5h-20zM12 36v-4h21v4H12z"
        strokeLinecap="butt"
      />
      <Path d="M14 29.5v-13h17v13H14z" strokeLinecap="butt" strokeLinejoin="miter" />
      <Path d="M14 16.5L11 14h23l-3 2.5H14zM11 14V9h4v2h5V9h5v2h5V9h4v5H11z" strokeLinecap="butt" />
      <Path
        d="M12 35.5h21M13 31.5h19M14 29.5h17M14 16.5h17M11 14h23"
        fill="none"
        stroke="#94a3b8"
        strokeWidth={1}
        strokeLinejoin="miter"
      />
    </G>
  );
}

function BlackKnight() {
  return (
    <G fill="none" stroke={EDGE} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" fill={DARK_GRAD} />
      <Path
        d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3"
        fill={DARK_GRAD}
      />
      <Path d="M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0z" fill={ACCENT} stroke={ACCENT} />
      <Path
        d="M14.933 15.75a.5 1.5 30 1 1-.866-.5.5 1.5 30 1 1 .866.5z"
        fill={ACCENT}
        stroke={ACCENT}
      />
    </G>
  );
}

function BlackBishop() {
  return (
    <G fill="none" stroke={EDGE} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <G fill={DARK_GRAD} strokeLinecap="butt">
        <Path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2z" />
        <Path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z" />
        <Path d="M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0z" />
      </G>
      <Path
        d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5"
        stroke={ACCENT}
        strokeLinejoin="miter"
      />
    </G>
  );
}

function BlackQueen() {
  return (
    <G fill={DARK_GRAD} stroke={EDGE} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M8 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM24.5 7.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM41 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM16 8.5a2 2 0 1 1-4 0 2 2 0 1 1 4 0zM33 9a2 2 0 1 1-4 0 2 2 0 1 1 4 0z" />
      <Path
        d="M9 26c8.5-1.5 21-1.5 27 0l2-12-7 11V11l-5.5 13.5-3-15-3 15-5.5-14V25L7 14l2 12z"
        strokeLinecap="butt"
      />
      <Path
        d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"
        strokeLinecap="butt"
      />
      <Path
        d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0"
        fill="none"
        stroke={ACCENT}
      />
    </G>
  );
}

function BlackKing() {
  return (
    <G fill="none" stroke={EDGE} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M22.5 11.63V6M20 8h5" strokeLinejoin="miter" />
      <Path
        d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5"
        fill={DARK_GRAD}
        strokeLinecap="butt"
        strokeLinejoin="miter"
      />
      <Path
        d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z"
        fill={DARK_GRAD}
      />
      <Path
        d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0"
        stroke={ACCENT}
      />
    </G>
  );
}

const SHAPES: Record<'w' | 'b', Record<ChessPieceType, () => React.ReactElement>> = {
  w: {
    p: WhitePawn,
    r: WhiteRook,
    n: WhiteKnight,
    b: WhiteBishop,
    q: WhiteQueen,
    k: WhiteKing,
  },
  b: {
    p: BlackPawn,
    r: BlackRook,
    n: BlackKnight,
    b: BlackBishop,
    q: BlackQueen,
    k: BlackKing,
  },
};

/** One piece, square, `size` px on a side. */
export function ChessPieceSvg({
  type,
  color,
  size,
}: {
  type: ChessPieceType;
  color: 'w' | 'b';
  size: number;
}) {
  const Shape = SHAPES[color][type];
  return (
    <Svg width={size} height={size} viewBox="0 0 45 45">
      <Defs>
        <LinearGradient id="chessWhiteMarble" x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0%" stopColor="#ffffff" />
          <Stop offset="55%" stopColor="#f5ede0" />
          <Stop offset="100%" stopColor="#cbb692" />
        </LinearGradient>
        <LinearGradient id="chessBlackMarble" x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0%" stopColor="#475569" />
          <Stop offset="50%" stopColor="#1e293b" />
          <Stop offset="100%" stopColor="#090d16" />
        </LinearGradient>
      </Defs>
      <Shape />
    </Svg>
  );
}
