import { useEffect, useId, useState } from 'react';

function pad(n: number) {
  return String(n).padStart(2, '0');
}

function parseLocal(value: string): Date {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

function toLocalValue(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function toDateInput(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function hour12Of(date: Date) {
  const h = date.getHours() % 12;
  return h === 0 ? 12 : h;
}

function periodOf(date: Date): 'AM' | 'PM' {
  return date.getHours() >= 12 ? 'PM' : 'AM';
}

function withDate(base: Date, ymd: string) {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return base;
  const next = new Date(base);
  next.setFullYear(y, m - 1, d);
  return next;
}

function withTime(
  base: Date,
  hour12: number,
  minute: number,
  period: 'AM' | 'PM',
) {
  const next = new Date(base);
  let hours24 = hour12 % 12;
  if (period === 'PM') hours24 += 12;
  next.setHours(hours24, minute, 0, 0);
  return next;
}

/**
 * Date chip + separate hour / minute / AM·PM — same interaction model as
 * mobile ScheduleDateTimeField (avoids the bulky datetime-local calendar).
 */
export function ScheduleDateTimeField({
  id,
  label,
  value,
  onChange,
}: {
  id?: string;
  label: string;
  /** `YYYY-MM-DDTHH:mm` local wall time */
  value: string;
  onChange: (next: string) => void;
}) {
  const autoId = useId();
  const dateId = id ?? `sched-date-${autoId}`;
  const hourId = `${dateId}-hour`;
  const minuteId = `${dateId}-minute`;
  const date = parseLocal(value);
  const [hourText, setHourText] = useState(String(hour12Of(date)));
  const [minuteText, setMinuteText] = useState(pad(date.getMinutes()));

  useEffect(() => {
    const next = parseLocal(value);
    setHourText(String(hour12Of(next)));
    setMinuteText(pad(next.getMinutes()));
  }, [value]);

  const commit = (next: Date) => onChange(toLocalValue(next));

  const applyHour = (text: string) => {
    const digits = text.replace(/[^0-9]/g, '').slice(0, 2);
    setHourText(digits);
    const parsed = parseInt(digits, 10);
    if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 12) {
      commit(withTime(date, parsed, date.getMinutes(), periodOf(date)));
    }
  };

  const applyMinute = (text: string) => {
    const digits = text.replace(/[^0-9]/g, '').slice(0, 2);
    setMinuteText(digits);
    const parsed = parseInt(digits, 10);
    if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 59) {
      commit(withTime(date, hour12Of(date), parsed, periodOf(date)));
    }
  };

  const blurHour = () => {
    const parsed = Math.min(12, Math.max(1, parseInt(hourText, 10) || 12));
    setHourText(String(parsed));
    commit(withTime(date, parsed, date.getMinutes(), periodOf(date)));
  };

  const blurMinute = () => {
    const parsed = Math.min(59, Math.max(0, parseInt(minuteText, 10) || 0));
    setMinuteText(pad(parsed));
    commit(withTime(date, hour12Of(date), parsed, periodOf(date)));
  };

  const period = periodOf(date);
  const preview = date.toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

  const timeLabelId = `${dateId}-time`;

  return (
    <div className="sched-dt">
      <span className="sched-dt-label">{label}</span>
      <div className="sched-dt-grid">
        <div className="sched-dt-col">
          <label className="sched-dt-sub" htmlFor={dateId}>
            Date
          </label>
          <input
            id={dateId}
            className="sched-dt-date"
            type="date"
            name={`${dateId}-date`}
            value={toDateInput(date)}
            onChange={(e) => commit(withDate(date, e.target.value))}
            required
          />
        </div>
        <div className="sched-dt-col">
          <span className="sched-dt-sub" id={timeLabelId}>
            Time
          </span>
          <div className="sched-dt-time" role="group" aria-labelledby={timeLabelId}>
            <input
              id={hourId}
              className="sched-dt-num"
              inputMode="numeric"
              maxLength={2}
              value={hourText}
              onChange={(e) => applyHour(e.target.value)}
              onBlur={blurHour}
              aria-label={`${label} hour`}
            />
            <span className="sched-dt-colon" aria-hidden="true">
              :
            </span>
            <input
              id={minuteId}
              className="sched-dt-num"
              inputMode="numeric"
              maxLength={2}
              value={minuteText}
              onChange={(e) => applyMinute(e.target.value)}
              onBlur={blurMinute}
              aria-label={`${label} minutes`}
            />
            <div className="sched-dt-period" role="group" aria-label="AM or PM">
              {(['AM', 'PM'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`sched-dt-period-btn${period === p ? ' is-active' : ''}`}
                  onClick={() =>
                    commit(withTime(date, hour12Of(date), date.getMinutes(), p))
                  }
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <p className="muted sched-dt-preview">{preview}</p>
    </div>
  );
}
