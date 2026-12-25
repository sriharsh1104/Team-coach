import React, { useEffect, useMemo, useRef } from 'react';
import { ThreeEvent, useFrame, useThree } from '@react-three/fiber/native';
import * as THREE from 'three';
import {
  ChessPiece,
  ChessPieceType,
  chessIndexToSquare,
  chessSquareToIndex,
} from '../../api/games';

/**
 * 3D Grandmaster Chess Scene.
 *
 * Everything — turned Staunton profiles, sculpted extruded knight, procedural
 * wood/stone grain, inlaid coordinate strips, felt bases, tactical halos,
 * parabolic piece arcs, and damped touch-orbit camera — is generated in code
 * via Three.js primitives and `DataTexture`s so it loads instantaneously with
 * zero network assets and zero DOM canvas dependencies (safe under expo-gl).
 */

export const CHESS_CAMERA = {
  position: [0, 8.2, 7.6] as [number, number, number],
  fov: 42,
  near: 0.1,
  far: 60,
};

export type ChessBoardTheme = 'walnut' | 'obsidian' | 'emerald';
export type ChessCameraPreset = 'classic' | 'low' | 'top';

export type ChessThemeConfig = {
  id: ChessBoardTheme;
  label: string;
  swatch: string;
  lightSquare: string;
  darkSquare: string;
  frame: string;
  plinth: string;
  trim: string;
  whitePiece: string;
  blackPiece: string;
  blackEmissive: string;
  felt: string;
  arenaFloor: string;
  grainStrength: number;
};

export const CHESS_THEMES: Record<ChessBoardTheme, ChessThemeConfig> = {
  walnut: {
    id: 'walnut',
    label: 'Royal Walnut',
    swatch: '#9a6b43',
    lightSquare: '#eddcc0',
    darkSquare: '#764e32',
    frame: '#3b2416',
    plinth: '#20130b',
    trim: '#d6a85a',
    whitePiece: '#f4ead5',
    blackPiece: '#2c1f1a',
    blackEmissive: '#0d0908',
    felt: '#155e3b',
    arenaFloor: '#0b0f19',
    grainStrength: 0.14,
  },
  obsidian: {
    id: 'obsidian',
    label: 'Obsidian Gold',
    swatch: '#334155',
    lightSquare: '#dfe5ec',
    darkSquare: '#273244',
    frame: '#111827',
    plinth: '#070b12',
    trim: '#eab308',
    whitePiece: '#f8fafc',
    blackPiece: '#171c26',
    blackEmissive: '#0c1322',
    felt: '#7f1d1d',
    arenaFloor: '#060911',
    grainStrength: 0.1,
  },
  emerald: {
    id: 'emerald',
    label: 'Emerald Club',
    swatch: '#1f6f54',
    lightSquare: '#efe9d8',
    darkSquare: '#235c47',
    frame: '#2a2118',
    plinth: '#16110c',
    trim: '#d4af37',
    whitePiece: '#f5edd9',
    blackPiece: '#22201e',
    blackEmissive: '#0b0f0d',
    felt: '#14532d',
    arenaFloor: '#08100d',
    grainStrength: 0.11,
  },
};

export const CAMERA_PRESETS: Record<
  ChessCameraPreset,
  { label: string; azimuth: number; polar: number; radius: number }
> = {
  classic: { label: 'Classic', azimuth: 0, polar: 0.75, radius: 11.1 },
  low: { label: 'Cinema', azimuth: 0.18, polar: 1.04, radius: 10.6 },
  top: { label: 'Top', azimuth: 0, polar: 0.24, radius: 11.8 },
};

/** One board square, in world units. */
const SQ = 1;
const SELECT_COLOR = '#fbbf24';
const TARGET_COLOR = '#34d399';
const CAPTURE_COLOR = '#fb7185';
const LAST_MOVE_COLOR = '#38bdf8';
const CHECK_COLOR = '#ef4444';

/** Tall enough to cover the king's cross finial (~1.05 units up). */
const HIT_COLUMN_HEIGHT = 1.15;

type Profile = [number, number][];

const PAWN: Profile = [
  [0, 0.012], [0.29, 0.012], [0.29, 0.055], [0.245, 0.095], [0.185, 0.125],
  [0.115, 0.185], [0.10, 0.275], [0.125, 0.315],
  [0.185, 0.34], [0.145, 0.37],
  [0.17, 0.425], [0.16, 0.485], [0.095, 0.55], [0, 0.58],
];

