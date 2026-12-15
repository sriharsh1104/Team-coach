import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { isAdminHost } from '../../admin/adminHost';
import { useAuth } from '../../auth/AuthContext';
import { useDateTimeFormat } from '../../datetime/DateTimeFormatContext';
import {
  DATE_FORMAT_OPTIONS,
  TIME_FORMAT_OPTIONS,
  type DateFormatId,
  type TimeFormatId,
} from '../../datetime/formats';
import { useTheme } from '../../theme/ThemeContext';
import {
  THEME_PREFERENCE_OPTIONS,
  type ThemePreference,
} from '../../theme/theme';

function appVersion(): string {
  return '1.0.0';
}

type SettingsIconName =
  | 'shield'
  | 'phone'
  | 'share'
  | 'sliders'
  | 'clock'
  | 'book'
  | 'info'
  | 'logout'
  | 'pencil';

function SettingsGlyph({ name }: { name: SettingsIconName }) {
  const stroke = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      {name === 'shield' ? (
        <path d="M12 3 5 6v6c0 4.2 2.8 7.4 7 9 4.2-1.6 7-4.8 7-9V6z" {...stroke} />
      ) : null}
      {name === 'phone' ? (
        <>
          <rect x="7" y="2" width="10" height="20" rx="2" {...stroke} />
          <path d="M11 18h2" {...stroke} />
        </>
      ) : null}
      {name === 'share' ? (
        <>
          <circle cx="6" cy="12" r="2" {...stroke} />
          <circle cx="16" cy="7" r="2" {...stroke} />
          <circle cx="16" cy="17" r="2" {...stroke} />
          <path d="m8 11 6-3M8 13l6 3" {...stroke} />
        </>
      ) : null}
      {name === 'sliders' ? (
        <>
          <path d="M4 7h16M4 17h16" {...stroke} />
          <circle cx="9" cy="7" r="2" {...stroke} />
          <circle cx="15" cy="17" r="2" {...stroke} />
        </>
      ) : null}
      {name === 'clock' ? (
        <>
          <circle cx="12" cy="12" r="8" {...stroke} />
          <path d="M12 8v5l3 2" {...stroke} />
        </>
      ) : null}
      {name === 'book' ? (
        <path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM6 3v16" {...stroke} />
      ) : null}
      {name === 'info' ? (
        <>
          <circle cx="12" cy="12" r="8" {...stroke} />
          <path d="M12 11v5M12 8h.01" {...stroke} />
        </>
      ) : null}
      {name === 'logout' ? (
        <>
          <path d="M9 6H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3" {...stroke} />
          <path d="M14 16l4-4-4-4M18 12H9" {...stroke} />
        </>
      ) : null}
      {name === 'pencil' ? (
        <>
          <path d="M12 20h9" {...stroke} />
          <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z" {...stroke} />
        </>
      ) : null}
    </svg>
  );
}

type RowProps = {
  icon: SettingsIconName;
  to?: string;
  onClick?: () => void;
  label: string;
  subtitle?: string;
  value?: string;
  last?: boolean;
};

function SettingsRow({
  icon,
  to,
  onClick,
  label,
  subtitle,
  value,
  last,
}: RowProps) {
  const className = `settings-row${last ? ' last' : ''}`;
  const body = (
    <>
      <span className="settings-row-icon">
        <SettingsGlyph name={icon} />
      </span>
      <div className="settings-row-body">
        <span className="settings-row-label">{label}</span>
        {subtitle ? <span className="settings-row-sub">{subtitle}</span> : null}
      </div>
      {value ? <span className="settings-row-value">{value}</span> : null}
      <span className="settings-row-chevron" aria-hidden>
        ›
      </span>
    </>
  );
  if (to) {
    return (
      <Link to={to} className={className}>
        {body}
      </Link>
    );
  }
  return (
    <button type="button" className={className} onClick={onClick}>
      {body}
    </button>
  );
}

function useModalDialog(open: boolean) {
  const ref = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
    const onClick = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dialog.close();
    };
    dialog.addEventListener('click', onClick);
    return () => dialog.removeEventListener('click', onClick);
  }, []);

  return ref;
}

/**
 * Unified Settings hub — mirrors mobile SettingsScreen.
 */
