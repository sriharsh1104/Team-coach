import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber/native';
import * as THREE from 'three';
import {
  CHESS_FILES,
  ChessPiece,
  ChessPieceType,
  chessIndexToSquare,
  chessSquareToIndex,
} from '../../api/games';
import { ChessBoardTheme, DEFAULT_CHESS_BOARD_THEME } from '../chessBoardThemes';
import {
  getCoordGlyphTexture,
  getDarkMarbleTexture,
  getLightMarbleTexture,
  getWoodGrainTexture,
} from './chessTextures';

/**
 * 3D chess board.
 *
 * Pieces and board surfaces use procedural geometries (lathe + beveled
 * ExtrudeGeometry) and pure-JS DataTextures (wood grain, marble veins, bitmap
 * coordinates) so the entire studio-lit mahogany & marble set renders
 * natively in expo-gl without downloading heavy .glb assets.
 */

export const CHESS_CAMERA = {
  position: [0, 8.2, 7.6] as [number, number, number],
  fov: 44,
  near: 0.1,
  far: 60,
};

/** One board square, in world units. */
const SQ = 1;

// Marble piece base tints (multiplied by procedural marble vein textures).
const WHITE_PIECE = '#f7f3eb';
const BLACK_PIECE = '#23262b';
/** Soft brass trim on the wooden frame and royal collars. */
const BRASS = '#d4af5a';
const FELT_PAD = '#0f5132';

// Highlight accent colours — aqua/cyan tournament glow + gold hint + crimson check.
const SELECT = '#22d3ee';
const TARGET_DOT = '#2dd4bf';
const CAPTURE_RING = '#22d3ee';
const LAST_MOVE = '#38bdf8';
const HINT_RING = '#f5c451';
const CHECK_RING = '#ef4444';

/** Tall enough to cover the king's cross finial (~1.04 units up). */
const HIT_COLUMN_HEIGHT = 1.15;

type Profile = [number, number][];

const PAWN: Profile = [
  [0, 0], [0.31, 0], [0.31, 0.055], [0.26, 0.095], [0.19, 0.13],
  [0.12, 0.18], [0.105, 0.27], [0.13, 0.31],
  [0.19, 0.34], [0.155, 0.37],
  [0.18, 0.43], [0.175, 0.49], [0.11, 0.56], [0, 0.59],
];

const ROOK: Profile = [
  [0, 0], [0.33, 0], [0.33, 0.06], [0.28, 0.1], [0.22, 0.145],
  [0.195, 0.22], [0.19, 0.37], [0.23, 0.44],
  [0.285, 0.48], [0.285, 0.565], [0.215, 0.565], [0.215, 0.51], [0, 0.51],
];

const BISHOP: Profile = [
  [0, 0], [0.315, 0], [0.315, 0.055], [0.265, 0.095], [0.19, 0.14],
  [0.12, 0.22], [0.108, 0.32],
  [0.19, 0.36], [0.158, 0.395],
  [0.2, 0.46], [0.18, 0.57], [0.11, 0.67], [0.055, 0.72],
  [0.072, 0.755], [0, 0.79],
];

const KNIGHT_BASE: Profile = [
  [0, 0], [0.325, 0], [0.325, 0.06], [0.27, 0.1], [0.2, 0.145],
  [0.16, 0.22], [0.155, 0.3],
  [0.195, 0.34], [0.17, 0.37], [0, 0.37],
];

const QUEEN: Profile = [
  [0, 0], [0.35, 0], [0.35, 0.065], [0.295, 0.11], [0.205, 0.165],
  [0.14, 0.28], [0.128, 0.42],
  [0.21, 0.48], [0.18, 0.52],
  [0.245, 0.64], [0.225, 0.7],
  [0.14, 0.73], [0.11, 0.78], [0.09, 0.83], [0, 0.86],
];

const KING: Profile = [
  [0, 0], [0.355, 0], [0.355, 0.065], [0.3, 0.11], [0.21, 0.165],
  [0.14, 0.3], [0.13, 0.46],
  [0.21, 0.52], [0.18, 0.56],
  [0.24, 0.68], [0.22, 0.74],
  [0.125, 0.78], [0, 0.82],
];

function toLathePoints(profile: Profile): THREE.Vector2[] {
  return profile.map(([x, y]) => new THREE.Vector2(x, y));
}

