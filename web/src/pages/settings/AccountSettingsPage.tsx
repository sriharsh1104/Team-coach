import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import * as authApi from '../../api/auth';
import * as usersApi from '../../api/users';
import { GameId, Profile, UpdateProfileInput } from '../../api/types';
import { PasswordField } from '../../auth/PasswordField';
import {
  isStrongPassword,
  PASSWORD_RULES_ERROR,
  PASSWORD_RULES_HINT,
} from '../../auth/passwordRules';
import { isAdminHost } from '../../admin/adminHost';
import { useAuth } from '../../auth/AuthContext';
import { useDateTimeFormat } from '../../datetime/DateTimeFormatContext';
import { ListSkeleton } from '../../ui/ListSkeleton';
import { SesLoader } from '../../ui/SesLoader';

export type AccountSettingsSection =
  | 'password'
  | 'twoFactor'
  | 'privacy'
  | 'sessions'
  | 'recovery'
  | 'danger';

const HUB_ITEMS: Array<{
  id: AccountSettingsSection;
  label: string;
  hint: string;
  group: 'security' | 'privacy' | 'account';
}> = [
  {
    id: 'password',
    label: 'Password',
    hint: 'Update your sign-in password',
    group: 'security',
  },
  {
    id: 'twoFactor',
    label: 'Two-Factor Auth',
    hint: 'Authenticator app codes at login',
    group: 'security',
  },
  {
    id: 'privacy',
    label: 'Privacy',
    hint: 'What teammates can see on your profile',
    group: 'privacy',
  },
  {
    id: 'sessions',
    label: 'Active Sessions',
    hint: 'Devices signed into your account',
    group: 'privacy',
  },
  {
    id: 'recovery',
    label: 'Recovery Email',
    hint: 'Backup inbox for password resets',
    group: 'privacy',
  },
  {
    id: 'danger',
    label: 'Delete Or Deactivate',
    hint: 'Pause or permanently remove your account',
    group: 'account',
  },
];

const SECTION_IDS = new Set(HUB_ITEMS.map((i) => i.id));

function sectionTitle(id: AccountSettingsSection): string {
  return HUB_ITEMS.find((item) => item.id === id)?.label ?? 'Account';
}

type PrivacyFlag = keyof Pick<
  UpdateProfileInput,
  | 'showPhoneToMembers'
  | 'showWhatsappToMembers'
  | 'showInstagramToMembers'
  | 'showDiscordToMembers'
  | 'showYoutubeToMembers'
  | 'showKickToMembers'
>;

const PRIVACY_TOGGLES: Array<{
  key: PrivacyFlag;
  label: string;
  hint: string;
}> = [
  {
    key: 'showPhoneToMembers',
    label: 'Phone Number',
    hint: 'Teammates can see your verified number on your profile.',
  },
  {
    key: 'showWhatsappToMembers',
    label: 'WhatsApp',
    hint: 'Show your WhatsApp link on your member profile.',
  },
  {
    key: 'showInstagramToMembers',
    label: 'Instagram',
    hint: 'Show your Instagram link on your member profile.',
  },
  {
    key: 'showDiscordToMembers',
    label: 'Discord',
    hint: 'Show your Discord link on your member profile.',
  },
  {
    key: 'showYoutubeToMembers',
    label: 'YouTube',
    hint: 'Show your YouTube link on your member profile.',
  },
  {
    key: 'showKickToMembers',
    label: 'Kick',
    hint: 'Show your Kick link on your member profile.',
  },
];

const DEFAULT_PRIVACY: Record<PrivacyFlag, boolean> = {
  showPhoneToMembers: false,
  showWhatsappToMembers: true,
  showInstagramToMembers: true,
  showDiscordToMembers: true,
  showYoutubeToMembers: true,
  showKickToMembers: true,
};

const GAME_OPTIONS: Array<{ id: GameId; label: string }> = [
  { id: 'FREE_FIRE', label: 'Free Fire' },
  { id: 'BGMI', label: 'BGMI' },
  { id: 'MOBILE_LEGENDS', label: 'Mobile Legends' },
  { id: 'LOL', label: 'League of Legends' },
];

