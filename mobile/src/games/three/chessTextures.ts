import * as THREE from 'three';

/**
 * Pure-JS procedural DataTextures for the 3D chess board and pieces.
 *
 * expo-gl on Android/iOS has no HTML5 2D <canvas> DOM API, so DataTexture
 * with RGBA byte buffers is used everywhere — zero external asset files and
 * works identically on native GL and web.
 */

const TEX_SIZE = 128;

function fract(x: number): number {
  return x - Math.floor(x);
}

function hash2(x: number, y: number): number {
  return fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453123);
}

function smoothNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number): number {
  return (
    0.55 * smoothNoise(x, y) +
    0.3 * smoothNoise(x * 2.1, y * 2.1) +
    0.15 * smoothNoise(x * 4.3, y * 4.3)
  );
}

function makeGreyTexture(
  sample: (u: number, v: number) => number,
  repeat = 1,
): THREE.DataTexture {
  const data = new Uint8Array(TEX_SIZE * TEX_SIZE * 4);
  for (let y = 0; y < TEX_SIZE; y++) {
    for (let x = 0; x < TEX_SIZE; x++) {
      const lum = Math.max(0, Math.min(255, Math.round(sample(x / TEX_SIZE, y / TEX_SIZE) * 255)));
      const idx = (y * TEX_SIZE + x) * 4;
      data[idx] = lum;
      data[idx + 1] = lum;
      data[idx + 2] = lum;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, TEX_SIZE, TEX_SIZE, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

let cachedWoodTex: THREE.DataTexture | null = null;
let cachedLightMarbleTex: THREE.DataTexture | null = null;
let cachedDarkMarbleTex: THREE.DataTexture | null = null;

/** Warm directional wood-grain multiplier (multiplied against material color). */
export function getWoodGrainTexture(): THREE.DataTexture {
  if (!cachedWoodTex) {
    cachedWoodTex = makeGreyTexture((u, v) => {
      const warp = fbm(u * 4, v * 12) * 1.4;
      const rings = 0.5 + 0.5 * Math.sin((v * 18 + warp) * Math.PI);
      const fine = smoothNoise(u * 48, v * 8);
      return 0.74 + rings * 0.2 + fine * 0.08;
    });
  }
  return cachedWoodTex;
}

/** Subtle Carrara marble veining for light squares and white pieces. */
export function getLightMarbleTexture(): THREE.DataTexture {
  if (!cachedLightMarbleTex) {
    cachedLightMarbleTex = makeGreyTexture((u, v) => {
      const n = fbm(u * 5.5, v * 5.5);
      const vein = Math.pow(Math.abs(Math.sin((u * 2.4 + v * 1.7 + n * 2.8) * Math.PI)), 0.35);
      return 0.84 + vein * 0.16;
    });
  }
  return cachedLightMarbleTex;
}

/** Subtle dark obsidian marble veining for black pieces. */
export function getDarkMarbleTexture(): THREE.DataTexture {
  if (!cachedDarkMarbleTex) {
    cachedDarkMarbleTex = makeGreyTexture((u, v) => {
      const n = fbm(u * 6, v * 6);
      const vein = Math.pow(Math.abs(Math.sin((u * 2.1 - v * 2.2 + n * 2.5) * Math.PI)), 0.45);
      return 0.7 + vein * 0.3;
    });
  }
  return cachedDarkMarbleTex;
}

/** 5x7 crisp bitmap font for board coordinates A-H and 1-8. */
const GLYPHS: Record<string, string[]> = {
  a: ['.....', '..#..', '.#.#.', '#...#', '#####', '#...#', '#...#'],
  b: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  c: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  d: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  e: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  f: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  g: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.'],
  h: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '..##.', '.#...', '#....', '#####'],
  '3': ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  '4': ['#...#', '#...#', '#...#', '#####', '....#', '....#', '....#'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
};

const glyphTexCache = new Map<string, THREE.DataTexture>();

/** Crisp cream/gold coordinate texture for one character on the wood frame. */
export function getCoordGlyphTexture(char: string): THREE.DataTexture {
  const key = char.toLowerCase();
  const cached = glyphTexCache.get(key);
  if (cached) return cached;

  const size = 32;
  const data = new Uint8Array(size * size * 4);
  const rows = GLYPHS[key] ?? GLYPHS['1'];
  // 5x7 glyph scaled 3x (15x21) centered in 32x32
  const scale = 3;
  const ox = Math.floor((size - 5 * scale) / 2);
  const oy = Math.floor((size - 7 * scale) / 2);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const gx = Math.floor((px - ox) / scale);
      const gy = Math.floor((py - oy) / scale);
      const hit =
        gx >= 0 && gx < 5 && gy >= 0 && gy < 7 && rows[gy][gx] === '#';
      const idx = (py * size + px) * 4;
      data[idx] = 246;
      data[idx + 1] = 234;
      data[idx + 2] = 208;
      data[idx + 3] = hit ? 235 : 0;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  glyphTexCache.set(key, tex);
  return tex;
}