const ROOK: Profile = [
  [0, 0.012], [0.32, 0.012], [0.32, 0.06], [0.27, 0.10], [0.21, 0.14],
  [0.185, 0.24], [0.18, 0.39], [0.215, 0.45],
  [0.275, 0.49], [0.275, 0.56], [0.205, 0.56], [0.205, 0.51], [0, 0.51],
];

const BISHOP: Profile = [
  [0, 0.012], [0.31, 0.012], [0.31, 0.058], [0.26, 0.10], [0.185, 0.14],
  [0.12, 0.23], [0.105, 0.34],
  [0.19, 0.38], [0.155, 0.415],
  [0.195, 0.47], [0.175, 0.57], [0.11, 0.66], [0.055, 0.72],
  [0.065, 0.75], [0, 0.77],
];

const KNIGHT_BASE: Profile = [
  [0, 0.012], [0.32, 0.012], [0.32, 0.06], [0.265, 0.10], [0.195, 0.14],
  [0.155, 0.22], [0.145, 0.31],
  [0.19, 0.345], [0.165, 0.375], [0, 0.375],
];

const QUEEN: Profile = [
  [0, 0.012], [0.34, 0.012], [0.34, 0.065], [0.285, 0.11], [0.205, 0.165],
  [0.135, 0.29], [0.125, 0.45],
  [0.21, 0.50], [0.175, 0.54],
  [0.245, 0.66], [0.225, 0.72],
  [0.135, 0.76], [0.095, 0.81], [0, 0.84],
];

const KING: Profile = [
  [0, 0.012], [0.35, 0.012], [0.35, 0.065], [0.29, 0.11], [0.21, 0.165],
  [0.14, 0.31], [0.13, 0.48],
  [0.215, 0.535], [0.18, 0.575],
  [0.24, 0.69], [0.22, 0.75],
  [0.135, 0.79], [0.09, 0.83], [0, 0.85],
];

const LATHE_SEGMENTS = 28;

function makeLathe(profile: Profile): THREE.LatheGeometry {
  const pts = profile.map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(pts, LATHE_SEGMENTS);
}

/**
 * Carved Staunton stallion head profile extruded with bevels, facing +X.
 * Mounted at y = 0.35 on top of `KNIGHT_BASE`.
 */
function makeKnightHeadGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0.13, 0);
  shape.quadraticCurveTo(0.16, 0.13, 0.10, 0.23);
  shape.quadraticCurveTo(0.19, 0.21, 0.265, 0.185);
  shape.quadraticCurveTo(0.295, 0.225, 0.265, 0.275);
  shape.lineTo(0.135, 0.37);
  shape.quadraticCurveTo(0.11, 0.425, 0.06, 0.47);
  shape.lineTo(0.02, 0.415);
  shape.quadraticCurveTo(-0.02, 0.45, -0.055, 0.455);
  shape.quadraticCurveTo(-0.14, 0.39, -0.175, 0.26);
  shape.bezierCurveTo(-0.195, 0.16, -0.165, 0.07, -0.13, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.032,
    bevelSize: 0.024,
    bevelSegments: 3,
    curveSegments: 14,
  });
  geo.translate(0, 0, -0.06);
  geo.computeVertexNormals();
  return geo;
}

/** Shared static geometries built once at module load. */
const PIECE_GEOS: Record<ChessPieceType, THREE.LatheGeometry> = {
  p: makeLathe(PAWN),
  r: makeLathe(ROOK),
  b: makeLathe(BISHOP),
  n: makeLathe(KNIGHT_BASE),
  q: makeLathe(QUEEN),
  k: makeLathe(KING),
};
const KNIGHT_HEAD_GEO = makeKnightHeadGeometry();
const FELT_BASE_GEO = new THREE.CylinderGeometry(0.285, 0.295, 0.014, 24);
const ROOK_CRENEL_GEO = new THREE.BoxGeometry(0.105, 0.11, 0.105);
const BISHOP_FINIAL_GEO = new THREE.SphereGeometry(0.055, 14, 12);
const BISHOP_COLLAR_GEO = new THREE.TorusGeometry(0.155, 0.022, 10, 24);
const QUEEN_PEARL_GEO = new THREE.SphereGeometry(0.038, 10, 10);
const QUEEN_FINIAL_GEO = new THREE.SphereGeometry(0.055, 14, 12);
const KING_CROSS_V_GEO = new THREE.BoxGeometry(0.068, 0.23, 0.068);
const KING_CROSS_H_GEO = new THREE.BoxGeometry(0.19, 0.068, 0.068);
const KING_CROWN_RING_GEO = new THREE.TorusGeometry(0.185, 0.022, 10, 24);

