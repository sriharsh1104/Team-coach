/** Sacred eSports platform palette — mirrors mobile/src/theme.ts. */
export const THEME_OPTIONS = [
    { id: 'black', label: 'Black', swatch: '#0a0a0c' },
    { id: 'white', label: 'White', swatch: '#f4f4f7' },
    { id: 'lavender', label: 'Lavender', swatch: '#ebe4f5' },
];
export const THEME_PREFERENCE_OPTIONS = [
    { id: 'system', label: 'Automatic', swatch: '#6b7280' },
    ...THEME_OPTIONS,
];
export function resolveThemeId(preference, colorScheme) {
    if (preference !== 'system')
        return preference;
    return colorScheme === 'light' ? 'white' : 'black';
}
const STORAGE_KEY = 'ses.themePreference';
export function loadThemePreference() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw === 'system' ||
            raw === 'black' ||
            raw === 'white' ||
            raw === 'lavender') {
            return raw;
        }
    }
    catch {
        /* private mode */
    }
    return 'system';
}
export function persistThemePreference(id) {
    try {
        localStorage.setItem(STORAGE_KEY, id);
    }
    catch {
        /* private mode */
    }
}
export function applyThemeToDocument(id, preference = id) {
    document.documentElement.setAttribute('data-theme', id);
    const scheme = id === 'black' ? 'dark' : 'light';
    document.documentElement.style.colorScheme = scheme;
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) {
        meta.setAttribute('content', preference === 'system' ? 'light dark' : scheme);
    }
}
