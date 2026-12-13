import { jsx as _jsx } from "react/jsx-runtime";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, } from 'react';
import { applyThemeToDocument, loadThemePreference, persistThemePreference, resolveThemeId, } from './theme';
const ThemeContext = createContext(null);
function systemScheme() {
    if (typeof window === 'undefined')
        return 'dark';
    return window.matchMedia('(prefers-color-scheme: light)').matches
        ? 'light'
        : 'dark';
}
export function ThemeProvider({ children }) {
    const [preference, setPreference] = useState(() => loadThemePreference());
    const [scheme, setScheme] = useState(systemScheme);
    useEffect(() => {
        const mq = window.matchMedia('(prefers-color-scheme: light)');
        const onChange = () => setScheme(mq.matches ? 'light' : 'dark');
        onChange();
        mq.addEventListener('change', onChange);
        return () => mq.removeEventListener('change', onChange);
    }, []);
    const themeId = useMemo(() => resolveThemeId(preference, scheme), [preference, scheme]);
    useEffect(() => {
        applyThemeToDocument(themeId, preference);
    }, [themeId, preference]);
    const setTheme = useCallback((id) => {
        setPreference(id);
        persistThemePreference(id);
    }, []);
    const value = useMemo(() => ({ preference, themeId, setTheme }), [preference, themeId, setTheme]);
    return (_jsx(ThemeContext.Provider, { value: value, children: children }));
}
export function useTheme() {
    const ctx = useContext(ThemeContext);
    if (!ctx)
        throw new Error('useTheme must be used within ThemeProvider');
    return ctx;
}