const SQUARE_TILE_GEO = new THREE.BoxGeometry(0.985, 0.036, 0.985);
const HIT_COL_GEO = new THREE.BoxGeometry(SQ, HIT_COLUMN_HEIGHT, SQ);

/**
 * Deterministic procedural wood-grain `DataTexture` (zero DOM canvas).
 * Neutral bright grayscale (212..255) so tinting with any material `color`
 * preserves rich grain contrast across all themes.
 */
function createWoodGrainTexture(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const wave =
        Math.sin(y * 0.28 + Math.sin(x * 0.09) * 2.2) * 0.5 +
        Math.sin(y * 0.72 + x * 0.04) * 0.3 +
        Math.sin((x * 13 + y * 37) * 0.43) * 0.2;
      const shade = Math.round(234 + wave * 20);
      const clamped = Math.max(204, Math.min(255, shade));
      const idx = (y * size + x) * 4;
      data[idx] = clamped;
      data[idx + 1] = clamped;
      data[idx + 2] = clamped;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const WOOD_GRAIN_TEX = createWoodGrainTexture();

/** Tiny 5×7 bitmap font for board coordinates (`a–h`, `1–8`). */
const GLYPHS: Record<string, string[]> = {
  a: ['01110', '10001', '00001', '01111', '10001', '10001', '01111'],
  b: ['10000', '10000', '11110', '10001', '10001', '10001', '11110'],
  c: ['00000', '00000', '01111', '10000', '10000', '10000', '01111'],
  d: ['00001', '00001', '01111', '10001', '10001', '10001', '01111'],
  e: ['00000', '01110', '10001', '11111', '10000', '10001', '01110'],
  f: ['00110', '01001', '01000', '11110', '01000', '01000', '01000'],
  g: ['00000', '01111', '10001', '10001', '01111', '00001', '01110'],
  h: ['10000', '10000', '11110', '10001', '10001', '10001', '10001'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
};

function createCoordStripTexture(
  labels: string[],
  horizontal: boolean,
): THREE.DataTexture {
  const w = horizontal ? 512 : 64;
  const h = horizontal ? 64 : 512;
  const data = new Uint8Array(w * h * 4);
  const scale = 4;
  const glyphW = 5 * scale;
  const glyphH = 7 * scale;

  labels.forEach((ch, idx) => {
    const bitmap = GLYPHS[ch];
    if (!bitmap) return;
    const cellCenterX = horizontal ? idx * 64 + 32 : 32;
    const cellCenterY = horizontal ? 32 : idx * 64 + 32;
    const startX = Math.floor(cellCenterX - glyphW / 2);
    const startY = Math.floor(cellCenterY - glyphH / 2);

    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (bitmap[row][col] !== '1') continue;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const px = startX + col * scale + sx;
            const py = startY + row * scale + sy;
            if (px < 0 || px >= w || py < 0 || py >= h) continue;
            // DataTexture row 0 is bottom in WebGL unless flipped vertically.
            const flippedY = h - 1 - py;
            const offset = (flippedY * w + px) * 4;
            data[offset] = 242;
            data[offset + 1] = 214;
            data[offset + 2] = 152;
            data[offset + 3] = 225;
          }
        }
      }
    }
  });

  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const FILE_TEX_NORMAL = createCoordStripTexture(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], true);
const FILE_TEX_FLIP = createCoordStripTexture(['h', 'g', 'f', 'e', 'd', 'c', 'b', 'a'], true);
const RANK_TEX_NORMAL = createCoordStripTexture(['8', '7', '6', '5', '4', '3', '2', '1'], false);
const RANK_TEX_FLIP = createCoordStripTexture(['1', '2', '3', '4', '5', '6', '7', '8'], false);