const LATHE: Record<ChessPieceType, THREE.Vector2[]> = {
  p: toLathePoints(PAWN),
  r: toLathePoints(ROOK),
  b: toLathePoints(BISHOP),
  n: toLathePoints(KNIGHT_BASE),
  q: toLathePoints(QUEEN),
  k: toLathePoints(KING),
};

const LATHE_SEGMENTS = 36;

/**
 * Contoured Staunton horse head built once with ExtrudeGeometry + smooth
 * bezier curves and beveled edges — replaces the old 4-box knight head.
 */
function buildKnightHeadGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.14, 0.35);
  s.bezierCurveTo(-0.18, 0.48, -0.17, 0.63, -0.09, 0.75);
  // Ears
  s.lineTo(-0.04, 0.85);
  s.lineTo(0.02, 0.79);
  s.lineTo(0.07, 0.84);
  s.lineTo(0.11, 0.76);
  // Forehead, bridge of nose, muzzle
  s.bezierCurveTo(0.18, 0.72, 0.25, 0.63, 0.26, 0.56);
  s.quadraticCurveTo(0.24, 0.5, 0.16, 0.51);
  // Jawline & chest curving down to collar
  s.quadraticCurveTo(0.06, 0.54, 0.08, 0.47);
  s.bezierCurveTo(0.14, 0.43, 0.16, 0.39, 0.14, 0.35);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.038,
    bevelSize: 0.028,
    bevelSegments: 3,
    curveSegments: 14,
  });
  // Center along Z extrusion before rotating to face opponent.
  geo.translate(0, 0, -0.06);
  geo.computeVertexNormals();
  return geo;
}

const KNIGHT_HEAD_GEO = buildKnightHeadGeometry();

const ROOK_MERLON_ANGLES = [0, 1, 2, 3, 4, 5].map((i) => (i / 6) * Math.PI * 2);
const QUEEN_CROWN_ANGLES = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => (i / 8) * Math.PI * 2);

/**
 * Board index (0 = a8) -> world position. `flip` turns the board so the
 * viewer's own pieces are always nearest the camera.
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
 * Piece mesh with marble texture, emerald baize felt pad, stable identity
 * across moves, and parabolic hop arc during flight so knights leap over
 * pawns cleanly instead of clipping horizontally.
 */
