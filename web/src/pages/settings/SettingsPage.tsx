import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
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

type RowProps = {
  to?: string;
  onClick?: () => void;
  label: string;
  subtitle?: string;
  value?: string;
  last?: boolean;
};

function SettingsRow({ to, onClick, label, subtitle, value, last }: RowProps) {
  const className = `settings-row${last ? ' last' : ''}`;
  const body = (
    <>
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
            <Link to="/profile" className="btn btn-primary settings-edit-btn">
              Edit
            </Link>
          </div>
        </div>

        <div className="settings-block-account">
          <p className="settings-section-label">Account</p>
          <div className="settings-group">
            <SettingsRow to="/settings/account" label="Account Settings" />
            <SettingsRow to="/settings/permissions" label="Permissions" />
            <SettingsRow
              to="/profile?tab=social"
              label="My Social Handles"
              subtitle="WhatsApp, Instagram, Discord, and more"
              last
            />
          </div>
        </div>

        <div className="settings-block-prefs">
          <p className="settings-section-label">Preferences</p>
          <div className="settings-group">
            <SettingsRow
              label="Theme"
              value={themeLabel}
              onClick={() => setThemePickerOpen(true)}
            />
            <SettingsRow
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
            <SettingsRow to="/settings/help" label="Help & Support" />
            <SettingsRow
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
