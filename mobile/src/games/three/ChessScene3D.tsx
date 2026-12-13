import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  ChessColor,
  ChessPiece,
  ChessPieceType,
  chessIndexToSquare,
  chessSquareToIndex,
} from '../../api/games';
import { ChessBoardTheme, DEFAULT_CHESS_BOARD_THEME } from '../chessBoardThemes';

/**
 * 3D chess board.
 *
 * Pieces are built from primitives rather than loaded models: a model file
 * would be a multi-megabyte asset to download and parse on a mid-range phone,
 * for a board you look at from one fixed angle. Each piece is a stack of
 * lathe/cylinder shapes with a distinct silhouette, which is what actually
 * matters for telling them apart at this size.
 */

/**
 * Pulled back from [0, 7.4, 6.2] / fov 42: at that framing the near rank sat
 * right on the bottom edge of the canvas and the closest pieces were cropped
 * in half. This keeps the same viewing angle but leaves margin around the
 * whole board.
 */
export const CHESS_CAMERA = {
  position: [0, 8.6, 7.4] as [number, number, number],
  fov: 44,
  near: 0.1,
  far: 60,
};

/** One board square, in world units. */
const SQ = 1;

// Ivory / ebony — pushed for clearcoat + ACES so they pop without looking plastic.
const WHITE_PIECE = '#f7efdf';
const BLACK_PIECE = '#14100c';
/** Soft gold trim on the wooden frame — tournament-set cue. */
const BRASS = '#c4a35a';

// Highlight accent colours — kept on the same hue family as before so the
// existing UI legend stays accurate.
const SELECT    = '#f5c451';
const TARGET    = '#4ade80';
const LAST_MOVE = '#60a5fa';

/**
 * Tall enough to cover the king's cross finial (the tallest point on the
 * board, ~1.0 unit up — see the KING profile plus its cross detail below).
 */
const HIT_COLUMN_HEIGHT = 1.1;

/**
 * Piece silhouettes as lathe profiles — `[radius, height]` pairs revolved
 * around the Y axis, which is literally how a real set is turned on a lathe.
 *
 * The pieces used to be stacks of whole primitives (a cylinder with a sphere
 * on top for a pawn, a cone for a bishop), which read as "blobs on bases"
 * rather than chess pieces. A profile costs exactly the same at runtime —
 * it's still one small generated geometry, no model file to download or
 * parse — but it gives the collar, flare and finial that make each piece
 * recognisable at a glance.
 */
type Profile = [number, number][];

const PAWN: Profile = [
  [0, 0], [0.3, 0], [0.3, 0.05], [0.25, 0.09], [0.18, 0.12],
  [0.11, 0.17], [0.1, 0.26], [0.12, 0.3],
  [0.18, 0.33], [0.15, 0.36],
  [0.175, 0.41], [0.165, 0.47], [0.1, 0.54], [0, 0.57],
];

const ROOK: Profile = [
  [0, 0], [0.33, 0], [0.33, 0.06], [0.27, 0.1], [0.21, 0.14],
  [0.19, 0.22], [0.19, 0.36], [0.22, 0.42],
  [0.28, 0.46], [0.28, 0.56], [0.22, 0.56], [0.22, 0.5], [0, 0.5],
];

const BISHOP: Profile = [
  [0, 0], [0.31, 0], [0.31, 0.055], [0.26, 0.095], [0.18, 0.135],
  [0.115, 0.21], [0.105, 0.31],
  [0.185, 0.35], [0.155, 0.385],
  [0.195, 0.44], [0.175, 0.54], [0.105, 0.63], [0.055, 0.69],
  [0.07, 0.72], [0, 0.76],
];

const KNIGHT_BASE: Profile = [
  [0, 0], [0.32, 0], [0.32, 0.06], [0.26, 0.1], [0.19, 0.14],
  [0.145, 0.21], [0.14, 0.3],
  [0.185, 0.34], [0.16, 0.37], [0, 0.37],
];

const QUEEN: Profile = [
  [0, 0], [0.35, 0], [0.35, 0.065], [0.29, 0.105], [0.2, 0.16],
  [0.135, 0.27], [0.125, 0.41],
  [0.205, 0.47], [0.175, 0.51],
  [0.245, 0.62], [0.225, 0.68],
  [0.12, 0.72], [0.1, 0.76], [0.135, 0.8], [0, 0.85],
];