type GameVisibility = Record<
  GameId,
  { showNameToMembers: boolean; showUidToMembers: boolean }
>;

type GameVisibilityKey = `${GameId}:name` | `${GameId}:uid`;

function defaultGameVisibility(): GameVisibility {
  return {
    FREE_FIRE: { showNameToMembers: true, showUidToMembers: true },
    BGMI: { showNameToMembers: true, showUidToMembers: true },
    MOBILE_LEGENDS: { showNameToMembers: true, showUidToMembers: true },
    LOL: { showNameToMembers: true, showUidToMembers: true },
  };
}

function gameVisibilityFromProfile(profile: Profile): GameVisibility {
  const next = defaultGameVisibility();
  for (const row of profile.gameProfiles ?? []) {
    if (!(row.game in next)) continue;
    const game = row.game as GameId;
    next[game] = {
      showNameToMembers: row.showNameToMembers ?? true,
      showUidToMembers: row.showUidToMembers ?? true,
    };
  }
  return next;
}

function sessionTitle(row: authApi.AuthSessionRow): string {
  if (row.deviceName?.trim()) return row.deviceName.trim();
  if (row.platform === 'mobile') return 'Mobile app';
  if (row.platform === 'web') return 'Web browser';
  if (row.platform === 'desktop') return 'Desktop app';
  if (row.platform) return row.platform;
  return 'Unknown device';
}

function apiError(err: unknown, fallback: string) {
  const msg = (err as { response?: { data?: { message?: string | string[] } } })
    ?.response?.data?.message;
  if (Array.isArray(msg)) return msg.join(', ');
  return msg?.toString() || fallback;
}

function AccountLifecyclePanel() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'idle' | 'deactivate' | 'delete'>('idle');
  const [confirmEmail, setConfirmEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasPassword = !!user?.hasPassword;
  const canSubmit =
    confirmEmail.trim().length > 3 &&
    (!hasPassword || password.trim().length >= 8);

  function resetForm() {
    setConfirmEmail('');
    setPassword('');
    setMode('idle');
    setError(null);
  }

  async function onConfirm(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit || mode === 'idle') return;
    setBusy(true);
    setError(null);
    try {
      const body = {
        confirmEmail: confirmEmail.trim(),
        ...(hasPassword ? { password } : {}),
      };
      if (mode === 'deactivate') {
        await usersApi.deactivateMyAccount(body);
      } else {
        await usersApi.deleteMyAccount(body);
      }
      resetForm();
      await logout();
      navigate('/');
    } catch (err) {
      setError(apiError(err, 'Could not complete that action'));
    } finally {
      setBusy(false);
    }
  }

  if (!user) return null;

  return (
    <div>
      <p className="muted">
        Deactivate pauses your account — sign in again anytime to reactivate.
        Delete removes your account permanently.
      </p>
      {error ? <p className="error">{error}</p> : null}

      <div className="settings-card">
        <h3 className="profile-section-title">Deactivate Account</h3>
        <p className="muted">
          Teammates will not reach you until you sign in again. Your profile
          data stays on the server.
        </p>
        {mode === 'deactivate' ? (
          <form className="profile-form-grid" onSubmit={onConfirm}>
            <label>
              Confirm email
              <input
                value={confirmEmail}
                onChange={(e) => setConfirmEmail(e.target.value)}
                autoComplete="email"
                required
              />
            </label>
            {hasPassword ? (
              <PasswordField
                id="deactivate-password"
                label="Password"
                autoComplete="current-password"
                value={password}
                onChange={setPassword}
                required
              />
            ) : null}
            <div className="profile-actions">
              <button
                className="btn btn-primary"
                type="submit"
                disabled={busy || !canSubmit}
              >
                {busy ? 'Deactivating…' : 'Confirm Deactivate'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={resetForm}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setMode('deactivate')}
          >
            Deactivate Account
          </button>
        )}
      </div>

      <div className="settings-card settings-card-danger">
        <h3 className="profile-section-title">Delete Account</h3>
        <p className="muted">
          Permanent. If you own a team, transfer ownership or delete the team
          first. This cannot be undone.
        </p>
        {mode === 'delete' ? (
          <form className="profile-form-grid" onSubmit={onConfirm}>
            <label>
              Confirm email
              <input
                value={confirmEmail}
                onChange={(e) => setConfirmEmail(e.target.value)}
                autoComplete="email"
                required
              />
            </label>
            {hasPassword ? (
              <PasswordField
                id="delete-password"
                label="Password"
                autoComplete="current-password"
                value={password}
                onChange={setPassword}
                required
              />
            ) : null}
            <div className="profile-actions">
              <button
                className="btn btn-primary"
                type="submit"
                disabled={busy || !canSubmit}
                style={{ background: 'var(--danger)', borderColor: 'var(--danger)' }}
              >
                {busy ? 'Deleting…' : 'Confirm Delete'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={resetForm}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            className="btn btn-ghost"
            style={{ color: 'var(--danger)' }}
            onClick={() => setMode('delete')}
          >
            Delete Account
          </button>
        )}
      </div>
    </div>
  );
}

