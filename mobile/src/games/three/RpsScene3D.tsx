import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber/native';
import * as THREE from 'three';
import { RpsChoice } from '../../api/games';

/**
 * 3D Stone-Paper-Scissors: dual neon-lit arcade stage with fighter cuffs,
 * rounded sculpted hands, dramatic rim spotlights, and an impact shockwave
 * ring on reveal.
 */

const SKIN = '#f3c9a0';
const SKIN_DARK = '#d9a77d';
const LEFT_ACCENT = '#38bdf8';
const RIGHT_ACCENT = '#fb7185';
const GOLD = '#fbbf24';

type Pose = RpsChoice | 'fist';

function fingerCurl(pose: Pose, finger: number): number {
  switch (pose) {
    case 'paper':
      return 0;
    case 'scissors':
      return finger <= 1 ? 0 : 1;
    default:
      return 1;
  }
}
function fingerSpread(pose: Pose, finger: number): number {
  if (pose === 'scissors') return finger === 0 ? 0.28 : finger === 1 ? -0.28 : 0;
  if (pose === 'paper') return (1.5 - finger) * 0.12;
  return 0;
}

/** Rounded palm built once so hands look sculpted rather than boxy bricks. */
function buildPalmGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  const w = 0.72;
  const h = 0.7;
  const r = 0.2;
  s.moveTo(-w + r, -h);
  s.lineTo(w - r, -h);
  s.quadraticCurveTo(w, -h, w, -h + r);
  s.lineTo(w, h - r);
  s.quadraticCurveTo(w, h, w - r, h);
  s.lineTo(-w + r, h);
  s.quadraticCurveTo(-w, h, -w, h - r);
  s.lineTo(-w, -h + r);
  s.quadraticCurveTo(-w, -h, -w + r, -h);

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.42,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.08,
    bevelSegments: 3,
    curveSegments: 10,
  });
  geo.translate(0, 0, -0.21);
  geo.computeVertexNormals();
  return geo;
}

const PALM_GEO = buildPalmGeometry();

function Finger({ index, pose }: { index: number; pose: Pose }) {
  const base = useRef<THREE.Group>(null);
  const mid = useRef<THREE.Group>(null);
  const curlRef = useRef(fingerCurl(pose, index));
  const spreadRef = useRef(fingerSpread(pose, index));
  useEffect(() => {
    curlRef.current = fingerCurl(pose, index);
    spreadRef.current = fingerSpread(pose, index);
  }, [pose, index]);
  useFrame(() => {
    const b = base.current;
    const m = mid.current;
    if (!b || !m) return;
    const curl = curlRef.current;
    b.rotation.x += (curl * 1.35 - b.rotation.x) * 0.2;
    b.rotation.z += (spreadRef.current - b.rotation.z) * 0.2;
    m.rotation.x += (curl * 1.6 - m.rotation.x) * 0.2;
  });
  const x = (index - 1.5) * 0.34;
  const len = index === 3 ? 0.55 : index === 0 ? 0.62 : 0.7;
  return (
    <group position={[x, 0.7, 0]}>
      {/* Knuckle */}
      <mesh>
        <sphereGeometry args={[0.15, 12, 12]} />
        <meshPhysicalMaterial color={SKIN} roughness={0.48} clearcoat={0.28} />
      </mesh>
      <group ref={base}>
        <mesh position={[0, len / 2, 0]} castShadow>
          <capsuleGeometry args={[0.14, len, 6, 12]} />
          <meshPhysicalMaterial color={SKIN} roughness={0.48} clearcoat={0.28} />
        </mesh>
        <group ref={mid} position={[0, len, 0]}>
          <mesh position={[0, 0.26, 0]} castShadow>
            <capsuleGeometry args={[0.13, 0.5, 6, 12]} />
            <meshPhysicalMaterial color={SKIN} roughness={0.48} clearcoat={0.28} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

function Thumb({ pose }: { pose: Pose }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const open = pose === 'paper' ? 0.9 : 0.25;
    g.rotation.z += (open - g.rotation.z) * 0.2;
    g.rotation.y += ((pose === 'paper' ? 0 : -0.6) - g.rotation.y) * 0.2;
  });
  return (
    <group ref={ref} position={[-0.72, 0.1, 0.12]}>
      <mesh position={[-0.22, 0.2, 0]} rotation={[0, 0, 0.7]} castShadow>
        <capsuleGeometry args={[0.15, 0.6, 6, 12]} />
        <meshPhysicalMaterial color={SKIN} roughness={0.48} clearcoat={0.28} />
      </mesh>
    </group>
  );
}