const KING: Profile = [
  [0, 0], [0.35, 0], [0.35, 0.065], [0.29, 0.105], [0.2, 0.16],
  [0.135, 0.29], [0.125, 0.45],
  [0.205, 0.51], [0.175, 0.55],
  [0.235, 0.66], [0.215, 0.72],
  [0.115, 0.76], [0, 0.79],
];

function toLathePoints(profile: Profile): THREE.Vector2[] {
  return profile.map(([x, y]) => new THREE.Vector2(x, y));
}

/** Built once at module load — stable references so R3F never rebuilds the
 * geometry on a re-render. */
const LATHE: Record<ChessPieceType, THREE.Vector2[]> = {
  p: toLathePoints(PAWN),
  r: toLathePoints(ROOK),
  b: toLathePoints(BISHOP),
  // The knight's turned part stops at the collar; its head is built on top.
  n: toLathePoints(KNIGHT_BASE),
  q: toLathePoints(QUEEN),
  k: toLathePoints(KING),
};

/** Lathe segments: enough to look turned, few enough for a mid-range GPU. */
/** More segments = rounder profiles at essentially no extra GPU cost on modern mobile. */
const LATHE_SEGMENTS = 36;

/**
 * Board index (0 = a8) → world position. `flip` turns the board so the
 * viewer's own pieces are always nearest the camera, the way a physical board
 * is turned around between two people.
 */
export function squareToWorld(
  index: number,
  flip: boolean,
): [number, number, number] {
  const file = index % 8;
  const rank = Math.floor(index / 8);
  const x = (file - 3.5) * SQ;
  const z = (rank - 3.5) * SQ;
  return flip ? [-x, 0, -z] : [x, 0, z];
}

/**
 * `position` changes the instant a move lands on the server (new square), but
 * snapping the mesh straight there is what made moves look like a piece
 * vanishing and reappearing. The group never takes `position` as a JSX prop
 * after mount — instead it glides toward the latest target every frame, so a
 * move reads as a move instead of a teleport. React.memo + the key in
 * ChessScene3D (one stable id per piece, not per square) is what makes this
 * possible: without a stable key this component would unmount/remount at the
 * new square and there would be nothing to animate between.
 */
