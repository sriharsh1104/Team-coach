import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  formatAppDateTime,
  formatDateOnly,
  formatTimeOnly,
  type DateFormatId,
  type TimeFormatId,
} from './formats';

const DATE_KEY = 'ses.dateFormat';
const TIME_KEY = 'ses.timeFormat';

function loadDateFormat(): DateFormatId {
  try {
    const raw = localStorage.getItem(DATE_KEY);
    if (raw === 'dmy' || raw === 'mdy' || raw === 'ymd') return raw;
  } catch {
    /* private mode */
  }
  return 'dmy';
}

function loadTimeFormat(): TimeFormatId {
  try {
    const raw = localStorage.getItem(TIME_KEY);
    if (raw === 'h12' || raw === 'h24') return raw;
  } catch {
    /* private mode */
  }
  return 'h12';
}

type DateTimeFormatContextValue = {
  dateFormat: DateFormatId;
  timeFormat: TimeFormatId;
  setDateFormat: (id: DateFormatId) => void;
  setTimeFormat: (id: TimeFormatId) => void;
  formatDate: (value: Date | string | number) => string;
  formatTime: (value: Date | string | number) => string;
  formatDateTime: (value: Date | string | number) => string;
};

const DateTimeFormatContext = createContext<DateTimeFormatContextValue | null>(
  null,
);

export function DateTimeFormatProvider({ children }: { children: ReactNode }) {
  const [dateFormat, setDateFormatState] = useState<DateFormatId>(loadDateFormat);
  const [timeFormat, setTimeFormatState] = useState<TimeFormatId>(loadTimeFormat);

  const setDateFormat = useCallback((id: DateFormatId) => {
    setDateFormatState(id);
    try {
      localStorage.setItem(DATE_KEY, id);
    } catch {
      /* private mode */
    }
  }, []);

  const setTimeFormat = useCallback((id: TimeFormatId) => {
    setTimeFormatState(id);
    try {
      localStorage.setItem(TIME_KEY, id);
    } catch {
      /* private mode */
    }
  }, []);

  const value = useMemo<DateTimeFormatContextValue>(
    () => ({
      dateFormat,
      timeFormat,
      setDateFormat,
      setTimeFormat,
      formatDate: (v) => formatDateOnly(v, dateFormat),
      formatTime: (v) => formatTimeOnly(v, timeFormat),
      formatDateTime: (v) => formatAppDateTime(v, dateFormat, timeFormat),
    }),
    [dateFormat, timeFormat, setDateFormat, setTimeFormat],
  );

  return (
    <DateTimeFormatContext.Provider value={value}>
      {children}
    </DateTimeFormatContext.Provider>
  );
}

export function useDateTimeFormat() {
  const ctx = useContext(DateTimeFormatContext);
  if (!ctx) {
    throw new Error(
      'useDateTimeFormat must be used within DateTimeFormatProvider',
    );
  }
  return ctx;
}