const PieceMesh = React.memo(
  function PieceMesh({
    piece,
    position,
    flip,
  }: {
    piece: ChessPiece;
    position: [number, number, number];
    flip: boolean;
  }) {
    const isWhite = piece.color === 'w';
    const marbleMap = useMemo(
      () => (isWhite ? getLightMarbleTexture() : getDarkMarbleTexture()),
      [isWhite],
    );

    const material = (
      <meshPhysicalMaterial
        color={isWhite ? WHITE_PIECE : BLACK_PIECE}
        map={marbleMap}
        emissive={isWhite ? '#14110c' : '#15181d'}
        emissiveIntensity={isWhite ? 0.04 : 0.22}
        roughness={isWhite ? 0.22 : 0.26}
        metalness={isWhite ? 0.05 : 0.1}
        clearcoat={isWhite ? 0.9 : 0.78}
        clearcoatRoughness={isWhite ? 0.1 : 0.16}
        reflectivity={0.62}
      />
    );

    const groupRef = useRef<THREE.Group>(null);
    const shadowRef = useRef<THREE.Mesh>(null);
    const initialPosition = useRef(position);
    const target = useMemo(
      () => new THREE.Vector3(position[0], 0, position[2]),
      [position[0], position[2]],
    );
    const animStartRef = useRef(new THREE.Vector3(position[0], 0, position[2]));
    const animProgressRef = useRef(1);
    const hopHeightRef = useRef(0);

    useEffect(() => {
      const [x, , z] = initialPosition.current;
      groupRef.current?.position.set(x, 0, z);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      const g = groupRef.current;
      if (!g) return;
      const distSq = g.position.distanceToSquared(target);
      if (distSq > 0.001) {
        animStartRef.current.copy(g.position);
        animStartRef.current.y = 0;
        animProgressRef.current = 0;
        const dist = Math.sqrt(distSq);
        hopHeightRef.current = Math.min(0.92, 0.28 + dist * 0.15);
      }
    }, [target]);

    useFrame((_, delta) => {
      const g = groupRef.current;
      if (!g) return;
      if (animProgressRef.current >= 1) return;

      const next = Math.min(1, animProgressRef.current + delta * 3.8);
      animProgressRef.current = next;
      // Cubic ease-out horizontally, smooth sine hop vertically.
      const eased = 1 - Math.pow(1 - next, 3);
      g.position.lerpVectors(animStartRef.current, target, eased);
      const lift = Math.sin(next * Math.PI) * hopHeightRef.current;
      g.position.y = lift;

      if (shadowRef.current) {
        const s = Math.max(0.45, 1 - lift * 0.42);
        shadowRef.current.scale.set(s, s, 1);
        shadowRef.current.position.y = 0.004 - lift;
      }

      if (next >= 1) {
        g.position.copy(target);
        if (shadowRef.current) {
          shadowRef.current.scale.set(1, 1, 1);
          shadowRef.current.position.y = 0.004;
        }
      }
    });

    // Knights face toward the opposing army (+Z when Black at bottom=false, -Z for White).
    const knightYaw =
      (isWhite ? Math.PI / 2 : -Math.PI / 2) + (flip ? Math.PI : 0);

    return (
      <group ref={groupRef}>
        {/* Ground contact shadow */}
        <mesh ref={shadowRef} position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.34, 28]} />
          <meshBasicMaterial
            color="#000000"
            transparent
            opacity={0.36}
            depthWrite={false}
          />
        </mesh>
        {/* Emerald baize tournament felt base pad */}
        <mesh position={[0, 0.007, 0]}>
          <cylinderGeometry args={[0.32, 0.33, 0.012, 28]} />
          <meshStandardMaterial color={FELT_PAD} roughness={0.95} metalness={0} />
        </mesh>
        {/* Main turned marble body */}
        <mesh position={[0, 0.012, 0]} castShadow receiveShadow>
          <latheGeometry args={[LATHE[piece.type], LATHE_SEGMENTS]} />
          {material}
        </mesh>
        <PieceDetail type={piece.type} knightYaw={knightYaw} isWhite={isWhite}>
          {material}
        </PieceDetail>
      </group>
    );
  },
  (prev, next) =>
    prev.piece.type === next.piece.type &&
    prev.piece.color === next.piece.color &&
    prev.flip === next.flip &&
    prev.position[0] === next.position[0] &&
    prev.position[1] === next.position[1] &&
    prev.position[2] === next.position[2],
);

function PieceDetail({
  type,
  knightYaw,
  isWhite,
  children,
}: {
  type: ChessPieceType;
  knightYaw: number;
  isWhite: boolean;
  children: React.ReactNode;
}) {
  switch (type) {
    case 'r':
      return (
        <group position={[0, 0.012, 0]}>
          <mesh position={[0, 0.56, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.265, 0.265, 0.035, 24, 1, true]} />
            {children}
          </mesh>
          {ROOK_MERLON_ANGLES.map((angle, i) => (
            <mesh
              key={i}
              position={[Math.cos(angle) * 0.225, 0.61, Math.sin(angle) * 0.225]}
              rotation={[0, -angle, 0]}
              castShadow
              receiveShadow
            >
              <boxGeometry args={[0.095, 0.1, 0.115]} />
              {children}
            </mesh>
          ))}
        </group>
      );
    case 'n':
      return (
        <group position={[0, 0.012, 0]} rotation={[0, knightYaw, 0]}>
          <mesh geometry={KNIGHT_HEAD_GEO} castShadow receiveShadow>
            {children}
          </mesh>
        </group>
      );
    case 'b':
      return (
        <group position={[0, 0.012, 0]}>
          {/* Subtle brass/dark accent ring around bishop collar */}
          <mesh position={[0, 0.375, 0]}>
            <torusGeometry args={[0.175, 0.015, 10, 24]} />
            <meshStandardMaterial
              color={isWhite ? '#b89858' : '#788496'}
              roughness={0.35}
              metalness={0.65}
            />
          </mesh>
        </group>
      );
    case 'q':
      return (
        <group position={[0, 0.012, 0]}>
          <mesh position={[0, 0.705, 0]}>
            <torusGeometry args={[0.215, 0.018, 10, 28]} />
            <meshStandardMaterial color={BRASS} roughness={0.3} metalness={0.75} />
          </mesh>
          {QUEEN_CROWN_ANGLES.map((angle, i) => (
            <mesh
              key={i}
              position={[Math.cos(angle) * 0.205, 0.745, Math.sin(angle) * 0.205]}
              rotation={[Math.sin(angle) * 0.18, 0, -Math.cos(angle) * 0.18]}
              castShadow
            >
              <coneGeometry args={[0.042, 0.1, 10]} />
              {children}
            </mesh>
          ))}
          <mesh position={[0, 0.86, 0]} castShadow>
            <sphereGeometry args={[0.055, 14, 14]} />
            {children}
          </mesh>
        </group>
      );
    case 'k':
      return (
        <group position={[0, 0.012, 0]}>
          <mesh position={[0, 0.745, 0]}>
            <torusGeometry args={[0.205, 0.018, 10, 28]} />
            <meshStandardMaterial color={BRASS} roughness={0.3} metalness={0.75} />
          </mesh>
          <mesh position={[0, 0.835, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.105, 0.105, 0.028, 18]} />
            {children}
          </mesh>
          {/* Vertical cross shaft */}
          <mesh position={[0, 0.935, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.068, 0.22, 0.068]} />
            {children}
          </mesh>
          {/* Horizontal cross arm */}
          <mesh position={[0, 0.968, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.2, 0.065, 0.068]} />
            {children}
          </mesh>
        </group>
      );
    default:
      return null;
  }
}