/**
 * Board index (0 = a8) → world position. `flip` turns the board so the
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

const ROOK_CRENELLATIONS: [number, number][] = Array.from({ length: 6 }, (_, i) => {
  const a = (i / 6) * Math.PI * 2;
  return [Math.cos(a) * 0.22, Math.sin(a) * 0.22];
});

const QUEEN_CROWN_ANGLES = Array.from({ length: 8 }, (_, i) => (i / 8) * Math.PI * 2);

const PieceMesh = React.memo(
  function PieceMesh({
    piece,
    position,
    flip,
    isSelected,
    theme,
  }: {
    piece: ChessPiece;
    position: [number, number, number];
    flip: boolean;
    isSelected: boolean;
    theme: ChessThemeConfig;
  }) {
    const color = piece.color === 'w' ? theme.whitePiece : theme.blackPiece;
    const emissive = piece.color === 'w' ? '#000000' : theme.blackEmissive;

    const mainMaterial = useMemo(
      () =>
        new THREE.MeshStandardMaterial({
          color,
          emissive,
          roughness: piece.color === 'w' ? 0.3 : 0.28,
          metalness: piece.color === 'w' ? 0.08 : 0.14,
        }),
      [color, emissive, piece.color],
    );

    const accentMaterial = useMemo(
      () =>
        new THREE.MeshStandardMaterial({
          color: theme.trim,
          roughness: 0.26,
          metalness: 0.72,
        }),
      [theme.trim],
    );

    const feltMaterial = useMemo(
      () =>
        new THREE.MeshStandardMaterial({
          color: theme.felt,
          roughness: 0.95,
          metalness: 0.0,
        }),
      [theme.felt],
    );

    useEffect(() => {
      return () => {
        mainMaterial.dispose();
        accentMaterial.dispose();
        feltMaterial.dispose();
      };
    }, [mainMaterial, accentMaterial, feltMaterial]);

    // Knights face toward the opponent across the board.
    const knightFacing = useMemo(() => {
      const towardEnemy = (piece.color === 'w') !== flip;
      return towardEnemy ? Math.PI / 2 : -Math.PI / 2;
    }, [piece.color, flip]);

    const groupRef = useRef<THREE.Group>(null);
    const bodyRef = useRef<THREE.Group>(null);
    const initialPosition = useRef(position);
    const targetVec = useMemo(
      () => new THREE.Vector3(position[0], 0, position[2]),
      [position[0], position[2]],
    );
    const animRef = useRef<{
      active: boolean;
      from: THREE.Vector3;
      to: THREE.Vector3;
      progress: number;
    }>({
      active: false,
      from: new THREE.Vector3(position[0], 0, position[2]),
      to: new THREE.Vector3(position[0], 0, position[2]),
      progress: 1,
    });

    useEffect(() => {
      const [x, , z] = initialPosition.current;
      groupRef.current?.position.set(x, 0, z);
    }, []);

    useEffect(() => {
      const anim = animRef.current;
      if (anim.to.distanceToSquared(targetVec) < 0.0001) return;
      const cur = groupRef.current?.position ?? anim.to;
      anim.from.set(cur.x, 0, cur.z);
      anim.to.copy(targetVec);
      anim.progress = 0;
      anim.active = true;
    }, [targetVec]);

    useFrame((state, delta) => {
      const g = groupRef.current;
      const body = bodyRef.current;
      if (!g || !body) return;

      const anim = animRef.current;
      if (anim.active) {
        anim.progress = Math.min(1, anim.progress + delta / 0.26);
        const eased = 1 - Math.pow(1 - anim.progress, 3);
        g.position.x = THREE.MathUtils.lerp(anim.from.x, anim.to.x, eased);
        g.position.z = THREE.MathUtils.lerp(anim.from.z, anim.to.z, eased);
        const arc = piece.type === 'n' ? 0.72 : 0.36;
        g.position.y = Math.sin(anim.progress * Math.PI) * arc;
        if (anim.progress >= 1) {
          anim.active = false;
          g.position.copy(anim.to);
        }
      } else {
        // Gentle levitation when this piece is selected.
        const desiredHover = isSelected
          ? 0.16 + Math.sin(state.clock.elapsedTime * 4.5) * 0.024
          : 0;
        g.position.y = THREE.MathUtils.lerp(
          g.position.y,
          desiredHover,
          Math.min(1, delta * 14),
        );
      }

      // Subtle tilt during knight leaps or selection breath.
      const desiredTilt = anim.active && piece.type === 'n'
        ? Math.sin(anim.progress * Math.PI) * 0.14
        : 0;
      body.rotation.x = THREE.MathUtils.lerp(
        body.rotation.x,
        desiredTilt,
        Math.min(1, delta * 12),
      );
    });

    return (
      <group ref={groupRef}>
        <group ref={bodyRef}>
          {/* Tournament felt pad */}
          <mesh
            geometry={FELT_BASE_GEO}
            material={feltMaterial}
            position={[0, 0.007, 0]}
            receiveShadow
          />

          {/* Main lathe body */}
          <mesh
            geometry={PIECE_GEOS[piece.type]}
            material={mainMaterial}
            castShadow
            receiveShadow
          />

          <PieceDetail
            type={piece.type}
            knightFacing={knightFacing}
            mainMaterial={mainMaterial}
            accentMaterial={accentMaterial}
          />
        </group>
      </group>
    );
  },
  (prev, next) =>
    prev.piece.type === next.piece.type &&
    prev.piece.color === next.piece.color &&
    prev.flip === next.flip &&
    prev.isSelected === next.isSelected &&
    prev.theme.id === next.theme.id &&
    prev.position[0] === next.position[0] &&
    prev.position[1] === next.position[1] &&
    prev.position[2] === next.position[2],
);