export function SettingsPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { preference, setTheme } = useTheme();
  const { dateFormat, timeFormat, setDateFormat, setTimeFormat } =
    useDateTimeFormat();
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [dateTimePickerOpen, setDateTimePickerOpen] = useState(false);
  const themeDialogRef = useModalDialog(themePickerOpen);
  const dateTimeDialogRef = useModalDialog(dateTimePickerOpen);

  const themeLabel =
    THEME_PREFERENCE_OPTIONS.find((o) => o.id === preference)?.label ??
    'Black';
  const dateLabel =
    DATE_FORMAT_OPTIONS.find((o) => o.id === dateFormat)?.label ?? 'DD/MM/YYYY';
  const timeLabel =
    TIME_FORMAT_OPTIONS.find((o) => o.id === timeFormat)?.label ?? '12-Hour';

  const initial = (user?.name?.trim()?.[0] ?? '?').toUpperCase();

  return (
    <>
      <div className="topbar">
        <div>
          <h1>Settings</h1>
          <p>Account, preferences, and support</p>
        </div>
      </div>
      <div className="content settings-page">
        <div className="settings-block-profile">
          <div className="settings-profile-card">
            <div className="settings-avatar" aria-hidden>
              {user?.avatarUrl ? (
                <img src={user.avatarUrl} alt="" />
              ) : (
                <span>{initial}</span>
              )}
            </div>
            <div className="settings-profile-text">
              <div className="settings-profile-name">
                {user?.name ?? 'Player'}
              </div>
              <div className="settings-profile-email">{user?.email ?? ''}</div>
            </div>
            <Link to="/profile?edit=1" className="btn btn-primary settings-edit-btn">
              <SettingsGlyph name="pencil" />
              Edit
            </Link>
          </div>
        </div>

        <div className="settings-block-account">
          <p className="settings-section-label">Account</p>
          <div className="settings-group">
            <SettingsRow
              icon="shield"
              to="/settings/account"
              label="Account Settings"
            />
            <SettingsRow
              icon="phone"
              to="/settings/permissions"
              label="Permissions"
              last={isAdminHost()}
            />
            {isAdminHost() ? null : (
              <SettingsRow
                icon="share"
                to="/profile?tab=social&edit=1"
                label="My Social Handles"
                subtitle="WhatsApp, Instagram, Discord, and more"
                last
              />
            )}
          </div>
        </div>

        <div className="settings-block-prefs">
          <p className="settings-section-label">Preferences</p>
          <div className="settings-group">
            <SettingsRow
              icon="sliders"
              label="Theme"
              value={themeLabel}
              onClick={() => setThemePickerOpen(true)}
            />
            <SettingsRow
              icon="clock"
              label="Date & Time Format"
              value={`${dateLabel} · ${timeLabel}`}
              onClick={() => setDateTimePickerOpen(true)}
              last
            />
          </div>
        </div>

        <div className="settings-block-support">
          <p className="settings-section-label">Support</p>
          <div className="settings-group">
            <SettingsRow
              icon="book"
              to="/settings/help"
              label="Help & Support"
            />
            <SettingsRow
              icon="info"
              to="/settings/about"
              label="About"
              subtitle="Version, legal & publisher"
              value={`v${appVersion()}`}
              last
            />
          </div>
        </div>

        <div className="settings-block-logout">
          <button
            type="button"
            className="settings-logout-btn"
            onClick={() => {
              void logout().then(() => navigate('/'));
            }}
          >
            <SettingsGlyph name="logout" />
            Log Out
          </button>
        </div>
      </div>

      <dialog
        ref={themeDialogRef}
        className="settings-dialog"
        closedby="any"
        aria-labelledby="settings-theme-title"
        onClose={() => setThemePickerOpen(false)}
      >
        <h1 id="settings-theme-title" className="settings-modal-heading">
          Theme
        </h1>
        {THEME_PREFERENCE_OPTIONS.map((opt) => {
          const active = preference === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              className="settings-modal-row"
              autoFocus={active}
              onClick={() => {
                setTheme(opt.id as ThemePreference);
                setThemePickerOpen(false);
              }}
            >
              <span
                className="settings-theme-swatch"
                style={{ backgroundColor: opt.swatch }}
              />
              <span className="settings-modal-label">{opt.label}</span>
              {active ? <span className="settings-modal-check">✓</span> : null}
            </button>
          );
        })}
        <form method="dialog">
          <button type="submit" className="settings-modal-done">
            Close
          </button>
        </form>
      </dialog>

      <dialog
        ref={dateTimeDialogRef}
        className="settings-dialog"
        closedby="any"
        aria-labelledby="settings-datetime-title"
        onClose={() => setDateTimePickerOpen(false)}
      >
        <h1 id="settings-datetime-title" className="settings-modal-heading">
          Date Format
        </h1>
        {DATE_FORMAT_OPTIONS.map((opt, index) => {
          const active = dateFormat === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              className="settings-modal-row"
              autoFocus={index === 0}
              onClick={() => setDateFormat(opt.id as DateFormatId)}
            >
              <span className="settings-modal-label">{opt.label}</span>
              {active ? <span className="settings-modal-check">✓</span> : null}
            </button>
          );
        })}
        <p className="settings-modal-heading" style={{ marginTop: 8 }}>
          Time Format
        </p>
        {TIME_FORMAT_OPTIONS.map((opt) => {
          const active = timeFormat === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              className="settings-modal-row"
              onClick={() => setTimeFormat(opt.id as TimeFormatId)}
            >
              <span className="settings-modal-label">{opt.label}</span>
              {active ? <span className="settings-modal-check">✓</span> : null}
            </button>
          );
        })}
        <form method="dialog">
          <button type="submit" className="settings-modal-done" autoFocus={false}>
            Done
          </button>
        </form>
      </dialog>
    </>
  );
}