const PieceMesh = React.memo(
  function PieceMesh({
    piece,
    position,
  }: {
    piece: ChessPiece;
    position: [number, number, number];
  }) {
    const color = piece.color === 'w' ? WHITE_PIECE : BLACK_PIECE;
    // Ebony needs a warm emissive lift or it collapses to a flat silhouette;
    // ivory stays cool so the clearcoat specular stays readable.
    const emissive = piece.color === 'w' ? '#1a1208' : '#1c140e';
    const emissiveIntensity = piece.color === 'w' ? 0.04 : 0.18;
    const roughness = piece.color === 'w' ? 0.28 : 0.34;
    const metalness = piece.color === 'w' ? 0.08 : 0.12;
    // Physical + clearcoat = lacquered bone / polished ebony under the key
    // light — no HDR env map required on mobile.
    const material = (
      <meshPhysicalMaterial
        color={color}
        emissive={emissive}
        emissiveIntensity={emissiveIntensity}
        roughness={roughness}
        metalness={metalness}
        clearcoat={piece.color === 'w' ? 0.85 : 0.55}
        clearcoatRoughness={piece.color === 'w' ? 0.12 : 0.28}
        reflectivity={0.55}
      />
    );

    const groupRef = useRef<THREE.Group>(null);
    const initialPosition = useRef(position);
    const target = useMemo(
      () => new THREE.Vector3(position[0], 0, position[2]),
      [position[0], position[2]],
    );

    useEffect(() => {
      // Only ever runs once per mounted piece — place it on its starting
      // square with no glide (there is no "from" the first time it appears).
      const [x, , z] = initialPosition.current;
      groupRef.current?.position.set(x, 0, z);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useFrame((_, delta) => {
      const g = groupRef.current;
      if (!g) return;
      if (g.position.distanceToSquared(target) < 0.0004) {
        g.position.copy(target);
        return;
      }
      g.position.lerp(target, Math.min(1, delta * 9));
    });

    return (
      <group ref={groupRef}>
        {/* Fake contact shadow — always reads even when shadow maps fail or
            look harsh on mid-range Android GL. */}
        <mesh position={[0, 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.32, 28]} />
          <meshBasicMaterial
            color="#000000"
            transparent
            opacity={0.38}
            depthWrite={false}
          />
        </mesh>
        {/* One turned profile per piece — base, stem, collar and finial all
            in a single geometry, the way the real thing is made. */}
        <mesh castShadow receiveShadow>
          <latheGeometry args={[LATHE[piece.type], LATHE_SEGMENTS]} />
          {material}
        </mesh>
        <PieceDetail type={piece.type}>{material}</PieceDetail>
      </group>
    );
  },
  (prev, next) =>
    prev.piece.type === next.piece.type &&
    prev.piece.color === next.piece.color &&
    prev.position[0] === next.position[0] &&
    prev.position[1] === next.position[1] &&
    prev.position[2] === next.position[2],
);

/**
 * Rook merlons: 4 corner posts give a tower silhouette that reads from
 * camera distance; the gap between them reads as the embrasure.
 */
const MERLON_OFFSETS: [number, number][] = [
  [ 0.16,  0.16],
  [-0.16,  0.16],
  [ 0.16, -0.16],
  [-0.16, -0.16],
];

/**
 * The parts a lathe can't turn, because they aren't symmetric about the
 * axis: the rook's merlons, the knight's head, the king's cross and the
 * queen's crown pearls. Everything else is already in the profile.
 */
function PieceDetail({
  type,
  children,
}: {
  type: ChessPieceType;
  children: React.ReactNode;
}) {
  switch (type) {
    case 'r':
      // Four corner towers — cleaner than a cross pattern and closer to how
      // a real rook's battlement looks from above.
      return (
        <>
          {/* Thin battlement ring so the towers share a base */}
          <mesh position={[0, 0.555, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.26, 0.26, 0.04, 20, 1, true]} />
            {children}
          </mesh>
          {MERLON_OFFSETS.map(([x, z], i) => (
            <mesh key={i} position={[x, 0.605, z]} castShadow receiveShadow>
              <boxGeometry args={[0.11, 0.1, 0.11]} />
              {children}
            </mesh>
          ))}
        </>
      );
    case 'n':
      // A horse in profile: neck leaning forward, muzzle, cheek and two
      // ears. Crude up close, but from the board's viewing angle it reads
      // as a knight rather than the tilted brick it used to be.
      return (
        <>
          {/* Neck */}
          <mesh position={[0, 0.5, 0.03]} rotation={[0.3, 0, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.19, 0.32, 0.19]} />
            {children}
          </mesh>
          {/* Head — tilted forward */}
          <mesh position={[0, 0.66, 0.15]} rotation={[0.8, 0, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.17, 0.22, 0.16]} />
            {children}
          </mesh>
          {/* Muzzle */}
          <mesh position={[0, 0.6, 0.27]} rotation={[0.22, 0, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.14, 0.11, 0.15]} />
            {children}
          </mesh>
          {/* Mane ridge — a thin plank down the back of the neck */}
          <mesh position={[0, 0.63, -0.08]} rotation={[-0.28, 0, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.07, 0.28, 0.08]} />
            {children}
          </mesh>
          {/* Ears — tighter cones look sharper at distance */}
          <mesh position={[0.055, 0.79, 0.03]} castShadow>
            <coneGeometry args={[0.03, 0.09, 8]} />
            {children}
          </mesh>
          <mesh position={[-0.055, 0.79, 0.03]} castShadow>
            <coneGeometry args={[0.03, 0.09, 8]} />
            {children}
          </mesh>
        </>
      );
    case 'q':
      // Six crown pearls on a thin collar ring — evenly spaced so they
      // read as a coronet rather than random blobs.
      return (
        <>
          {/* Thin collar they sit on */}
          <mesh position={[0, 0.695, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.21, 0.21, 0.025, 20, 1, true]} />
            {children}
          </mesh>
          {[0, 1, 2, 3, 4, 5].map((i) => {
            const a = (i / 6) * Math.PI * 2;
            return (
              <mesh
                key={i}
                position={[Math.cos(a) * 0.195, 0.715, Math.sin(a) * 0.195]}
                castShadow
              >
                <sphereGeometry args={[0.042, 12, 12]} />
                {children}
              </mesh>
            );
          })}
        </>
      );
    case 'k':
      return (
        <>
          {/* Collar below the cross, like a real Staunton king has. */}
          <mesh position={[0, 0.825, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.1, 0.1, 0.025, 16, 1, true]} />
            {children}
          </mesh>
          {/* Vertical shaft */}
          <mesh position={[0, 0.91, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.065, 0.22, 0.065]} />
            {children}
          </mesh>
          {/* Horizontal arm — slightly lower than the top to look like a
              proper Greek cross, not a T-shape. */}
          <mesh position={[0, 0.945, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.195, 0.065, 0.065]} />
            {children}
          </mesh>
        </>
      );
    default:
      return null;
  }
}

/**
 * `CHESS_CAMERA.fov` is a *vertical* FOV, so on a portrait-shaped canvas
 * (narrower than tall — the normal case for this screen) the *horizontal*
 * FOV it implies is smaller still, and the board's left/right edges run
 * past the frustum before the near/far ones do: the board reads as cropped
 * down one side. This keeps the horizontal FOV wide enough to hold the
 * whole 9.1-unit board (worked out from the camera's fixed position/target
 * in squareToWorld's coordinate space, plus a margin) and derives whatever
 * vertical FOV that needs for the canvas's actual aspect ratio, so the full
 * board stays in frame regardless of portrait vs. landscape.
 */
const MIN_HALF_HFOV_RAD = Math.atan(4.55 / 8.377) * 1.15;
const FIT_FOV_DEG_RANGE: [number, number] = [36, 70];

function FitChessCamera() {
  const { camera, size } = useThree();
  useEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const aspect = size.width / (size.height || 1) || 1;
    const vFovRad = 2 * Math.atan(Math.tan(MIN_HALF_HFOV_RAD) / aspect);
    const vFovDeg = THREE.MathUtils.radToDeg(vFovRad);
    camera.fov = Math.min(FIT_FOV_DEG_RANGE[1], Math.max(FIT_FOV_DEG_RANGE[0], vFovDeg));
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height]);
  return null;
}