function PieceDetail({
  type,
  knightFacing,
  mainMaterial,
  accentMaterial,
}: {
  type: ChessPieceType;
  knightFacing: number;
  mainMaterial: THREE.Material;
  accentMaterial: THREE.Material;
}) {
  switch (type) {
    case 'r':
      return (
        <>
          {ROOK_CRENELLATIONS.map(([x, z], i) => (
            <mesh
              key={i}
              geometry={ROOK_CRENEL_GEO}
              material={mainMaterial}
              position={[x, 0.59, z]}
              rotation={[0, -(i / 6) * Math.PI * 2, 0]}
              castShadow
            />
          ))}
        </>
      );
    case 'n':
      return (
        <group rotation={[0, knightFacing, 0]}>
          <mesh
            geometry={KNIGHT_HEAD_GEO}
            material={mainMaterial}
            position={[0, 0.34, 0]}
            castShadow
            receiveShadow
          />
        </group>
      );
    case 'b':
      return (
        <>
          <mesh
            geometry={BISHOP_COLLAR_GEO}
            material={accentMaterial}
            position={[0, 0.39, 0]}
            rotation={[Math.PI / 2, 0, 0]}
          />
          <mesh
            geometry={BISHOP_FINIAL_GEO}
            material={mainMaterial}
            position={[0, 0.79, 0]}
            castShadow
          />
        </>
      );
    case 'q':
      return (
        <>
          <mesh
            geometry={KING_CROWN_RING_GEO}
            material={accentMaterial}
            position={[0, 0.52, 0]}
            rotation={[Math.PI / 2, 0, 0]}
          />
          {QUEEN_CROWN_ANGLES.map((a, i) => (
            <mesh
              key={i}
              geometry={QUEEN_PEARL_GEO}
              material={accentMaterial}
              position={[Math.cos(a) * 0.21, 0.74, Math.sin(a) * 0.21]}
              castShadow
            />
          ))}
          <mesh
            geometry={QUEEN_FINIAL_GEO}
            material={accentMaterial}
            position={[0, 0.87, 0]}
            castShadow
          />
        </>
      );
    case 'k':
      return (
        <>
          <mesh
            geometry={KING_CROWN_RING_GEO}
            material={accentMaterial}
            position={[0, 0.56, 0]}
            rotation={[Math.PI / 2, 0, 0]}
          />
          <mesh
            geometry={KING_CROSS_V_GEO}
            material={accentMaterial}
            position={[0, 0.94, 0]}
            castShadow
          />
          <mesh
            geometry={KING_CROSS_H_GEO}
            material={accentMaterial}
            position={[0, 0.98, 0]}
            castShadow
          />
        </>
      );
    default:
      return null;
  }
}

