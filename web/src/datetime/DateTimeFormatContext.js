import { jsx as _jsx } from "react/jsx-runtime";
import { createContext, useCallback, useContext, useMemo, useState, } from 'react';
import { formatAppDateTime, formatDateOnly, formatTimeOnly, } from './formats';
const DATE_KEY = 'ses.dateFormat';
const TIME_KEY = 'ses.timeFormat';
function loadDateFormat() {
    try {
        const raw = localStorage.getItem(DATE_KEY);
        if (raw === 'dmy' || raw === 'mdy' || raw === 'ymd')
            return raw;
    }
    catch {
        /* private mode */
    }
    return 'dmy';
}
function loadTimeFormat() {
    try {
        const raw = localStorage.getItem(TIME_KEY);
        if (raw === 'h12' || raw === 'h24')
            return raw;
    }
    catch {
        /* private mode */
    }
    return 'h12';
}
const DateTimeFormatContext = createContext(null);
export function DateTimeFormatProvider({ children }) {
    const [dateFormat, setDateFormatState] = useState(loadDateFormat);
    const [timeFormat, setTimeFormatState] = useState(loadTimeFormat);
    const setDateFormat = useCallback((id) => {
        setDateFormatState(id);
        try {
            localStorage.setItem(DATE_KEY, id);
        }
        catch {
            /* private mode */
        }
    }, []);
    const setTimeFormat = useCallback((id) => {
        setTimeFormatState(id);
        try {
            localStorage.setItem(TIME_KEY, id);
        }
        catch {
            /* private mode */
        }
    }, []);
    const value = useMemo(() => ({
        dateFormat,
        timeFormat,
        setDateFormat,
        setTimeFormat,
        formatDate: (v) => formatDateOnly(v, dateFormat),
        formatTime: (v) => formatTimeOnly(v, timeFormat),
        formatDateTime: (v) => formatAppDateTime(v, dateFormat, timeFormat),
    }), [dateFormat, timeFormat, setDateFormat, setTimeFormat]);
    return (_jsx(DateTimeFormatContext.Provider, { value: value, children: children }));
}
export function useDateTimeFormat() {
    const ctx = useContext(DateTimeFormatContext);
    if (!ctx) {
        throw new Error('useDateTimeFormat must be used within DateTimeFormatProvider');
    }
    return ctx;
}
