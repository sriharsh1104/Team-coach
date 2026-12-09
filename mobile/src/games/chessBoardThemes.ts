import { Platform } from 'react-native';

export type ChessBoardThemeId = 'classic' | 'walnut' | 'emerald' | 'slate';

export type ChessBoardTheme = {
  id: ChessBoardThemeId;
  name: string;
  /** 2D grid. */
  squareLight: string;
  squareDark: string;
  /** 3D scene — a touch darker than the 2D pair reads better under the
   * scene's own lighting, which the flat 2D grid doesn't have. */
  squareLight3d: string;
  squareDark3d: string;
  frame3d: string;
};

export const CHESS_BOARD_THEMES: ChessBoardTheme[] = [
  {
    id: 'classic',
    name: 'Classic',
    squareLight: '#e2d5c1',
    squareDark: '#7c583c',
    squareLight3d: '#eadbba',
    squareDark3d: '#6f5138',
    frame3d: '#2f2017',
  },
  {
    id: 'walnut',
    name: 'Walnut',
    squareLight: '#e8d2a0',
    squareDark: '#8b5a2b',
    squareLight3d: '#f0dcae',
    squareDark3d: '#7a4a21',
    frame3d: '#3b2814',
  },
  {
    id: 'emerald',
    name: 'Emerald',
    squareLight: '#eeeed2',
    squareDark: '#769656',
    squareLight3d: '#eeeed2',
    squareDark3d: '#6b8e4e',
    frame3d: '#2b3a22',
  },
  {
    id: 'slate',
    name: 'Slate',
    squareLight: '#dbe3ec',
    squareDark: '#4a6fa5',
    squareLight3d: '#dbe3ec',
    squareDark3d: '#44648f',
    frame3d: '#1e293b',
  },
];

export const DEFAULT_CHESS_BOARD_THEME = CHESS_BOARD_THEMES[0];

export function chessBoardThemeById(id: string | null | undefined): ChessBoardTheme {
  return CHESS_BOARD_THEMES.find((t) => t.id === id) ?? DEFAULT_CHESS_BOARD_THEME;
}

/** Per-device preference — same storage convention as gameVoicePrefs.ts. */
const BOARD_THEME_STORAGE_KEY = 'team-coach.chessBoardTheme';

function readNativeStore() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-secure-store') as typeof import('expo-secure-store');
}

export async function loadChessBoardTheme(): Promise<ChessBoardThemeId> {
  try {
    const raw =
      Platform.OS === 'web'
        ? localStorage.getItem(BOARD_THEME_STORAGE_KEY)
        : await readNativeStore().getItemAsync(BOARD_THEME_STORAGE_KEY);
    return chessBoardThemeById(raw).id;
  } catch {
    return DEFAULT_CHESS_BOARD_THEME.id;
  }
}

export async function setChessBoardTheme(id: ChessBoardThemeId): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      localStorage.setItem(BOARD_THEME_STORAGE_KEY, id);
      return;
    }
    const SecureStore = readNativeStore();
    await SecureStore.setItemAsync(BOARD_THEME_STORAGE_KEY, id, {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
    });
  } catch {
    /* ignore — worst case the pick doesn't persist across launches */
  }
}