/** Glowing square border frame (used for selected, lastMove, check). */
const SquareFrame = React.memo(function SquareFrame({
  position,
  color,
  opacity,
  fillOpacity = 0.2,
  pulse = false,
}: {
  position: [number, number, number];
  color: string;
  opacity: number;
  fillOpacity?: number;
  pulse?: boolean;
}) {
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  const fillRef = useRef<THREE.MeshBasicMaterial>(null);

  useFrame((state) => {
    if (!pulse) return;
    const s = 0.5 + 0.5 * Math.sin(state.clock.elapsedTime * 5.2);
    if (matRef.current) matRef.current.opacity = opacity * (0.65 + 0.35 * s);
    if (fillRef.current) fillRef.current.opacity = fillOpacity * (0.55 + 0.45 * s);
  });

  const edge = 0.44;
  const barLen = 0.94;
  const barThick = 0.065;

  return (
    <group position={[position[0], 0.006, position[2]]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.92, 0.92]} />
        <meshBasicMaterial ref={fillRef} color={color} transparent opacity={fillOpacity} />
      </mesh>
      <mesh position={[0, 0.002, -edge]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[barLen, barThick]} />
        <meshBasicMaterial ref={matRef} color={color} transparent opacity={opacity} />
      </mesh>
      <mesh position={[0, 0.002, edge]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[barLen, barThick]} />
        <meshBasicMaterial color={color} transparent opacity={opacity} />
      </mesh>
      <mesh position={[-edge, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[barThick, barLen]} />
        <meshBasicMaterial color={color} transparent opacity={opacity} />
      </mesh>
      <mesh position={[edge, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[barThick, barLen]} />
        <meshBasicMaterial color={color} transparent opacity={opacity} />
      </mesh>
    </group>
  );
});

/** Legal move indicator: soft emerald beacon on empty, crimson ring on capture. */
const TargetBeacon = React.memo(function TargetBeacon({
  position,
  isCapture,
}: {
  position: [number, number, number];
  isCapture: boolean;
}) {
  const ringRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    const m = ringRef.current;
    if (!m) return;
    const s = 1 + Math.sin(state.clock.elapsedTime * 4.2) * 0.07;
    m.scale.set(s, s, 1);
  });

  if (isCapture) {
    return (
      <group position={[position[0], 0.01, position[2]]}>
        <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.33, 0.43, 32]} />
          <meshBasicMaterial color={CAPTURE_COLOR} transparent opacity={0.88} />
        </mesh>
      </group>
    );
  }

  return (
    <group position={[position[0], 0.01, position[2]]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.135, 24]} />
        <meshBasicMaterial color={TARGET_COLOR} transparent opacity={0.88} />
      </mesh>
      <mesh ref={ringRef} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.19, 0.24, 24]} />
        <meshBasicMaterial color={TARGET_COLOR} transparent opacity={0.45} />
      </mesh>
    </group>
  );
});

/** Damped spherical camera rig supporting presets and 1-finger touch orbit. */
function CameraRig({
  preset,
  resetTick,
  orbitTargetRef,
}: {
  preset: ChessCameraPreset;
  resetTick: number;
  orbitTargetRef: React.MutableRefObject<{
    azimuth: number;
    polar: number;
    radius: number;
  }>;
}) {
  const { camera } = useThree();
  const currentRef = useRef({
    azimuth: CAMERA_PRESETS[preset].azimuth,
    polar: CAMERA_PRESETS[preset].polar,
    radius: CAMERA_PRESETS[preset].radius,
  });

  useEffect(() => {
    const p = CAMERA_PRESETS[preset];
    orbitTargetRef.current = {
      azimuth: p.azimuth,
      polar: p.polar,
      radius: p.radius,
    };
  }, [preset, resetTick, orbitTargetRef]);

  useFrame((_, delta) => {
    const t = orbitTargetRef.current;
    const c = currentRef.current;
    const k = Math.min(1, delta * 9);
    c.azimuth = THREE.MathUtils.lerp(c.azimuth, t.azimuth, k);
    c.polar = THREE.MathUtils.lerp(c.polar, t.polar, k);
    c.radius = THREE.MathUtils.lerp(c.radius, t.radius, k);

    const sinP = Math.sin(c.polar);
    camera.position.set(
      c.radius * sinP * Math.sin(c.azimuth),
      c.radius * Math.cos(c.polar),
      c.radius * sinP * Math.cos(c.azimuth),
    );
    camera.lookAt(0, 0.12, 0);
  });

  return null;
}