/**
 * Premium highlight indicators:
 *   "ring"  — a flat ring at the square's edge (selected piece, last-move)
 *   "dot"   — a small filled circle in the centre (legal target)
 *   "tint"  — a full-square semi-transparent plane (last-move from-square,
 *             subtle enough not to compete with pieces)
 */
const Highlight = React.memo(function Highlight({
  position,
  color,
  opacity,
  variant = 'ring',
}: {
  position: [number, number, number];
  color: string;
  opacity: number;
  variant?: 'ring' | 'dot' | 'tint';
}) {
  const y = 0.018; // just above inset square tops; below piece bases
  const rot = [-Math.PI / 2, 0, 0] as [number, number, number];
  if (variant === 'dot') {
    return (
      <mesh position={[position[0], y, position[2]]} rotation={rot}>
        <circleGeometry args={[SQ * 0.19, 24]} />
        <meshBasicMaterial color={color} transparent opacity={opacity} />
      </mesh>
    );
  }
  if (variant === 'tint') {
    return (
      <mesh position={[position[0], y, position[2]]} rotation={rot}>
        <planeGeometry args={[SQ * 0.96, SQ * 0.96]} />
        <meshBasicMaterial color={color} transparent opacity={opacity} />
      </mesh>
    );
  }
  // 'ring' — innerRadius / outerRadius chosen to leave the piece base visible
  return (
    <mesh position={[position[0], y, position[2]]} rotation={rot}>
      <ringGeometry args={[SQ * 0.28, SQ * 0.47, 40]} />
      <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} />
    </mesh>
  );
});

