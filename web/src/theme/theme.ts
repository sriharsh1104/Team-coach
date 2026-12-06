/** Sacred eSports platform palette — mirrors mobile/src/theme.ts. */

export type ThemeId = 'black' | 'white' | 'lavender';

/** Stored user choice — `system` follows the OS light/dark setting. */
export type ThemePreference = ThemeId | 'system';

export const THEME_OPTIONS: Array<{
  id: ThemeId;
  label: string;
  swatch: string;
}> = [
  { id: 'black', label: 'Black', swatch: '#0a0a0c' },
  { id: 'white', label: 'White', swatch: '#f4f4f7' },
  { id: 'lavender', label: 'Lavender', swatch: '#ebe4f5' },
];

export const THEME_PREFERENCE_OPTIONS: Array<{
  id: ThemePreference;
  label: string;
  swatch: string;
}> = [
  { id: 'system', label: 'Automatic', swatch: '#6b7280' },
  ...THEME_OPTIONS,
];

export function resolveThemeId(
  preference: ThemePreference,
  colorScheme: 'light' | 'dark' | null | undefined,
): ThemeId {
  if (preference !== 'system') return preference;
  return colorScheme === 'light' ? 'white' : 'black';
}

const STORAGE_KEY = 'ses.themePreference';

export function loadThemePreference(): ThemePreference {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (
      raw === 'system' ||
      raw === 'black' ||
      raw === 'white' ||
      raw === 'lavender'
    ) {
      return raw;
    }
  } catch {
    /* private mode */
  }
  return 'system';
}

export function persistThemePreference(id: ThemePreference) {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    /* private mode */
  }
}

export function applyThemeToDocument(
  id: ThemeId,
  preference: ThemePreference = id,
) {
  document.documentElement.setAttribute('data-theme', id);
  const scheme = id === 'black' ? 'dark' : 'light';
  document.documentElement.style.colorScheme = scheme;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.setAttribute(
      'content',
      preference === 'system' ? 'light dark' : scheme,
    );
  }
}