export function ChessScene3D({
  board,
  flip,
  selected,
  targets,
  lastMove,
  checkSquare = null,
  theme: themeId = 'walnut',
  cameraPreset = 'classic',
  cameraResetTick = 0,
  onSquarePress,
  onOrbitStart,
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
  theme?: ChessBoardTheme;
  cameraPreset?: ChessCameraPreset;
  cameraResetTick?: number;
  /** Tapping a square (or the piece standing on it) resolves to this. */
  onSquarePress?: (square: string) => void;
  /** Fired the first time the user drags to orbit the board. */
  onOrbitStart?: () => void;
}) {
  const theme = CHESS_THEMES[themeId] ?? CHESS_THEMES.walnut;

  const orbitTargetRef = useRef({
    azimuth: CAMERA_PRESETS[cameraPreset].azimuth,
    polar: CAMERA_PRESETS[cameraPreset].polar,
    radius: CAMERA_PRESETS[cameraPreset].radius,
  });
  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    lastX: number;
    lastY: number;
  }>({ active: false, moved: false, lastX: 0, lastY: 0 });

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    dragStateRef.current = {
      active: true,
      moved: false,
      lastX: e.pointer.x,
      lastY: e.pointer.y,
    };
  };

  const handlePointerMove = (e: ThreeEvent<PointerEvent>) => {
    const drag = dragStateRef.current;
    if (!drag.active) return;
    const dx = e.pointer.x - drag.lastX;
    const dy = e.pointer.y - drag.lastY;
    if (!drag.moved && Math.hypot(dx, dy) < 0.015) return;
    if (!drag.moved) {
      drag.moved = true;
      onOrbitStart?.();
    }
    drag.lastX = e.pointer.x;
    drag.lastY = e.pointer.y;

    const t = orbitTargetRef.current;
    t.azimuth -= dx * 2.5;
    t.polar = THREE.MathUtils.clamp(t.polar + dy * 1.45, 0.22, 1.18);
  };

  const stopDrag = () => {
    dragStateRef.current.active = false;
  };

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

  const lightTileMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: theme.lightSquare,
        map: WOOD_GRAIN_TEX,
        roughness: 0.42,
        metalness: 0.04,
      }),
    [theme.lightSquare],
  );
  const darkTileMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: theme.darkSquare,
        map: WOOD_GRAIN_TEX,
        roughness: 0.36,
        metalness: 0.07,
      }),
    [theme.darkSquare],
  );
  const frameMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: theme.frame,
        map: WOOD_GRAIN_TEX,
        roughness: 0.48,
        metalness: 0.1,
      }),
    [theme.frame],
  );
  const trimMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: theme.trim,
        roughness: 0.28,
        metalness: 0.72,
      }),
    [theme.trim],
  );

  useEffect(() => {
    return () => {
      lightTileMat.dispose();
      darkTileMat.dispose();
      frameMat.dispose();
      trimMat.dispose();
    };
  }, [lightTileMat, darkTileMat, frameMat, trimMat]);

  const targetSet = useMemo(() => new Set(targets), [targets]);

  // Stable piece IDs across moves so pieces glide & arc instead of remounting.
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

  const fileTex = flip ? FILE_TEX_FLIP : FILE_TEX_NORMAL;
  const rankTex = flip ? RANK_TEX_FLIP : RANK_TEX_NORMAL;

  return (
    <group
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={stopDrag}
      onPointerLeave={stopDrag}
    >
      <CameraRig
        preset={cameraPreset}
        resetTick={cameraResetTick}
        orbitTargetRef={orbitTargetRef}
      />

      {/* Studio 3-point lighting */}
      <hemisphereLight args={['#dbeafe', '#1c1917', 0.65]} />
      <directionalLight
        position={[5.5, 11, 6.5]}
        intensity={1.35}
        color="#fff8eb"
        castShadow
        shadow-bias={-0.0005}
        shadow-normalBias={0.02}
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-camera-left={-6.5}
        shadow-camera-right={6.5}
        shadow-camera-top={6.5}
        shadow-camera-bottom={-6.5}
        shadow-camera-near={1}
        shadow-camera-far={24}
      />
      <directionalLight position={[-6, 7.5, -5.5]} intensity={0.48} color="#93c5fd" />
      <pointLight position={[0, 5.5, 0]} intensity={0.35} distance={18} color="#fef3c7" />

      {/* Invisible surrounding sphere catches drags outside the board bounds */}
      <mesh>
        <sphereGeometry args={[32, 12, 8]} />
        <meshBasicMaterial side={THREE.BackSide} transparent opacity={0} depthWrite={false} />
      </mesh>

      {/* Moody study table */}
      <mesh position={[0, -0.31, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[18, 48]} />
        <meshStandardMaterial color={theme.arenaFloor} roughness={0.92} metalness={0.05} />
      </mesh>

      {/* Stepped cabinet plinth */}
      <mesh position={[0, -0.23, 0]} receiveShadow>
        <boxGeometry args={[9.56, 0.14, 9.56]} />
        <meshStandardMaterial color={theme.plinth} roughness={0.62} metalness={0.08} />
      </mesh>

      {/* Main wooden coordinate deck (top face sits below y=0 tiles) */}
      <mesh position={[0, -0.095, 0]} material={frameMat} receiveShadow castShadow>
        <boxGeometry args={[9.2, 0.16, 9.2]} />
      </mesh>

      {/* Brushed brass/gold inlay bezel around the 8×8 field */}
      <mesh position={[0, -0.015, -4.04]} material={trimMat}>
        <boxGeometry args={[8.14, 0.036, 0.06]} />
      </mesh>
      <mesh position={[0, -0.015, 4.04]} material={trimMat}>
        <boxGeometry args={[8.14, 0.036, 0.06]} />
      </mesh>
      <mesh position={[-4.04, -0.015, 0]} material={trimMat}>
        <boxGeometry args={[0.06, 0.036, 8.02]} />
      </mesh>
      <mesh position={[4.04, -0.015, 0]} material={trimMat}>
        <boxGeometry args={[0.06, 0.036, 8.02]} />
      </mesh>

      {/* Corner brass studs */}
      {[
        [-4.4, -4.4],
        [4.4, -4.4],
        [-4.4, 4.4],
        [4.4, 4.4],
      ].map(([cx, cz], idx) => (
        <mesh key={idx} position={[cx, -0.012, cz]} material={trimMat}>
          <boxGeometry args={[0.14, 0.018, 0.14]} />
        </mesh>
      ))}

      {/* Coordinate strips along front & left border */}
      <mesh position={[0, -0.012, 4.32]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[8, 0.44]} />
        <meshBasicMaterial map={fileTex} transparent depthWrite={false} />
      </mesh>
      <mesh position={[-4.32, -0.012, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.44, 8]} />
        <meshBasicMaterial map={rankTex} transparent depthWrite={false} />
      </mesh>

      {/* 64 raised tactile tiles */}
      {squares.map((square) => (
        <mesh
          key={square.key}
          geometry={SQUARE_TILE_GEO}
          material={square.light ? lightTileMat : darkTileMat}
          position={[square.position[0], -0.018, square.position[2]]}
          receiveShadow
        />
      ))}

      {/* Full-height invisible tap columns */}
      {onSquarePress
        ? squares.map((square) => (
            <mesh
              key={`hit-${square.key}`}
              geometry={HIT_COL_GEO}
              visible={false}
              position={[square.position[0], HIT_COLUMN_HEIGHT / 2, square.position[2]]}
              onClick={(event) => {
                event.stopPropagation();
                onSquarePress(square.square);
              }}
            />
          ))
        : null}

      {/* Last move highlight frames */}
      {lastMove ? (
        <>
          <SquareFrame
            position={squareToWorld(chessSquareToIndex(lastMove.from), flip)}
            color={LAST_MOVE_COLOR}
            opacity={0.75}
            fillOpacity={0.14}
          />
          <SquareFrame
            position={squareToWorld(chessSquareToIndex(lastMove.to), flip)}
            color={LAST_MOVE_COLOR}
            opacity={0.9}
            fillOpacity={0.22}
          />
        </>
      ) : null}

      {/* King in check warning */}
      {checkSquare ? (
        <SquareFrame
          position={squareToWorld(chessSquareToIndex(checkSquare), flip)}
          color={CHECK_COLOR}
          opacity={0.95}
          fillOpacity={0.34}
          pulse
        />
      ) : null}

      {/* Selected square glow */}
      {selected ? (
        <SquareFrame
          position={squareToWorld(chessSquareToIndex(selected), flip)}
          color={SELECT_COLOR}
          opacity={0.98}
          fillOpacity={0.28}
          pulse
        />
      ) : null}

      {/* Legal target beacons (emerald dot vs crimson capture ring) */}
      {[...targetSet].map((square) => {
        const idx = chessSquareToIndex(square);
        return (
          <TargetBeacon
            key={`t-${square}`}
            position={squareToWorld(idx, flip)}
            isCapture={!!board[idx]}
          />
        );
      })}

      {/* Chess pieces */}
      {pieceEntries.map(({ id, index }) => {
        const piece = board[index];
        if (!piece) return null;
        const sq = chessIndexToSquare(index);
        return (
          <PieceMesh
            key={id}
            piece={piece}
            position={squareToWorld(index, flip)}
            flip={flip}
            isSelected={selected === sq}
            theme={theme}
          />
        );
      })}
    </group>
  );
}

/** Exported for the board's hit-testing maths; kept with the layout it mirrors. */
export const CHESS_SQUARE_SIZE = SQ;
export { THREE };