export function ChessScene3D({
  board,
  flip,
  selected,
  targets,
  lastMove,
  onSquarePress,
  theme = DEFAULT_CHESS_BOARD_THEME,
}: {
  board: (ChessPiece | null)[];
  /** True when the viewer plays Black, so their side faces the camera. */
  flip: boolean;
  selected: string | null;
  /** Squares the selected piece may move to. */
  targets: string[];
  lastMove: { from: string; to: string } | null;
  /** Tapping a square (or the piece standing on it) resolves to this. */
  onSquarePress?: (square: string) => void;
  /** Board skin — defaults to the original wood tones. */
  theme?: ChessBoardTheme;
}) {
  const squares = useMemo(() => {
    const out: {
      key: string;
      index: number;
      position: [number, number, number];
      light: boolean;
    }[] = [];
    for (let i = 0; i < 64; i++) {
      const file = i % 8;
      const rank = Math.floor(i / 8);
      out.push({
        key: `sq-${i}`,
        index: i,
        position: squareToWorld(i, flip),
        light: (file + rank) % 2 === 0,
      });
    }
    return out;
  }, [flip]);

  const targetSet = useMemo(() => new Set(targets), [targets]);

  // Board index alone can't be the piece's React key: the same index holds a
  // different piece before and after a move, so keying on it is what forced
  // every move to unmount the old piece and mount a new one at the
  // destination (an instant jump, nothing to glide between). A stable id per
  // piece — carried across the move via `lastMove` — lets PieceMesh keep its
  // identity (and its mesh/material) and just slide to the new square.
  const pieceIdByIndexRef = useRef<Map<number, string>>(new Map());
  const idSeqRef = useRef(0);
  const pieceEntries = useMemo(() => {
    const map = pieceIdByIndexRef.current;
    if (lastMove) {
      const fromIdx = chessSquareToIndex(lastMove.from);
      const toIdx = chessSquareToIndex(lastMove.to);
      const movingId = map.get(fromIdx);
      if (movingId) {
        map.delete(fromIdx);
        map.delete(toIdx);
        map.set(toIdx, movingId);
      }
    }
    // Reconcile against the real board: give an id to any occupied square we
    // aren't tracking yet (first load, castling's rook, a promoted piece),
    // and drop ids for squares that are no longer occupied (captures).
    const occupied = new Set<number>();
    board.forEach((piece, index) => {
      if (!piece) return;
      occupied.add(index);
      if (!map.has(index)) map.set(index, `pc-${idSeqRef.current++}`);
    });
    for (const index of [...map.keys()]) {
      if (!occupied.has(index)) map.delete(index);
    }
    return [...map.entries()].map(([index, id]) => ({ id, index }));
  }, [board, lastMove]);

  return (
    <>
      <FitChessCamera />

      {/* ── Lighting — staged like a product shot of a tournament set ───── */}
      <hemisphereLight args={['#ffe4b8', '#120a06', 0.55]} />
      {/* Warm key — drives clearcoat specular + soft PCF shadows */}
      <directionalLight
        position={[5.2, 11, 5.5]}
        intensity={1.65}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={7}
        shadow-camera-bottom={-7}
        shadow-camera-near={1}
        shadow-camera-far={26}
        shadow-bias={-0.00035}
        shadow-normalBias={0.03}
      />
      {/* Cool fill — keeps ebony readable without washing ivory */}
      <directionalLight position={[-7, 6, -3]} intensity={0.35} color="#a8c4e8" />
      {/* Rim — separation halo on the near rank */}
      <directionalLight position={[-2, 4, -9]} intensity={0.35} color="#ffd9a0" />
      {/* Soft overhead bounce — tiny specular pops on crowns / crosses */}
      <pointLight position={[0, 5.5, 0]} intensity={0.45} distance={14} decay={2} color="#fff0d0" />

      {/* ── Table felt ───────────────────────────────────────────────────── */}
      <mesh position={[0, -0.27, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[20, 20]} />
        <meshStandardMaterial color="#0c0907" roughness={0.98} metalness={0} />
      </mesh>
      {/* Soft vignette ring — darker outer felt so the eye stays on the board */}
      <mesh position={[0, -0.265, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[6.2, 11.5, 64]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.45} depthWrite={false} />
      </mesh>

      {/* ── Board frame (thick wood slab + raised lip) ───────────────────── */}
      <mesh position={[0, -0.138, 0]} receiveShadow castShadow>
        <boxGeometry args={[9.15, 0.275, 9.15]} />
        <meshStandardMaterial
          color={theme.frame3d}
          roughness={0.42}
          metalness={0.08}
        />
      </mesh>

      {/* Brass inlay strip — thin metallic edge that reads "premium set" */}
      {([-1, 1] as const).flatMap((side) => [
        <mesh key={`brass-ns-${side}`} position={[0, 0.008, side * 4.52]} castShadow>
          <boxGeometry args={[9.05, 0.012, 0.045]} />
          <meshStandardMaterial color={BRASS} roughness={0.28} metalness={0.75} />
        </mesh>,
        <mesh key={`brass-ew-${side}`} position={[side * 4.52, 0.008, 0]} castShadow>
          <boxGeometry args={[0.045, 0.012, 8.95]} />
          <meshStandardMaterial color={BRASS} roughness={0.28} metalness={0.75} />
        </mesh>,
      ])}

      {/* Lip between frame and checkers */}
      {([-1, 1] as const).flatMap((side) => [
        <mesh key={`lip-ns-${side}`} position={[0, 0.002, side * 4.275]} receiveShadow>
          <boxGeometry args={[9.1, 0.008, 0.55]} />
          <meshStandardMaterial color={theme.frame3d} roughness={0.4} metalness={0.06} />
        </mesh>,
        <mesh key={`lip-ew-${side}`} position={[side * 4.275, 0.002, 0]} receiveShadow>
          <boxGeometry args={[0.55, 0.008, 8.0]} />
          <meshStandardMaterial color={theme.frame3d} roughness={0.4} metalness={0.06} />
        </mesh>,
      ])}

      {/* Dark groove underlay — squares are inset (0.94) so gaps read as
          carved channels instead of a flat printed mat. */}
      <mesh position={[0, -0.004, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[8.05, 8.05]} />
        <meshStandardMaterial color="#0a0705" roughness={0.9} metalness={0} />
      </mesh>

      {squares.map((square) => (
        <mesh
          key={square.key}
          position={[square.position[0], 0.004, square.position[2]]}
          rotation={[-Math.PI / 2, 0, 0]}
          receiveShadow
        >
          <planeGeometry args={[SQ * 0.935, SQ * 0.935]} />
          <meshStandardMaterial
            color={square.light ? theme.squareLight3d : theme.squareDark3d}
            roughness={square.light ? 0.38 : 0.62}
            metalness={square.light ? 0.04 : 0.02}
          />
        </mesh>
      ))}

      {/*
       * Tap targets, one invisible column per square, standing from the
       * board up past the tallest piece (the king's cross finial). A flat
       * plane at y=0 only catches a tap that lands on bare felt — a piece is
       * what you actually see and reach for, and from this camera's angle a
       * tall piece's silhouette leans across the screen into a *neighbouring*
       * square. Casting a ray through a flat plane alone would resolve that
       * tap to whichever square the ray happens to cross y=0 in, which is
       * not necessarily the piece's own square. A column the piece's own
       * full height means the ray hits the right square the moment it
       * touches the piece, before it can drift anywhere else. It has no
       * geometry rendered (`visible={false}`) — three.js raycasting ignores
       * `.visible` entirely, so it still catches every tap.
       */}
      {onSquarePress
        ? squares.map((square) => (
            <mesh
              key={`hit-${square.key}`}
              visible={false}
              position={[square.position[0], HIT_COLUMN_HEIGHT / 2, square.position[2]]}
              onClick={(event) => {
                event.stopPropagation();
                onSquarePress(chessIndexToSquare(square.index));
              }}
            >
              <boxGeometry args={[SQ, HIT_COLUMN_HEIGHT, SQ]} />
            </mesh>
          ))
        : null}

      {lastMove ? (
        <>
          {/* From-square: subtle full tint — the piece has already left */}
          <Highlight
            position={squareToWorld(chessSquareToIndex(lastMove.from), flip)}
            color={LAST_MOVE}
            opacity={0.22}
            variant="tint"
          />
          {/* To-square: ring to frame where the piece landed */}
          <Highlight
            position={squareToWorld(chessSquareToIndex(lastMove.to), flip)}
            color={LAST_MOVE}
            opacity={0.72}
            variant="ring"
          />
        </>
      ) : null}

      {selected ? (
        <Highlight
          position={squareToWorld(chessSquareToIndex(selected), flip)}
          color={SELECT}
          opacity={0.88}
          variant="ring"
        />
      ) : null}

      {[...targetSet].map((square) => (
        // Small dot in the square centre — premium apps (Lichess, Chess.com)
        // use this convention; it doesn't cover the piece's base.
        <Highlight
          key={`t-${square}`}
          position={squareToWorld(chessSquareToIndex(square), flip)}
          color={TARGET}
          opacity={0.72}
          variant="dot"
        />
      ))}

      {pieceEntries.map(({ id, index }) => {
        const piece = board[index];
        if (!piece) return null;
        return (
          <PieceMesh key={id} piece={piece} position={squareToWorld(index, flip)} />
        );
      })}
    </>
  );
}

/** Exported for the board's hit-testing maths; kept with the layout it mirrors. */
export const CHESS_SQUARE_SIZE = SQ;
export { THREE };
