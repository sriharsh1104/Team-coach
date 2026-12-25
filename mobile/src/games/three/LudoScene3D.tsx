import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber/native';
import * as THREE from 'three';
import { LudoColor, LudoState } from '../../api/games';
import { getLightMarbleTexture, getWoodGrainTexture } from './chessTextures';

/**
 * 3D Ludo Royal: wood-and-brass framed board, marble track tiles,
 * turned clearcoat-lacquered crown pawns with hop arcs, glossy ivory dice,
 * and glowing safe medallions + movable rings.
 */

export const LUDO_HEX: Record<LudoColor, string> = {
  red: '#ef4444',
  green: '#22c55e',
  yellow: '#facc15',
  blue: '#0ea5e9',
};
const LUDO_BASE_DEEP: Record<LudoColor, string> = {
  red: '#b91c1c',
  green: '#15803d',
  yellow: '#ca8a04',
  blue: '#0369a1',
};
const BRASS = '#d4af5a';
const START: Record<LudoColor, number> = { red: 0, green: 13, yellow: 26, blue: 39 };
const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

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
const HOME_COL: Record<LudoColor, Array<[number, number]>> = {
  red: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7], [6, 7]],
  green: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5], [7, 6]],
  yellow: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7], [8, 7]],
  blue: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9], [7, 8]],
};
const HOME_SEAT: Record<LudoColor, [number, number]> = {
  red: [6.7, 7.5],
  green: [7.5, 6.7],
  yellow: [8.3, 7.5],
  blue: [7.5, 8.3],
};
const BASE_ORIGIN: Record<LudoColor, [number, number]> = {
  red: [0, 0],
  green: [9, 0],
  yellow: [9, 9],
  blue: [0, 9],
};
const BASE_SLOTS: Array<[number, number]> = [[2, 2], [4, 2], [2, 4], [4, 4]];
const VIEW_ROTATION: Record<LudoColor, number> = {
  red: Math.PI / 2,
  green: Math.PI,
  yellow: -Math.PI / 2,
  blue: 0,
};

/** Turned glossy pawn profile for latheGeometry. */
const PAWN_PROFILE: THREE.Vector2[] = [
  [0, 0], [0.39, 0], [0.39, 0.07], [0.33, 0.13], [0.22, 0.19],
  [0.14, 0.34], [0.13, 0.46], [0.2, 0.51], [0.16, 0.56],
  [0.24, 0.67], [0.22, 0.78], [0.12, 0.87], [0, 0.9],
].map(([x, y]) => new THREE.Vector2(x, y));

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
const toWorld = (cx: number, cy: number): [number, number] => [cx - 7.5, cy - 7.5];

// ── Static board ──────────────────────────────────────────────────────────