export function AccountSettingsPage() {
  const { section: sectionParam } = useParams<{ section?: string }>();
  const section =
    sectionParam && SECTION_IDS.has(sectionParam as AccountSettingsSection)
      ? (sectionParam as AccountSettingsSection)
      : null;
  const { user, applyAuthResponse, refreshUser } = useAuth();
  const { formatDateTime } = useDateTimeFormat();
  const navigate = useNavigate();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordInfo, setPasswordInfo] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [showDisableForm, setShowDisableForm] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');
  const [disableBusy, setDisableBusy] = useState(false);
  const [twoFactorError, setTwoFactorError] = useState<string | null>(null);
  const [twoFactorInfo, setTwoFactorInfo] = useState<string | null>(null);

  const [privacy, setPrivacy] =
    useState<Record<PrivacyFlag, boolean>>(DEFAULT_PRIVACY);
  const [gameVisibility, setGameVisibility] = useState<GameVisibility>(
    defaultGameVisibility,
  );
  const [privacyLoaded, setPrivacyLoaded] = useState(false);
  const [savingPrivacyKey, setSavingPrivacyKey] = useState<
    PrivacyFlag | GameVisibilityKey | null
  >(null);

  const [sessions, setSessions] = useState<authApi.AuthSessionRow[]>([]);
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  const [sessionsBusyId, setSessionsBusyId] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const [sessionsError, setSessionsError] = useState<string | null>(null);

  const [recovery, setRecovery] = useState<authApi.RecoveryEmailState | null>(
    null,
  );
  const [recoveryLoaded, setRecoveryLoaded] = useState(false);
  const [recoveryEmailDraft, setRecoveryEmailDraft] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryPendingEmail, setRecoveryPendingEmail] = useState<string | null>(
    null,
  );
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoveryInfo, setRecoveryInfo] = useState<string | null>(null);

  const loadPrivacy = useCallback(async () => {
    try {
      const profile = await usersApi.getMyProfile();
      setPrivacy({
        showPhoneToMembers:
          profile.showPhoneToMembers ?? DEFAULT_PRIVACY.showPhoneToMembers,
        showWhatsappToMembers:
          profile.showWhatsappToMembers ??
          DEFAULT_PRIVACY.showWhatsappToMembers,
        showInstagramToMembers:
          profile.showInstagramToMembers ??
          DEFAULT_PRIVACY.showInstagramToMembers,
        showDiscordToMembers:
          profile.showDiscordToMembers ?? DEFAULT_PRIVACY.showDiscordToMembers,
        showYoutubeToMembers:
          profile.showYoutubeToMembers ?? DEFAULT_PRIVACY.showYoutubeToMembers,
        showKickToMembers:
          profile.showKickToMembers ?? DEFAULT_PRIVACY.showKickToMembers,
      });
      setGameVisibility(gameVisibilityFromProfile(profile));
      setPrivacyLoaded(true);
    } catch {
      /* ignore */
    }
  }, []);

  const loadSessions = useCallback(async () => {
    try {
      const rows = await authApi.listSessions();
      setSessions(rows);
      setSessionsLoaded(true);
      setSessionsError(null);
    } catch (err) {
      setSessionsError(apiError(err, 'Could not load sessions'));
      setSessionsLoaded(true);
    }
  }, []);

  const loadRecovery = useCallback(async () => {
    try {
      const state = await authApi.getRecoveryEmail();
      setRecovery(state);
      setRecoveryLoaded(true);
      if (state.recoveryEmail && !state.verified) {
        setRecoveryPendingEmail(state.recoveryEmail);
        setRecoveryEmailDraft(state.recoveryEmail);
      }
    } catch {
      setRecoveryLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (section === 'privacy' && !privacyLoaded) void loadPrivacy();
    if (section === 'sessions') void loadSessions();
    if (section === 'recovery' && !recoveryLoaded) void loadRecovery();
  }, [
    section,
    privacyLoaded,
    loadPrivacy,
    loadSessions,
    recoveryLoaded,
    loadRecovery,
  ]);

  if (sectionParam && !section) {
    return <Navigate to="/settings/account" replace />;
  }

  if (!user) return null;

  async function onChangePassword(e: FormEvent) {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match');
      return;
    }
    if (!isStrongPassword(newPassword)) {
      setPasswordError(PASSWORD_RULES_ERROR);
      return;
    }
    setPasswordBusy(true);
    setPasswordError(null);
    setPasswordInfo(null);
    try {
      const response = await authApi.changePassword(
        currentPassword,
        newPassword,
      );
      await applyAuthResponse(response);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordInfo('Password changed.');
    } catch (err) {
      setPasswordError(apiError(err, 'Could not change password'));
    } finally {
      setPasswordBusy(false);
    }
  }

  async function onDisableTwoFactor(e: FormEvent) {
    e.preventDefault();
    setDisableBusy(true);
    setTwoFactorError(null);
    setTwoFactorInfo(null);
    try {
      await authApi.disableTwoFactor(disablePassword);
      await refreshUser();
      setShowDisableForm(false);
      setDisablePassword('');
      setTwoFactorInfo('Two-factor authentication disabled.');
    } catch (err) {
      setTwoFactorError(apiError(err, 'Could not disable 2FA'));
    } finally {
      setDisableBusy(false);
    }
  }

  async function onTogglePrivacy(key: PrivacyFlag, value: boolean) {
    const previous = privacy[key];
    setPrivacy((prev) => ({ ...prev, [key]: value }));
    setSavingPrivacyKey(key);
    try {
      const updated = await usersApi.updateMyProfile({ [key]: value });
      setPrivacy((prev) => ({
        ...prev,
        [key]: (updated[key] as boolean | undefined) ?? value,
      }));
    } catch {
      setPrivacy((prev) => ({ ...prev, [key]: previous }));
    } finally {
      setSavingPrivacyKey(null);
    }
  }

  async function onToggleGameVisibility(
    game: GameId,
    field: 'showNameToMembers' | 'showUidToMembers',
    value: boolean,
  ) {
    const key: GameVisibilityKey = `${game}:${
      field === 'showNameToMembers' ? 'name' : 'uid'
    }`;
    const previous = gameVisibility[game];
    setGameVisibility((prev) => ({
      ...prev,
      [game]: { ...prev[game], [field]: value },
    }));
    setSavingPrivacyKey(key);
    try {
      const updated = await usersApi.setGameProfileVisibility({
        game,
        [field]: value,
      });
      setGameVisibility(gameVisibilityFromProfile(updated));
    } catch {
      setGameVisibility((prev) => ({ ...prev, [game]: previous }));
    } finally {
      setSavingPrivacyKey(null);
    }
  }

  async function onToggleTrust(row: authApi.AuthSessionRow, trusted: boolean) {
    setSessionsBusyId(row.id);
    setSessions((prev) =>
      prev.map((s) => (s.id === row.id ? { ...s, trusted } : s)),
    );
    try {
      await authApi.setSessionTrust(row.id, trusted);
    } catch {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === row.id ? { ...s, trusted: row.trusted } : s,
        ),
      );
    } finally {
      setSessionsBusyId(null);
    }
  }

  async function onRevokeSession(row: authApi.AuthSessionRow) {
    if (
      !window.confirm(
        `End this session?\n${sessionTitle(row)} will be signed out immediately.`,
      )
    ) {
      return;
    }
    setSessionsBusyId(row.id);
    try {
      await authApi.revokeSession(row.id);
      setSessions((prev) => prev.filter((s) => s.id !== row.id));
    } catch (err) {
      setSessionsError(apiError(err, 'Could not end session'));
    } finally {
      setSessionsBusyId(null);
    }
  }

  async function onRevokeOtherSessions() {
    const others = sessions.filter((s) => !s.current).length;
    if (others === 0) return;
    if (
      !window.confirm(
        `Sign out other devices?\n${others} other session${
          others === 1 ? '' : 's'
        } will end. This device stays signed in.`,
      )
    ) {
      return;
    }
    setRevokingOthers(true);
    try {
      await authApi.revokeOtherSessions();
      setSessions((prev) => prev.filter((s) => s.current));
    } catch (err) {
      setSessionsError(apiError(err, 'Could not sign out other devices'));
    } finally {
      setRevokingOthers(false);
    }
  }

  async function onSendRecoveryCode() {
    const email = recoveryEmailDraft.trim().toLowerCase();
    if (!email.includes('@')) {
      setRecoveryError('Enter a valid email');
      return;
    }
    setRecoveryBusy(true);
    setRecoveryError(null);
    setRecoveryInfo(null);
    try {
      const result = await authApi.requestRecoveryEmail(email);
      setRecoveryPendingEmail(result.email);
      setRecoveryCode('');
      setRecoveryInfo('Verification code sent.');
    } catch (err) {
      setRecoveryError(apiError(err, 'Could not send code'));
    } finally {
      setRecoveryBusy(false);
    }
  }

  async function onVerifyRecoveryCode() {
    if (recoveryCode.trim().length !== 6) {
      setRecoveryError('Enter the 6-digit code');
      return;
    }
    setRecoveryBusy(true);
    setRecoveryError(null);
    try {
      const state = await authApi.verifyRecoveryEmail(recoveryCode.trim());
      setRecovery(state);
      setRecoveryPendingEmail(null);
      setRecoveryCode('');
      setRecoveryEmailDraft('');
      setRecoveryInfo('Recovery email verified.');
    } catch (err) {
      setRecoveryError(apiError(err, 'Could not verify code'));
    } finally {
      setRecoveryBusy(false);
    }
  }

  async function onClearRecoveryEmail() {
    if (
      !window.confirm(
        'Remove recovery email?\nPassword reset will only go to your primary sign-in email after this.',
      )
    ) {
      return;
    }
    setRecoveryBusy(true);
    setRecoveryError(null);
    try {
      await authApi.clearRecoveryEmail();
      setRecovery({
        recoveryEmail: null,
        verified: false,
        verifiedAt: null,
      });
      setRecoveryPendingEmail(null);
      setRecoveryEmailDraft('');
      setRecoveryCode('');
      setRecoveryInfo('Recovery email removed.');
    } catch (err) {
      setRecoveryError(apiError(err, 'Could not remove recovery email'));
    } finally {
      setRecoveryBusy(false);
    }
  }

  function renderHub() {
    const groups: Array<{
      id: 'security' | 'privacy' | 'account';
      label: string;
    }> = [
      { id: 'security', label: 'Security' },
      { id: 'privacy', label: 'Privacy & Sessions' },
      { id: 'account', label: 'Account' },
    ];

    return (
      <>
        <p className="muted">
          Password, privacy, sessions, recovery email, and deactivate or delete
          your account.
        </p>
        {groups.map((group) => (
          <div key={group.id}>
            <p className="settings-section-label">{group.label}</p>
            <div className="settings-group">
              {(() => {
                const items = HUB_ITEMS.filter((item) => item.group === group.id);
                const extraWebDelete = group.id === 'account';
                return (
                  <>
                    {items.map((item, index) => {
                      const last =
                        index === items.length - 1 && !extraWebDelete;
                      return (
                        <Link
                          key={item.id}
                          to={`/settings/account/${item.id}`}
                          className={`settings-row${last ? ' last' : ''}`}
                        >
                          <div className="settings-row-body">
                            <span className="settings-row-label">
                              {item.label}
                            </span>
                            <span className="settings-row-sub">{item.hint}</span>
                          </div>
                          <span className="settings-row-chevron" aria-hidden>
                            ›
                          </span>
                        </Link>
                      );
                    })}
                    {extraWebDelete ? (
                      <Link to="/delete-account" className="settings-row last">
                        <div className="settings-row-body">
                          <span className="settings-row-label">
                            Delete Account (Web)
                          </span>
                          <span className="settings-row-sub">
                            Play Store web deletion link
                          </span>
                        </div>
                        <span className="settings-row-chevron" aria-hidden>
                          ›
                        </span>
                      </Link>
                    ) : null}
                  </>
                );
              })()}
            </div>
          </div>
        ))}
      </>
    );
  }

  function renderSection() {
    if (!section) return null;

    if (section === 'password') {
      return (
        <div className="settings-card">
          <h2 className="profile-section-title">Change Password</h2>
          {!user!.hasPassword ? (
            <p className="muted">
              This account signs in with Google and has no password to change.
            </p>
          ) : (
            <form className="profile-form-grid" onSubmit={onChangePassword}>
              <p className="muted">{PASSWORD_RULES_HINT}</p>
              <PasswordField
                id="acc-current"
                label="Current password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={setCurrentPassword}
                required
              />
              <PasswordField
                id="acc-new"
                label="New password"
                autoComplete="new-password"
                value={newPassword}
                onChange={setNewPassword}
                minLength={8}
                required
              />
              <PasswordField
                id="acc-confirm"
                label="Confirm new password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={setConfirmPassword}
                minLength={8}
                required
              />
              {passwordError ? <p className="error">{passwordError}</p> : null}
              {passwordInfo ? <p className="muted">{passwordInfo}</p> : null}
              <div className="profile-actions">
                <button
                  className="btn btn-primary"
                  type="submit"
                  disabled={
                    passwordBusy ||
                    !currentPassword ||
                    !isStrongPassword(newPassword) ||
                    newPassword !== confirmPassword
                  }
                >
                  Update Password
                </button>
              </div>
            </form>
          )}
        </div>
      );
    }

    if (section === 'twoFactor') {
      return (
        <div className="settings-card">
          <h2 className="profile-section-title">Two-Factor Authentication</h2>
          <p className="muted">
            Uses Google Authenticator (or any TOTP-compatible app).
          </p>
          <p
            className={`security-status${user!.twoFactorEnabled ? ' on' : ''}`}
          >
            {user!.twoFactorEnabled
              ? 'Enabled — code required at login'
              : 'Disabled — add an extra layer'}
          </p>
          {twoFactorError ? <p className="error">{twoFactorError}</p> : null}
          {twoFactorInfo ? <p className="muted">{twoFactorInfo}</p> : null}
          {user!.twoFactorEnabled ? (
            showDisableForm ? (
              <form className="profile-form-grid" onSubmit={onDisableTwoFactor}>
                <PasswordField
                  id="acc-disable"
                  label="Your password"
                  autoComplete="current-password"
                  value={disablePassword}
                  onChange={setDisablePassword}
                  required
                />
                <div className="profile-actions">
                  <button
                    className="btn btn-primary"
                    type="submit"
                    disabled={disableBusy || !disablePassword}
                  >
                    Confirm Disable
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      setShowDisableForm(false);
                      setDisablePassword('');
                      setTwoFactorError(null);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                className="btn btn-ghost"
                style={{ color: 'var(--danger)' }}
                onClick={() => setShowDisableForm(true)}
              >
                Disable 2FA
              </button>
            )
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: 'auto' }}
              onClick={() => navigate('/settings/2fa')}
            >
              Enable 2FA
            </button>
          )}
        </div>
      );
    }

    if (section === 'sessions') {
      return (
        <div className="settings-card">
          <h2 className="profile-section-title">Active Sessions</h2>
          <p className="muted">
            Devices signed into your account. Mark trusted ones you recognize,
            or end anything that looks unfamiliar.
          </p>
          {sessionsError ? <p className="error">{sessionsError}</p> : null}
          {!sessionsLoaded ? (
            <ListSkeleton rows={4} />
          ) : (
            <>
              {sessions.map((row) => {
                const busy = sessionsBusyId === row.id;
                return (
                  <div key={row.id} className="settings-session-row">
                    <div className="settings-session-header">
                      <strong>{sessionTitle(row)}</strong>
                      {row.current ? (
                        <span className="settings-session-badge">
                          This Device
                        </span>
                      ) : null}
                    </div>
                    <p className="muted">
                      Last active {formatDateTime(row.lastSeenAt)}
                      {row.ip ? ` · ${row.ip}` : ''}
                    </p>
                    <div className="settings-session-actions">
                      <label className="settings-switch">
                        <span>Trusted</span>
                        <input
                          type="checkbox"
                          switch
                          checked={row.trusted}
                          disabled={busy}
                          onChange={(e) =>
                            void onToggleTrust(row, e.target.checked)
                          }
                        />
                      </label>
                      {!row.current ? (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{ color: 'var(--danger)' }}
                          disabled={busy}
                          onClick={() => void onRevokeSession(row)}
                        >
                          End
                        </button>
                      ) : (
                        <span className="muted">Current</span>
                      )}
                    </div>
                  </div>
                );
              })}
              {sessions.some((s) => !s.current) ? (
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ color: 'var(--danger)', marginTop: 12 }}
                  disabled={revokingOthers}
                  onClick={() => void onRevokeOtherSessions()}
                >
                  {revokingOthers
                    ? 'Signing out…'
                    : 'Sign out other devices'}
                </button>
              ) : null}
            </>
          )}
        </div>
      );
    }

    if (section === 'recovery') {
      return (
        <div className="settings-card">
          <h2 className="profile-section-title">Recovery Email</h2>
          <p className="muted">
            A second inbox for password resets if you lose access to{' '}
            {user!.email}.
          </p>
          {recoveryError ? <p className="error">{recoveryError}</p> : null}
          {recoveryInfo ? <p className="muted">{recoveryInfo}</p> : null}
          {!recoveryLoaded ? (
            <ListSkeleton rows={3} />
          ) : recovery?.verified && recovery.recoveryEmail ? (
            <>
              <p className="security-status on">
                Verified · {recovery.recoveryEmail}
              </p>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ color: 'var(--danger)' }}
                disabled={recoveryBusy}
                onClick={() => void onClearRecoveryEmail()}
              >
                Remove recovery email
              </button>
            </>
          ) : (
            <div className="profile-form-grid">
              <label>
                Recovery email
                <input
                  type="email"
                  value={recoveryEmailDraft}
                  onChange={(e) => setRecoveryEmailDraft(e.target.value)}
                  disabled={recoveryBusy}
                  autoComplete="email"
                />
              </label>
              <div className="profile-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={recoveryBusy || !recoveryEmailDraft.trim()}
                  onClick={() => void onSendRecoveryCode()}
                >
                  {recoveryBusy
                    ? 'Sending…'
                    : recoveryPendingEmail
                      ? 'Resend code'
                      : 'Send verification code'}
                </button>
              </div>
              {recoveryPendingEmail ? (
                <>
                  <p className="muted">
                    Enter the 6-digit code sent to {recoveryPendingEmail}.
                  </p>
                  <label>
                    6-digit code
                    <input
                      value={recoveryCode}
                      onChange={(e) => setRecoveryCode(e.target.value)}
                      maxLength={6}
                      inputMode="numeric"
                      disabled={recoveryBusy}
                    />
                  </label>
                  <div className="profile-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={
                        recoveryBusy || recoveryCode.trim().length !== 6
                      }
                      onClick={() => void onVerifyRecoveryCode()}
                    >
                      {recoveryBusy ? 'Verifying…' : 'Verify email'}
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          )}
        </div>
      );
    }

    if (section === 'danger') {
      return <AccountLifecyclePanel />;
    }

    // privacy
    return (
      <div className="settings-card">
        <h2 className="profile-section-title">Visible To Teammates</h2>
        <p className="muted">
          Turn on what others can see on your member profile. Off means hidden
          — your own Profile screen still shows everything.
        </p>
        {!privacyLoaded ? (
          <ListSkeleton rows={5} />
        ) : (
          <>
            <p className="settings-section-label">Contact</p>
            {(isAdminHost()
              ? PRIVACY_TOGGLES.filter((row) => row.key === 'showPhoneToMembers')
              : PRIVACY_TOGGLES
            ).map((row) => (
              <label key={row.key} className="settings-privacy-row">
                <div className="settings-row-body">
                  <span className="settings-row-label">{row.label}</span>
                  <span className="settings-row-sub">{row.hint}</span>
                </div>
                <input
                  type="checkbox"
                  switch
                  checked={privacy[row.key]}
                  disabled={savingPrivacyKey === row.key}
                  onChange={(e) =>
                    void onTogglePrivacy(row.key, e.target.checked)
                  }
                />
              </label>
            ))}

            {isAdminHost() ? null : (
              <>
            <p className="settings-section-label">Games — IGN & UID</p>
            <p className="muted">
              Control IGN and UID separately for each title you play.
            </p>
            {GAME_OPTIONS.map((opt) => {
              const vis = gameVisibility[opt.id];
              const nameKey: GameVisibilityKey = `${opt.id}:name`;
              const uidKey: GameVisibilityKey = `${opt.id}:uid`;
              const uidLabel = opt.id === 'LOL' ? 'Riot ID / UID' : 'UID';
              return (
                <div key={opt.id} className="settings-game-privacy">
                  <strong>{opt.label}</strong>
                  <label className="settings-privacy-row">
                    <span className="settings-row-label">IGN</span>
                    <input
                      type="checkbox"
                      switch
                      checked={vis.showNameToMembers}
                      disabled={savingPrivacyKey === nameKey}
                      onChange={(e) =>
                        void onToggleGameVisibility(
                          opt.id,
                          'showNameToMembers',
                          e.target.checked,
                        )
                      }
                    />
                  </label>
                  <label className="settings-privacy-row">
                    <span className="settings-row-label">{uidLabel}</span>
                    <input
                      type="checkbox"
                      switch
                      checked={vis.showUidToMembers}
                      disabled={savingPrivacyKey === uidKey}
                      onChange={(e) =>
                        void onToggleGameVisibility(
                          opt.id,
                          'showUidToMembers',
                          e.target.checked,
                        )
                      }
                    />
                  </label>
                </div>
              );
            })}
              </>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <>
      <div className="topbar">
        <div>
          <h1>{section ? sectionTitle(section) : 'Account Settings'}</h1>
          <p>
            {section
              ? 'Account security and privacy'
              : 'Password, privacy, sessions, and account lifecycle'}
          </p>
        </div>
      </div>
      <div className="content settings-page">
        <p className="auth-footer" style={{ marginTop: 0 }}>
          <Link to={section ? '/settings/account' : '/settings'}>
            ← {section ? 'Account Settings' : 'Settings'}
          </Link>
        </p>
        {section ? renderSection() : renderHub()}
      </div>
      {passwordBusy ? <SesLoader label="Updating password" /> : null}
      {disableBusy ? <SesLoader label="Disabling 2FA" /> : null}
    </>
  );
}
