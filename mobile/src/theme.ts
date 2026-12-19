/** Sacred eSports platform palette — used by auth + in-app screens alike. */

export type ThemeId = 'black' | 'white' | 'lavender';

/** Stored user choice — `system` follows the OS light/dark setting. */
export type ThemePreference = ThemeId | 'system';

export type ThemeColors = {
  bg: string;
  surface: string;
  border: string;
  text: string;
  textMuted: string;
  textDim: string;
  chrome: string;
  chromeInk: string;
  link: string;
  danger: string;
  bubbleMine: string;
  bubbleTheirs: string;
  /** Text color INSIDE sent (mine) bubbles — separate from chromeInk so dark-theme bubbles get light text. */
  bubbleTextMine: string;
  /** High-contrast icon/action color on bg (always readable). */
  icon: string;
  watermarkOpacity: number;
  statusBar: 'light' | 'dark';
  /** Frosted chrome fill — headers, tab pill, drawer. */
  glassFill: string;
  /** Stronger frost for sheets/modals so type stays readable. */
  glassFillStrong: string;
  /** Hairline rim on glass panels. */
  glassBorder: string;
  /** Soft atmospheric orb behind the shell. */
  glassOrbA: string;
  glassOrbB: string;
  blurTint: 'dark' | 'light' | 'default';
};

/** Fixed palettes only — used by style tests that need a real color map. */
export const THEME_OPTIONS: Array<{
  id: ThemeId;
  label: string;
  swatch: string;
}> = [
  { id: 'black', label: 'Black', swatch: '#0a0a0c' },
  { id: 'white', label: 'White', swatch: '#f4f4f7' },
  { id: 'lavender', label: 'Lavender', swatch: '#ebe4f5' },
];

/** Picker rows in Settings — Automatic first, then the fixed palettes. */
export const THEME_PREFERENCE_OPTIONS: Array<{
  id: ThemePreference;
  label: string;
  swatch: string;
}> = [
  { id: 'system', label: 'Automatic', swatch: '#6b7280' },
  ...THEME_OPTIONS,
];

/** Map a stored preference + OS scheme onto a concrete palette. */
export function resolveThemeId(
  preference: ThemePreference,
  colorScheme: 'light' | 'dark' | null | undefined,
): ThemeId {
  if (preference !== 'system') return preference;
  return colorScheme === 'light' ? 'white' : 'black';
}

const PALETTES: Record<ThemeId, ThemeColors> = {
  black: {
    bg: '#0a0a0c',
    surface: 'rgba(255,255,255,0.08)',
    border: 'rgba(255,255,255,0.14)',
    text: '#f2f3f5',
    textMuted: '#9aa0a6',
    textDim: '#8b8f97',
    chrome: '#c9ccd1',
    chromeInk: '#0a0a0c',
    link: '#a8b0ff',
    danger: '#f87171',
    // Dark-theme chat: sent = dark navy, received = dark charcoal — both
    // clearly visible on the near-black bg with near-white text on each side.
    bubbleMine: '#1b3050',
    bubbleTheirs: '#1e2124',
    bubbleTextMine: '#e8ecf0',
    icon: '#f2f3f5',
    watermarkOpacity: 0.16,
    statusBar: 'light',
    glassFill: 'rgba(16,18,24,0.58)',
    glassFillStrong: 'rgba(12,14,20,0.82)',
    glassBorder: 'rgba(255,255,255,0.18)',
    glassOrbA: 'rgba(88,110,220,0.20)',
    glassOrbB: 'rgba(168,120,255,0.12)',
    blurTint: 'dark',
  },
  white: {
    bg: '#f4f4f7',
    surface: 'rgba(255,255,255,0.62)',
    border: 'rgba(22,23,28,0.12)',
    text: '#16171c',
    textMuted: '#5c616b',
    textDim: '#7a808c',
    chrome: '#2a2d36',
    chromeInk: '#f4f4f7',
    link: '#4a55c7',
    danger: '#dc2626',
    bubbleMine: '#2a2d36',
    bubbleTheirs: 'rgba(0,0,0,0.07)',
    bubbleTextMine: '#f4f4f7',
    icon: '#16171c',
    watermarkOpacity: 0.18,
    statusBar: 'dark',
    glassFill: 'rgba(255,255,255,0.58)',
    glassFillStrong: 'rgba(255,255,255,0.84)',
    glassBorder: 'rgba(22,23,28,0.12)',
    glassOrbA: 'rgba(90,110,210,0.16)',
    glassOrbB: 'rgba(160,140,220,0.12)',
    blurTint: 'light',
  },
  lavender: {
    bg: '#ebe4f5',
    surface: 'rgba(255,255,255,0.48)',
    border: 'rgba(70,40,120,0.16)',
    text: '#1f1830',
    textMuted: '#5e5474',
    textDim: '#7a7090',
    chrome: '#5b4a82',
    chromeInk: '#f6f1fc',
    link: '#5b4a82',
    danger: '#c0392b',
    bubbleMine: '#5b4a82',
    bubbleTheirs: 'rgba(70,40,120,0.12)',
    bubbleTextMine: '#f6f1fc',
    icon: '#1f1830',
    watermarkOpacity: 0.16,
    statusBar: 'dark',
    glassFill: 'rgba(246,241,252,0.58)',
    glassFillStrong: 'rgba(246,241,252,0.86)',
    glassBorder: 'rgba(70,40,120,0.16)',
    glassOrbA: 'rgba(120,90,190,0.18)',
    glassOrbB: 'rgba(180,140,220,0.14)',
    blurTint: 'light',
  },
};

/** Mutable current theme — prefer useTheme() for live UI (StyleSheet.create freezes values). */
let currentId: ThemeId = 'black';

export function getThemeId(): ThemeId {
  return currentId;
}

export function setThemeId(id: ThemeId) {
  currentId = id;
}

export function getThemeColors(id: ThemeId = currentId): ThemeColors {
  return PALETTES[id] ?? PALETTES.black;
}

/** Backward-compatible static export — tracks current theme via getters. */
export const colors: ThemeColors = new Proxy({} as ThemeColors, {
  get(_target, prop: keyof ThemeColors) {
    return getThemeColors()[prop];
  },
});