function Board({ colorsInPlay }: { colorsInPlay: Set<LudoColor> }) {
  const woodTex = useMemo(() => getWoodGrainTexture(), []);
  const marbleTex = useMemo(() => getLightMarbleTexture(), []);

  const cells = useMemo(() => {
    const out: Array<{
      key: string;
      x: number;
      z: number;
      color: string;
      safe: boolean;
      colored: boolean;
    }> = [];
    TRACK.forEach(([x, y], i) => {
      const startColor = (Object.keys(START) as LudoColor[]).find((c) => START[c] === i);
      const isSafe = SAFE.has(i);
      const color = startColor ? LUDO_HEX[startColor] : isSafe ? '#dbe4ee' : '#f7f4ec';
      const [wx, wz] = toWorld(x + 0.5, y + 0.5);
      out.push({ key: `t${i}`, x: wx, z: wz, color, safe: isSafe, colored: !!startColor });
    });
    (Object.keys(HOME_COL) as LudoColor[]).forEach((c) =>
      HOME_COL[c].slice(0, 5).forEach(([x, y], i) => {
        const [wx, wz] = toWorld(x + 0.5, y + 0.5);
        out.push({ key: `${c}h${i}`, x: wx, z: wz, color: LUDO_HEX[c], safe: false, colored: true });
      }),
    );
    return out;
  }, []);

  return (
    <group>
      {/* Studio table floor + soft halo */}
      <mesh position={[0, -0.35, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[42, 42]} />
        <meshStandardMaterial color="#070e1c" roughness={0.95} />
      </mesh>
      <mesh position={[0, -0.34, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[12.5, 64]} />
        <meshStandardMaterial color="#101d35" roughness={0.88} />
      </mesh>

      {/* Beveled wood + brass outer board frame */}
      <mesh position={[0, -0.18, 0]} receiveShadow castShadow>
        <boxGeometry args={[16.5, 0.24, 16.5]} />
        <meshStandardMaterial color="#4a1d17" map={woodTex} roughness={0.42} metalness={0.06} />
      </mesh>
      <mesh position={[0, -0.05, 0]} receiveShadow castShadow>
        <boxGeometry args={[15.85, 0.16, 15.85]} />
        <meshStandardMaterial color="#5e261e" map={woodTex} roughness={0.34} metalness={0.08} />
      </mesh>

      {/* Brass border trim */}
      {([-1, 1] as const).flatMap((side) => [
        <mesh key={`br-ns-${side}`} position={[0, 0.04, side * 7.82]}>
          <boxGeometry args={[15.72, 0.03, 0.08]} />
          <meshStandardMaterial color={BRASS} roughness={0.25} metalness={0.8} />
        </mesh>,
        <mesh key={`br-ew-${side}`} position={[side * 7.82, 0.04, 0]}>
          <boxGeometry args={[0.08, 0.03, 15.56]} />
          <meshStandardMaterial color={BRASS} roughness={0.25} metalness={0.8} />
        </mesh>,
      ])}

      {/* Dark groove tray */}
      <mesh position={[0, 0.02, 0]}>
        <boxGeometry args={[15.1, 0.04, 15.1]} />
        <meshStandardMaterial color="#141821" roughness={0.85} />
      </mesh>

      {cells.map((c) => (
        <group key={c.key} position={[c.x, 0.11, c.z]}>
          <mesh receiveShadow>
            <boxGeometry args={[0.93, 0.16, 0.93]} />
            <meshPhysicalMaterial
              color={c.color}
              map={c.colored ? undefined : marbleTex}
              roughness={c.colored ? 0.34 : 0.25}
              clearcoat={c.colored ? 0.35 : 0.65}
              clearcoatRoughness={0.18}
            />
          </mesh>
          {c.safe ? (
            <mesh position={[0, 0.085, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 4]}>
              <ringGeometry args={[0.16, 0.28, 4]} />
              <meshStandardMaterial color={c.colored ? '#ffffff' : BRASS} metalness={0.6} roughness={0.28} />
            </mesh>
          ) : null}
        </group>
      ))}

      {(Object.keys(BASE_ORIGIN) as LudoColor[]).map((c) => {
        const [bx, by] = BASE_ORIGIN[c];
        const [wx, wz] = toWorld(bx + 3, by + 3);
        const dim = !colorsInPlay.has(c);
        return (
          <group key={c} position={[wx, 0, wz]}>
            <mesh position={[0, 0.14, 0]} receiveShadow castShadow>
              <boxGeometry args={[5.96, 0.24, 5.96]} />
              <meshPhysicalMaterial
                color={LUDO_BASE_DEEP[c]}
                roughness={0.38}
                clearcoat={0.45}
                transparent={dim}
                opacity={dim ? 0.35 : 1}
              />
            </mesh>
            <mesh position={[0, 0.28, 0]} receiveShadow>
              <boxGeometry args={[4.28, 0.06, 4.28]} />
              <meshPhysicalMaterial
                color="#faf7f0"
                map={marbleTex}
                roughness={0.24}
                clearcoat={0.6}
              />
            </mesh>
            {BASE_SLOTS.map(([sx, sy], i) => (
              <group key={i} position={[sx - 3, 0.32, sy - 3]}>
                <mesh rotation={[-Math.PI / 2, 0, 0]}>
                  <ringGeometry args={[0.36, 0.52, 28]} />
                  <meshStandardMaterial color={LUDO_HEX[c]} roughness={0.3} />
                </mesh>
                <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.002, 0]}>
                  <circleGeometry args={[0.36, 24]} />
                  <meshStandardMaterial color="#ece5d6" roughness={0.5} />
                </mesh>
              </group>
            ))}
          </group>
        );
      })}

      {/* Center royal home mosaic + golden trophy finial */}
      <mesh position={[0, 0.16, 0]} receiveShadow>
        <boxGeometry args={[2.95, 0.22, 2.95]} />
        <meshStandardMaterial color="#1e2430" roughness={0.5} />
      </mesh>
      {(
        [
          ['red', [-0.72, 0], [0, Math.PI / 4, 0]],
          ['green', [0, -0.72], [0, Math.PI / 4, 0]],
          ['yellow', [0.72, 0], [0, Math.PI / 4, 0]],
          ['blue', [0, 0.72], [0, Math.PI / 4, 0]],
        ] as Array<[LudoColor, [number, number], [number, number, number]]>
      ).map(([c, [ox, oz], rot]) => (
        <mesh key={`centre-${c}`} position={[ox, 0.42, oz]} rotation={rot} castShadow>
          <coneGeometry args={[0.68, 0.42, 4]} />
          <meshPhysicalMaterial color={LUDO_HEX[c]} roughness={0.28} clearcoat={0.6} />
        </mesh>
      ))}
      <mesh position={[0, 0.58, 0]} castShadow>
        <sphereGeometry args={[0.28, 20, 20]} />
        <meshStandardMaterial color={BRASS} roughness={0.2} metalness={0.85} />
      </mesh>
    </group>
  );
}