const MIN_HALF_HFOV_RAD = Math.atan(4.75 / 8.65) * 1.12;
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
  const y = 0.014;
  const rot = [-Math.PI / 2, 0, 0] as [number, number, number];
  if (variant === 'dot') {
    return (
      <mesh position={[position[0], y, position[2]]} rotation={rot}>
        <circleGeometry args={[SQ * 0.18, 24]} />
        <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} />
      </mesh>
    );
  }
  if (variant === 'tint') {
    return (
      <mesh position={[position[0], y, position[2]]} rotation={rot}>
        <planeGeometry args={[SQ * 0.94, SQ * 0.94]} />
        <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} />
      </mesh>
    );
  }
  return (
    <mesh position={[position[0], y, position[2]]} rotation={rot}>
      <ringGeometry args={[SQ * 0.34, SQ * 0.47, 40]} />
      <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} />
    </mesh>
  );
});

/** Pulsing crimson ring under the checked King, driven at 60fps in useFrame. */
function CheckHighlight({ position }: { position: [number, number, number] }) {
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const wave = 0.5 + 0.5 * Math.sin(clock.getElapsedTime() * 4.5);
    if (matRef.current) matRef.current.opacity = 0.45 + wave * 0.45;
    if (ringRef.current) {
      const s = 0.96 + wave * 0.07;
      ringRef.current.scale.set(s, s, 1);
    }
  });
  return (
    <group position={[position[0], 0.016, position[2]]} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh>
        <planeGeometry args={[SQ * 0.93, SQ * 0.93]} />
        <meshBasicMaterial color={CHECK_RING} transparent opacity={0.28} depthWrite={false} />
      </mesh>
      <mesh ref={ringRef} position={[0, 0, 0.002]}>
        <ringGeometry args={[SQ * 0.33, SQ * 0.47, 40]} />
        <meshBasicMaterial ref={matRef} color={CHECK_RING} transparent opacity={0.85} depthWrite={false} />
      </mesh>
    </group>
  );
}

/** Coordinates printed directly on the wooden frame lip (a-h bottom, 1-8 left). */
function FrameCoordinates({ flip }: { flip: boolean }) {
  const fileLabels = useMemo(() => {
    const chars = flip ? [...CHESS_FILES].reverse() : [...CHESS_FILES];
    return chars.map((ch, col) => ({
      key: `f-${col}-${ch}`,
      tex: getCoordGlyphTexture(ch),
      pos: [(col - 3.5) * SQ, 0.014, 4.29] as [number, number, number],
    }));
  }, [flip]);

  const rankLabels = useMemo(() => {
    const digits = ['8', '7', '6', '5', '4', '3', '2', '1'];
    const ordered = flip ? digits.reverse() : digits;
    return ordered.map((ch, row) => ({
      key: `r-${row}-${ch}`,
      tex: getCoordGlyphTexture(ch),
      pos: [-4.29, 0.014, (row - 3.5) * SQ] as [number, number, number],
    }));
  }, [flip]);

  return (
    <>
      {[...fileLabels, ...rankLabels].map((item) => (
        <mesh key={item.key} position={item.pos} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[0.32, 0.32]} />
          <meshBasicMaterial
            map={item.tex}
            transparent
            opacity={0.92}
            depthWrite={false}
          />
        </mesh>
      ))}
    </>
  );
}