function Hand({
  pose,
  mirrored,
  pump,
  dim,
  accent,
}: {
  pose: Pose;
  mirrored: boolean;
  pump: number;
  dim: boolean;
  accent: string;
}) {
  const ref = useRef<THREE.Group>(null);
  useFrame((state) => {
    const g = ref.current;
    if (!g) return;
    const shake = pump < 1 ? Math.abs(Math.sin(pump * Math.PI * 3)) * 0.95 : 0;
    const idle = Math.sin(state.clock.elapsedTime * 1.8 + (mirrored ? 0 : 1.2)) * 0.06;
    g.position.y = -0.22 + shake + idle;
    g.rotation.x = -0.34 + shake * 0.26;
    const s = dim ? 0.9 : 1;
    g.scale.set(
      (mirrored ? -1 : 1) * (Math.abs(g.scale.x) + (s - Math.abs(g.scale.x)) * 0.15),
      g.scale.y + (s - g.scale.y) * 0.15,
      g.scale.z + (s - g.scale.z) * 0.15,
    );
  });
  return (
    <group
      ref={ref}
      position={[mirrored ? -2.05 : 2.05, -0.22, 0]}
      rotation={[-0.34, mirrored ? 0.56 : -0.56, 0]}
      scale={mirrored ? [-1, 1, 1] : [1, 1, 1]}
    >
      {/* Wrist & team cuff */}
      <mesh position={[0, -1.22, 0]} castShadow>
        <cylinderGeometry args={[0.54, 0.62, 1.35, 24]} />
        <meshStandardMaterial color={SKIN_DARK} roughness={0.62} />
      </mesh>
      <mesh position={[0, -0.82, 0]} castShadow>
        <cylinderGeometry args={[0.62, 0.64, 0.34, 24]} />
        <meshStandardMaterial
          color={accent}
          emissive={accent}
          emissiveIntensity={0.28}
          roughness={0.32}
          metalness={0.35}
        />
      </mesh>
      <mesh position={[0, -0.64, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.61, 0.035, 10, 28]} />
        <meshStandardMaterial color={GOLD} roughness={0.25} metalness={0.8} />
      </mesh>

      {/* Sculpted palm */}
      <mesh geometry={PALM_GEO} castShadow receiveShadow>
        <meshPhysicalMaterial color={SKIN} roughness={0.48} clearcoat={0.28} />
      </mesh>
      {[0, 1, 2, 3].map((i) => (
        <Finger key={i} index={i} pose={pose} />
      ))}
      <Thumb pose={pose} />
    </group>
  );
}

/** Expanding neon shockwave ring when a round reveal hits. */
function ImpactWave({ burstRef, color }: { burstRef: React.MutableRefObject<number>; color: string }) {
  const ringRef = useRef<THREE.Mesh>(null);
  const matRef = useRef<THREE.MeshBasicMaterial>(null);
  useFrame((_, dt) => {
    if (burstRef.current <= 0) {
      if (ringRef.current) ringRef.current.visible = false;
      return;
    }
    burstRef.current = Math.max(0, burstRef.current - dt * 1.9);
    const p = 1 - burstRef.current;
    if (ringRef.current && matRef.current) {
      ringRef.current.visible = true;
      const s = 0.5 + p * 4.2;
      ringRef.current.scale.set(s, s, 1);
      matRef.current.opacity = (1 - p) * 0.75;
    }
  });
  return (
    <mesh ref={ringRef} position={[0, -2.05, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
      <ringGeometry args={[0.72, 0.96, 48]} />
      <meshBasicMaterial ref={matRef} color={color} transparent opacity={0} depthWrite={false} />
    </mesh>
  );
}

type Props = {
  myPose: Pose;
  oppPose: Pose;
  shakeKey: string;
  onShakeDone?: () => void;
  winner: 'me' | 'opp' | null;
};

export function RpsScene3D({ myPose, oppPose, shakeKey, onShakeDone, winner }: Props) {
  const pump = useRef(1);
  const burst = useRef(0);
  const lastKey = useRef(shakeKey);
  const shownRef = useRef<{ my: Pose; opp: Pose }>({ my: 'fist', opp: 'fist' });
  const [, force] = React.useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    if (shakeKey !== lastKey.current) {
      lastKey.current = shakeKey;
      pump.current = 0;
      shownRef.current = { my: 'fist', opp: 'fist' };
      force();
    }
  }, [shakeKey]);

  useFrame((_, dt) => {
    if (pump.current < 1) {
      pump.current = Math.min(1, pump.current + dt / 1.1);
      if (pump.current >= 1) {
        shownRef.current = { my: myPose, opp: oppPose };
        burst.current = 1;
        force();
        onShakeDone?.();
      }
    } else if (shownRef.current.my !== myPose || shownRef.current.opp !== oppPose) {
      shownRef.current = { my: myPose, opp: oppPose };
      force();
    }
  });

  const waveColor = useMemo(
    () => (winner === 'me' ? LEFT_ACCENT : winner === 'opp' ? RIGHT_ACCENT : GOLD),
    [winner],
  );

  return (
    <>
      <hemisphereLight args={['#e0f2fe', '#090d16', 0.65]} />
      <directionalLight position={[3, 7, 5]} intensity={1.35} castShadow />
      {/* Dual fighter rim lights */}
      <pointLight position={[-4.5, 2.5, 2]} intensity={1.4} distance={12} color={LEFT_ACCENT} />
      <pointLight position={[4.5, 2.5, 2]} intensity={1.4} distance={12} color={RIGHT_ACCENT} />

      {/* Neon arcade stage pedestal */}
      <mesh position={[0, -2.3, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[24, 16]} />
        <meshStandardMaterial color="#0b101b" roughness={0.92} />
      </mesh>
      <mesh position={[0, -2.14, 0]} receiveShadow>
        <cylinderGeometry args={[3.9, 4.2, 0.28, 32]} />
        <meshStandardMaterial color="#162033" roughness={0.45} metalness={0.35} />
      </mesh>
      <mesh position={[0, -1.99, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[3.65, 3.88, 48]} />
        <meshBasicMaterial color={waveColor} transparent opacity={0.55} />
      </mesh>

      <ImpactWave burstRef={burst} color={waveColor} />

      <Hand
        pose={shownRef.current.my}
        mirrored
        pump={pump.current}
        dim={winner === 'opp'}
        accent={LEFT_ACCENT}
      />
      <Hand
        pose={shownRef.current.opp}
        mirrored={false}
        pump={pump.current}
        dim={winner === 'me'}
        accent={RIGHT_ACCENT}
      />
    </>
  );
}

export const RPS_CAMERA = { position: [0, 1.4, 7.2] as [number, number, number], fov: 40, near: 0.1, far: 60 };