// ── Pawn ──────────────────────────────────────────────────────────────────

function Pawn({
  color,
  target,
  movable,
  onPress,
}: {
  color: LudoColor;
  target: [number, number];
  movable: boolean;
  onPress?: () => void;
}) {
  const ref = useRef<THREE.Group>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const goal = useRef(new THREE.Vector3(target[0], 0, target[1]));
  useEffect(() => {
    goal.current.set(target[0], 0, target[1]);
  }, [target]);

  useFrame((state, dt) => {
    const g = ref.current;
    if (!g) return;
    const dist = g.position.distanceTo(new THREE.Vector3(goal.current.x, g.position.y, goal.current.z));
    g.position.x += (goal.current.x - g.position.x) * Math.min(1, dt * 9);
    g.position.z += (goal.current.z - g.position.z) * Math.min(1, dt * 9);
    const hop = dist > 0.05 ? Math.min(0.65, dist * 0.45) : 0;
    const bob = movable ? 0.12 + Math.sin(state.clock.elapsedTime * 7) * 0.08 : 0;
    g.position.y = 0.2 + hop + bob;

    if (ringRef.current && movable) {
      const s = 0.94 + Math.sin(state.clock.elapsedTime * 6) * 0.12;
      ringRef.current.scale.set(s, s, 1);
    }
  });

  return (
    <group ref={ref} position={[target[0], 0.2, target[1]]} onClick={movable ? onPress : undefined}>
      {/* Contact shadow */}
      <mesh position={[0, -0.01, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.42, 24]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.34} depthWrite={false} />
      </mesh>
      {movable ? (
        <mesh ref={ringRef} position={[0, -0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.44, 0.62, 32]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.9} depthWrite={false} />
        </mesh>
      ) : null}
      {/* Turned clearcoat crown pawn */}
      <mesh castShadow receiveShadow>
        <latheGeometry args={[PAWN_PROFILE, 28]} />
        <meshPhysicalMaterial
          color={LUDO_HEX[color]}
          roughness={0.2}
          metalness={0.08}
          clearcoat={0.92}
          clearcoatRoughness={0.08}
        />
      </mesh>
      {/* Gold collar ring */}
      <mesh position={[0, 0.52, 0]}>
        <torusGeometry args={[0.19, 0.022, 10, 24]} />
        <meshStandardMaterial color={BRASS} roughness={0.25} metalness={0.8} />
      </mesh>
    </group>
  );
}

// ── Dice ──────────────────────────────────────────────────────────────────

const PIP_POS: Record<number, Array<[number, number]>> = {
  1: [[0, 0]],
  2: [[-0.25, -0.25], [0.25, 0.25]],
  3: [[-0.25, -0.25], [0, 0], [0.25, 0.25]],
  4: [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]],
  5: [[-0.25, -0.25], [0.25, -0.25], [0, 0], [-0.25, 0.25], [0.25, 0.25]],
  6: [[-0.25, -0.28], [0.25, -0.28], [-0.25, 0], [0.25, 0], [-0.25, 0.28], [0.25, 0.28]],
};
const FACE_UP_ROTATION: Record<number, [number, number, number]> = {
  1: [0, 0, 0],
  6: [Math.PI, 0, 0],
  3: [0, 0, Math.PI / 2],
  4: [0, 0, -Math.PI / 2],
  2: [-Math.PI / 2, 0, 0],
  5: [Math.PI / 2, 0, 0],
};

function PipFace({
  value,
  rotation,
  offset,
}: {
  value: number;
  rotation: [number, number, number];
  offset: [number, number, number];
}) {
  return (
    <group rotation={rotation} position={offset}>
      {PIP_POS[value].map(([x, y], i) => (
        <mesh key={i} position={[x, y, 0.012]}>
          <circleGeometry args={[0.08, 18]} />
          <meshStandardMaterial color={value === 1 ? '#dc2626' : '#111827'} roughness={0.35} />
        </mesh>
      ))}
    </group>
  );
}

