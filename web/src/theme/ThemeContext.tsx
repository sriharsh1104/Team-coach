import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  applyThemeToDocument,
  loadThemePreference,
  persistThemePreference,
  resolveThemeId,
  type ThemeId,
  type ThemePreference,
} from './theme';

type ThemeContextValue = {
  preference: ThemePreference;
  themeId: ThemeId;
  setTheme: (id: ThemePreference) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function systemScheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'dark';
  return window.matchMedia('(prefers-color-scheme: light)').matches
    ? 'light'
    : 'dark';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState<ThemePreference>(() =>
    loadThemePreference(),
  );
  const [scheme, setScheme] = useState<'light' | 'dark'>(systemScheme);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => setScheme(mq.matches ? 'light' : 'dark');
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const themeId = useMemo(
    () => resolveThemeId(preference, scheme),
    [preference, scheme],
  );

  useEffect(() => {
    applyThemeToDocument(themeId, preference);
  }, [themeId, preference]);

  const setTheme = useCallback((id: ThemePreference) => {
    setPreference(id);
    persistThemePreference(id);
  }, []);

  const value = useMemo(
    () => ({ preference, themeId, setTheme }),
    [preference, themeId, setTheme],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