export function ChessScene3D({
  board,
  flip,
  selected,
  targets,
  lastMove,
  checkSquare = null,
  hintSquares = [],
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
  /** Square of the king currently in check, if any. */
  checkSquare?: string | null;
  hintSquares?: string[];
  /** Tapping a square (or the piece standing on it) resolves to this. */
  onSquarePress?: (square: string) => void;
  theme?: ChessBoardTheme;
}) {
  const woodTex = useMemo(() => getWoodGrainTexture(), []);
  const lightMarbleTex = useMemo(() => getLightMarbleTexture(), []);

  const squares = useMemo(() => {
    const out: {
      key: string;
      index: number;
      square: string;
      position: [number, number, number];
      light: boolean;
    }[] = [];
    for (let i = 0; i < 64; i++) {
      const file = i % 8;
      const rank = Math.floor(i / 8);
      out.push({
        key: `sq-${i}`,
        index: i,
        square: chessIndexToSquare(i),
        position: squareToWorld(i, flip),
        light: (file + rank) % 2 === 0,
      });
    }
    return out;
  }, [flip]);

  const targetSet = useMemo(() => new Set(targets), [targets]);
  const hintSet = useMemo(() => new Set(hintSquares), [hintSquares]);

  const checkWorldPos = useMemo(() => {
    if (!checkSquare) return null;
    return squareToWorld(chessSquareToIndex(checkSquare), flip);
  }, [checkSquare, flip]);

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

      {/* ── Studio Lighting — crisp warm key casting long shadows across marble & wood ── */}
      <hemisphereLight args={['#fff1dc', '#18100c', 0.62]} />
      <directionalLight
        position={[6.4, 11.5, 4.8]}
        intensity={1.85}
        color="#fff6e6"
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={7}
        shadow-camera-bottom={-7}
        shadow-camera-near={1}
        shadow-camera-far={28}
        shadow-bias={-0.0003}
        shadow-normalBias={0.025}
      />
      {/* Cool studio fill — keeps ebony marble readable */}
      <directionalLight position={[-7, 6.5, -3.5]} intensity={0.42} color="#b4cef0" />
      {/* Warm rim — separates back rank crowns */}
      <directionalLight position={[-2, 4.5, -9]} intensity={0.4} color="#ffe0ad" />
      {/* Soft overhead specular bounce */}
      <pointLight position={[0, 6, 0]} intensity={0.45} distance={15} decay={2} color="#fff2d6" />

      {/* ── Studio tabletop + warm radial glow under the board ─────────── */}
      <mesh position={[0, -0.28, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[24, 24]} />
        <meshStandardMaterial color="#0b1f1b" roughness={0.92} metalness={0.04} />
      </mesh>
      {/* Lit studio pedestal halo around the board */}
      <mesh position={[0, -0.275, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[7.2, 64]} />
        <meshStandardMaterial color="#183830" roughness={0.85} metalness={0.05} />
      </mesh>
      <mesh position={[0, -0.27, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[6.2, 12.5, 64]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.55} depthWrite={false} />
      </mesh>

      {/* ── Beveled Mahogany Frame (tiered base + wood-grain slab + brass inlay) ── */}
      <mesh position={[0, -0.20, 0]} receiveShadow castShadow>
        <boxGeometry args={[9.44, 0.14, 9.44]} />
        <meshStandardMaterial
          color={theme.frame3d}
          map={woodTex}
          roughness={0.46}
          metalness={0.06}
        />
      </mesh>
      <mesh position={[0, -0.08, 0]} receiveShadow castShadow>
        <boxGeometry args={[9.18, 0.17, 9.18]} />
        <meshStandardMaterial
          color={theme.frame3d}
          map={woodTex}
          roughness={0.36}
          metalness={0.08}
        />
      </mesh>

      {/* Brass inlay strips framing the playing surface */}
      {([-1, 1] as const).flatMap((side) => [
        <mesh key={`brass-ns-${side}`} position={[0, 0.008, side * 4.53]} castShadow>
          <boxGeometry args={[9.08, 0.012, 0.045]} />
          <meshStandardMaterial color={BRASS} roughness={0.25} metalness={0.8} />
        </mesh>,
        <mesh key={`brass-ew-${side}`} position={[side * 4.53, 0.008, 0]} castShadow>
          <boxGeometry args={[0.045, 0.012, 8.98]} />
          <meshStandardMaterial color={BRASS} roughness={0.25} metalness={0.8} />
        </mesh>,
      ])}

      {/* Frame coordinates (a-h along bottom, 1-8 along left) */}
      <FrameCoordinates flip={flip} />

      {/* Dark groove underlay between squares */}
      <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[8.06, 8.06]} />
        <meshStandardMaterial color="#120906" roughness={0.9} metalness={0} />
      </mesh>

      {squares.map((square) => (
        <mesh
          key={square.key}
          position={[square.position[0], 0.007, square.position[2]]}
          rotation={[-Math.PI / 2, 0, 0]}
          receiveShadow
        >
          <planeGeometry args={[SQ * 0.96, SQ * 0.96]} />
          <meshStandardMaterial
            color={square.light ? theme.squareLight3d : theme.squareDark3d}
            map={square.light ? lightMarbleTex : woodTex}
            roughness={square.light ? 0.28 : 0.42}
            metalness={square.light ? 0.04 : 0.05}
          />
        </mesh>
      ))}

      {/* Invisible full-height tap columns for accurate raycasting */}
      {onSquarePress
        ? squares.map((square) => (
            <mesh
              key={`hit-${square.key}`}
              visible={false}
              position={[square.position[0], HIT_COLUMN_HEIGHT / 2, square.position[2]]}
              onClick={(event) => {
                event.stopPropagation();
                onSquarePress(square.square);
              }}
            >
              <boxGeometry args={[SQ, HIT_COLUMN_HEIGHT, SQ]} />
            </mesh>
          ))
        : null}

      {lastMove ? (
        <>
          <Highlight
            position={squareToWorld(chessSquareToIndex(lastMove.from), flip)}
            color={LAST_MOVE}
            opacity={0.28}
            variant="tint"
          />
          <Highlight
            position={squareToWorld(chessSquareToIndex(lastMove.to), flip)}
            color={LAST_MOVE}
            opacity={0.78}
            variant="ring"
          />
        </>
      ) : null}

      {hintSquares.map((sq) => (
        <Highlight
          key={`h-${sq}`}
          position={squareToWorld(chessSquareToIndex(sq), flip)}
          color={HINT_RING}
          opacity={0.62}
          variant="ring"
        />
      ))}

      {selected ? (
        <>
          <Highlight
            position={squareToWorld(chessSquareToIndex(selected), flip)}
            color={SELECT}
            opacity={0.34}
            variant="tint"
          />
          <Highlight
            position={squareToWorld(chessSquareToIndex(selected), flip)}
            color={SELECT}
            opacity={0.92}
            variant="ring"
          />
        </>
      ) : null}

      {checkWorldPos ? <CheckHighlight position={checkWorldPos} /> : null}

      {[...targetSet].map((square) => {
        const idx = chessSquareToIndex(square);
        const occupied = !!board[idx];
        return (
          <Highlight
            key={`t-${square}`}
            position={squareToWorld(idx, flip)}
            color={occupied ? CAPTURE_RING : TARGET_DOT}
            opacity={occupied ? 0.92 : 0.8}
            variant={occupied ? 'ring' : 'dot'}
          />
        );
      })}

      {pieceEntries.map(({ id, index }) => {
        const piece = board[index];
        if (!piece) return null;
        return (
          <PieceMesh
            key={id}
            piece={piece}
            position={squareToWorld(index, flip)}
            flip={flip}
          />
        );
      })}
    </>
  );
}

/** Exported for the board's hit-testing maths; kept with the layout it mirrors. */
export const CHESS_SQUARE_SIZE = SQ;
export { THREE };