function Dice({
  value,
  version,
  position,
  canRoll,
  onPress,
}: {
  value: number | null;
  version: number;
  position: [number, number, number];
  canRoll: boolean;
  onPress?: () => void;
}) {
  const ref = useRef<THREE.Group>(null);
  const spin = useRef({ t: 1, from: version });
  useEffect(() => {
    if (version !== spin.current.from) {
      spin.current = { t: 0, from: version };
    }
  }, [version]);
  useFrame((state, dt) => {
    const g = ref.current;
    if (!g) return;
    if (spin.current.t < 1) {
      spin.current.t = Math.min(1, spin.current.t + dt * 1.6);
      const k = spin.current.t;
      g.rotation.x += dt * 15 * (1 - k);
      g.rotation.y += dt * 12 * (1 - k);
      g.position.y = position[1] + Math.sin(k * Math.PI) * 1.45;
      if (spin.current.t >= 1 && value) {
        const [rx, ry, rz] = FACE_UP_ROTATION[value];
        g.rotation.set(rx, ry, rz);
        g.position.y = position[1];
      }
    } else if (value) {
      const [rx, ry, rz] = FACE_UP_ROTATION[value];
      g.rotation.x += (rx - g.rotation.x) * 0.2;
      g.rotation.y += (ry - g.rotation.y) * 0.2;
      g.rotation.z += (rz - g.rotation.z) * 0.2;
      g.position.y = position[1] + (canRoll ? Math.sin(state.clock.elapsedTime * 5) * 0.14 : 0);
    } else {
      g.rotation.y += dt * 0.9;
      g.position.y = position[1] + (canRoll ? Math.sin(state.clock.elapsedTime * 5) * 0.14 : 0);
    }
  });
  const h = 0.52;
  return (
    <group ref={ref} position={position} onClick={onPress}>
      <mesh castShadow>
        <boxGeometry args={[1.04, 1.04, 1.04]} />
        <meshPhysicalMaterial
          color="#fffdf7"
          roughness={0.18}
          metalness={0.04}
          clearcoat={0.9}
          clearcoatRoughness={0.1}
        />
      </mesh>
      <PipFace value={1} rotation={[-Math.PI / 2, 0, 0]} offset={[0, h, 0]} />
      <PipFace value={6} rotation={[Math.PI / 2, 0, 0]} offset={[0, -h, 0]} />
      <PipFace value={3} rotation={[0, Math.PI / 2, 0]} offset={[h, 0, 0]} />
      <PipFace value={4} rotation={[0, -Math.PI / 2, 0]} offset={[-h, 0, 0]} />
      <PipFace value={2} rotation={[0, 0, 0]} offset={[0, 0, h]} />
      <PipFace value={5} rotation={[0, Math.PI, 0]} offset={[0, 0, -h]} />
    </group>
  );
}

// ── Scene ─────────────────────────────────────────────────────────────────

type Props = {
  state: LudoState;
  meId: string;
  myTurn: boolean;
  onMove: (tokenIndex: number) => void;
  onRoll: () => void;
};

export function LudoScene3D({ state, meId, myTurn, onMove, onRoll }: Props) {
  const myColor = state.colors[meId] ?? 'blue';
  const current = state.turnOrder[state.turnIndex];
  const currentColor = state.colors[current] ?? 'blue';
  const colorsInPlay = useMemo(() => new Set(Object.values(state.colors)), [state.colors]);

  const [dbx, dby] = BASE_ORIGIN[currentColor];
  const [dx, dz] = toWorld(dbx + 3, dby + 3);
  const canRoll = myTurn && state.phase === 'roll';

  return (
    <>
      <hemisphereLight args={['#fff3db', '#0c1424', 0.7]} />
      <directionalLight
        position={[7, 15, 6]}
        intensity={1.55}
        color="#fff7e8"
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-11}
        shadow-camera-right={11}
        shadow-camera-top={11}
        shadow-camera-bottom={-11}
        shadow-bias={-0.0004}
      />
      <directionalLight position={[-7, 8, -5]} intensity={0.45} color="#a5c8f0" />
      <pointLight position={[0, 8, 0]} intensity={0.4} distance={22} color="#fff0d0" />

      <group rotation={[0, VIEW_ROTATION[myColor], 0]}>
        <Board colorsInPlay={colorsInPlay} />
        {state.turnOrder.map((uid) =>
          state.tokens[uid].map((step, i) => {
            const color = state.colors[uid];
            const [cx, cy] = cellFor(color, step, i);
            const [wx, wz] = toWorld(cx, cy);
            const movable = myTurn && uid === meId && state.phase === 'move' && state.movable.includes(i);
            return (
              <Pawn
                key={`${uid}-${i}`}
                color={color}
                target={[wx, wz]}
                movable={movable}
                onPress={movable ? () => onMove(i) : undefined}
              />
            );
          }),
        )}
        <Dice
          value={state.dice}
          version={state.version}
          position={[dx, 1.35, dz]}
          canRoll={canRoll}
          onPress={canRoll ? onRoll : undefined}
        />
      </group>
    </>
  );
}

export const LUDO_CAMERA = { position: [0, 15.5, 13.5] as [number, number, number], fov: 42, near: 0.1, far: 100 };
