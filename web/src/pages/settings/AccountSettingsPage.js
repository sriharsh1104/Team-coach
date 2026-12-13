import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import * as authApi from '../../api/auth';
import * as usersApi from '../../api/users';
import { PasswordField } from '../../auth/PasswordField';
import { isStrongPassword, PASSWORD_RULES_ERROR, PASSWORD_RULES_HINT, } from '../../auth/passwordRules';
import { useAuth } from '../../auth/AuthContext';
import { useDateTimeFormat } from '../../datetime/DateTimeFormatContext';
import { ListSkeleton } from '../../ui/ListSkeleton';
import { SesLoader } from '../../ui/SesLoader';
const HUB_ITEMS = [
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
function sectionTitle(id) {
    return HUB_ITEMS.find((item) => item.id === id)?.label ?? 'Account';
}
const PRIVACY_TOGGLES = [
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
const DEFAULT_PRIVACY = {
    showPhoneToMembers: false,
    showWhatsappToMembers: true,
    showInstagramToMembers: true,
    showDiscordToMembers: true,
    showYoutubeToMembers: true,
    showKickToMembers: true,
};
const GAME_OPTIONS = [
    { id: 'FREE_FIRE', label: 'Free Fire' },
    { id: 'BGMI', label: 'BGMI' },
    { id: 'MOBILE_LEGENDS', label: 'Mobile Legends' },
    { id: 'LOL', label: 'League of Legends' },
];
function defaultGameVisibility() {
    return {
        FREE_FIRE: { showNameToMembers: true, showUidToMembers: true },
        BGMI: { showNameToMembers: true, showUidToMembers: true },
        MOBILE_LEGENDS: { showNameToMembers: true, showUidToMembers: true },
        LOL: { showNameToMembers: true, showUidToMembers: true },
    };
}
function gameVisibilityFromProfile(profile) {
    const next = defaultGameVisibility();
    for (const row of profile.gameProfiles ?? []) {
        if (!(row.game in next))
            continue;
        const game = row.game;
        next[game] = {
            showNameToMembers: row.showNameToMembers ?? true,
            showUidToMembers: row.showUidToMembers ?? true,
        };
    }
    return next;
}
function sessionTitle(row) {
    if (row.deviceName?.trim())
        return row.deviceName.trim();
    if (row.platform === 'mobile')
        return 'Mobile app';
    if (row.platform === 'web')
        return 'Web browser';
    if (row.platform === 'desktop')
        return 'Desktop app';
    if (row.platform)
        return row.platform;
    return 'Unknown device';
}
function apiError(err, fallback) {
    const msg = err
        ?.response?.data?.message;
    if (Array.isArray(msg))
        return msg.join(', ');
    return msg?.toString() || fallback;
}
function AccountLifecyclePanel() {
    const { user, logout } = useAuth();
    const navigate = useNavigate();
    const [mode, setMode] = useState('idle');
    const [confirmEmail, setConfirmEmail] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const hasPassword = !!user?.hasPassword;
    const canSubmit = confirmEmail.trim().length > 3 &&
        (!hasPassword || password.trim().length >= 8);
    function resetForm() {
        setConfirmEmail('');
        setPassword('');
        setMode('idle');
        setError(null);
    }
    async function onConfirm(e) {
        e.preventDefault();
        if (!canSubmit || mode === 'idle')
            return;
        setBusy(true);
        setError(null);
        try {
            const body = {
                confirmEmail: confirmEmail.trim(),
                ...(hasPassword ? { password } : {}),
            };
            if (mode === 'deactivate') {
                await usersApi.deactivateMyAccount(body);
            }
            else {
                await usersApi.deleteMyAccount(body);
            }
            resetForm();
            await logout();
            navigate('/');
        }
        catch (err) {
            setError(apiError(err, 'Could not complete that action'));
        }
        finally {
            setBusy(false);
        }
    }
    if (!user)
        return null;
    return (_jsxs("div", { children: [_jsx("p", { className: "muted", children: "Deactivate pauses your account \u2014 sign in again anytime to reactivate. Delete removes your account permanently." }), error ? _jsx("p", { className: "error", children: error }) : null, _jsxs("div", { className: "settings-card", children: [_jsx("h3", { className: "profile-section-title", children: "Deactivate Account" }), _jsx("p", { className: "muted", children: "Teammates will not reach you until you sign in again. Your profile data stays on the server." }), mode === 'deactivate' ? (_jsxs("form", { className: "profile-form-grid", onSubmit: onConfirm, children: [_jsxs("label", { children: ["Confirm email", _jsx("input", { value: confirmEmail, onChange: (e) => setConfirmEmail(e.target.value), autoComplete: "email", required: true })] }), hasPassword ? (_jsx(PasswordField, { id: "deactivate-password", label: "Password", autoComplete: "current-password", value: password, onChange: setPassword, required: true })) : null, _jsxs("div", { className: "profile-actions", children: [_jsx("button", { className: "btn btn-primary", type: "submit", disabled: busy || !canSubmit, children: busy ? 'Deactivating…' : 'Confirm Deactivate' }), _jsx("button", { type: "button", className: "btn btn-ghost", onClick: resetForm, children: "Cancel" })] })] })) : (_jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => setMode('deactivate'), children: "Deactivate Account" }))] }), _jsxs("div", { className: "settings-card settings-card-danger", children: [_jsx("h3", { className: "profile-section-title", children: "Delete Account" }), _jsx("p", { className: "muted", children: "Permanent. If you own a team, transfer ownership or delete the team first. This cannot be undone." }), mode === 'delete' ? (_jsxs("form", { className: "profile-form-grid", onSubmit: onConfirm, children: [_jsxs("label", { children: ["Confirm email", _jsx("input", { value: confirmEmail, onChange: (e) => setConfirmEmail(e.target.value), autoComplete: "email", required: true })] }), hasPassword ? (_jsx(PasswordField, { id: "delete-password", label: "Password", autoComplete: "current-password", value: password, onChange: setPassword, required: true })) : null, _jsxs("div", { className: "profile-actions", children: [_jsx("button", { className: "btn btn-primary", type: "submit", disabled: busy || !canSubmit, style: { background: 'var(--danger)', borderColor: 'var(--danger)' }, children: busy ? 'Deleting…' : 'Confirm Delete' }), _jsx("button", { type: "button", className: "btn btn-ghost", onClick: resetForm, children: "Cancel" })] })] })) : (_jsx("button", { type: "button", className: "btn btn-ghost", style: { color: 'var(--danger)' }, onClick: () => setMode('delete'), children: "Delete Account" }))] })] }));
}
export function AccountSettingsPage() {
    const { section: sectionParam } = useParams();
    const section = sectionParam && SECTION_IDS.has(sectionParam)
        ? sectionParam
        : null;
    const { user, applyAuthResponse, refreshUser } = useAuth();
    const { formatDateTime } = useDateTimeFormat();
    const navigate = useNavigate();
    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [passwordBusy, setPasswordBusy] = useState(false);
    const [passwordInfo, setPasswordInfo] = useState(null);
    const [passwordError, setPasswordError] = useState(null);
    const [showDisableForm, setShowDisableForm] = useState(false);
    const [disablePassword, setDisablePassword] = useState('');
    const [disableBusy, setDisableBusy] = useState(false);
    const [twoFactorError, setTwoFactorError] = useState(null);
    const [twoFactorInfo, setTwoFactorInfo] = useState(null);
    const [privacy, setPrivacy] = useState(DEFAULT_PRIVACY);
    const [gameVisibility, setGameVisibility] = useState(defaultGameVisibility);
    const [privacyLoaded, setPrivacyLoaded] = useState(false);
    const [savingPrivacyKey, setSavingPrivacyKey] = useState(null);
    const [sessions, setSessions] = useState([]);
    const [sessionsLoaded, setSessionsLoaded] = useState(false);
    const [sessionsBusyId, setSessionsBusyId] = useState(null);
    const [revokingOthers, setRevokingOthers] = useState(false);
    const [sessionsError, setSessionsError] = useState(null);
    const [recovery, setRecovery] = useState(null);
    const [recoveryLoaded, setRecoveryLoaded] = useState(false);
    const [recoveryEmailDraft, setRecoveryEmailDraft] = useState('');
    const [recoveryCode, setRecoveryCode] = useState('');
    const [recoveryPendingEmail, setRecoveryPendingEmail] = useState(null);
    const [recoveryBusy, setRecoveryBusy] = useState(false);
    const [recoveryError, setRecoveryError] = useState(null);
    const [recoveryInfo, setRecoveryInfo] = useState(null);
    const loadPrivacy = useCallback(async () => {
        try {
            const profile = await usersApi.getMyProfile();
            setPrivacy({
                showPhoneToMembers: profile.showPhoneToMembers ?? DEFAULT_PRIVACY.showPhoneToMembers,
                showWhatsappToMembers: profile.showWhatsappToMembers ??
                    DEFAULT_PRIVACY.showWhatsappToMembers,
                showInstagramToMembers: profile.showInstagramToMembers ??
                    DEFAULT_PRIVACY.showInstagramToMembers,
                showDiscordToMembers: profile.showDiscordToMembers ?? DEFAULT_PRIVACY.showDiscordToMembers,
                showYoutubeToMembers: profile.showYoutubeToMembers ?? DEFAULT_PRIVACY.showYoutubeToMembers,
                showKickToMembers: profile.showKickToMembers ?? DEFAULT_PRIVACY.showKickToMembers,
            });
            setGameVisibility(gameVisibilityFromProfile(profile));
            setPrivacyLoaded(true);
        }
        catch {
            /* ignore */
        }
    }, []);
    const loadSessions = useCallback(async () => {
        try {
            const rows = await authApi.listSessions();
            setSessions(rows);
            setSessionsLoaded(true);
            setSessionsError(null);
        }
        catch (err) {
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
        }
        catch {
            setRecoveryLoaded(true);
        }
    }, []);
    useEffect(() => {
        if (section === 'privacy' && !privacyLoaded)
            void loadPrivacy();
        if (section === 'sessions')
            void loadSessions();
        if (section === 'recovery' && !recoveryLoaded)
            void loadRecovery();
    }, [
        section,
        privacyLoaded,
        loadPrivacy,
        loadSessions,
        recoveryLoaded,
        loadRecovery,
    ]);
    if (sectionParam && !section) {
        return _jsx(Navigate, { to: "/settings/account", replace: true });
    }
    if (!user)
        return null;
    async function onChangePassword(e) {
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
            const response = await authApi.changePassword(currentPassword, newPassword);
            await applyAuthResponse(response);
            setCurrentPassword('');
            setNewPassword('');
            setConfirmPassword('');
            setPasswordInfo('Password changed.');
        }
        catch (err) {
            setPasswordError(apiError(err, 'Could not change password'));
        }
        finally {
            setPasswordBusy(false);
        }
    }
    async function onDisableTwoFactor(e) {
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
        }
        catch (err) {
            setTwoFactorError(apiError(err, 'Could not disable 2FA'));
        }
        finally {
            setDisableBusy(false);
        }
    }
    async function onTogglePrivacy(key, value) {
        const previous = privacy[key];
        setPrivacy((prev) => ({ ...prev, [key]: value }));
        setSavingPrivacyKey(key);
        try {
            const updated = await usersApi.updateMyProfile({ [key]: value });
            setPrivacy((prev) => ({
                ...prev,
                [key]: updated[key] ?? value,
            }));
        }
        catch {
            setPrivacy((prev) => ({ ...prev, [key]: previous }));
        }
        finally {
            setSavingPrivacyKey(null);
        }
    }
    async function onToggleGameVisibility(game, field, value) {
        const key = `${game}:${field === 'showNameToMembers' ? 'name' : 'uid'}`;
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
        }
        catch {
            setGameVisibility((prev) => ({ ...prev, [game]: previous }));
        }
        finally {
            setSavingPrivacyKey(null);
        }
    }
    async function onToggleTrust(row, trusted) {
        setSessionsBusyId(row.id);
        setSessions((prev) => prev.map((s) => (s.id === row.id ? { ...s, trusted } : s)));
        try {
            await authApi.setSessionTrust(row.id, trusted);
        }
        catch {
            setSessions((prev) => prev.map((s) => s.id === row.id ? { ...s, trusted: row.trusted } : s));
        }
        finally {
            setSessionsBusyId(null);
        }
    }
    async function onRevokeSession(row) {
        if (!window.confirm(`End this session?\n${sessionTitle(row)} will be signed out immediately.`)) {
            return;
        }
        setSessionsBusyId(row.id);
        try {
            await authApi.revokeSession(row.id);
            setSessions((prev) => prev.filter((s) => s.id !== row.id));
        }
        catch (err) {
            setSessionsError(apiError(err, 'Could not end session'));
        }
        finally {
            setSessionsBusyId(null);
        }
    }
    async function onRevokeOtherSessions() {
        const others = sessions.filter((s) => !s.current).length;
        if (others === 0)
            return;
        if (!window.confirm(`Sign out other devices?\n${others} other session${others === 1 ? '' : 's'} will end. This device stays signed in.`)) {
            return;
        }
        setRevokingOthers(true);
        try {
            await authApi.revokeOtherSessions();
            setSessions((prev) => prev.filter((s) => s.current));
        }
        catch (err) {
            setSessionsError(apiError(err, 'Could not sign out other devices'));
        }
        finally {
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
        }
        catch (err) {
            setRecoveryError(apiError(err, 'Could not send code'));
        }
        finally {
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
        }
        catch (err) {
            setRecoveryError(apiError(err, 'Could not verify code'));
        }
        finally {
            setRecoveryBusy(false);
        }
    }
    async function onClearRecoveryEmail() {
        if (!window.confirm('Remove recovery email?\nPassword reset will only go to your primary sign-in email after this.')) {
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
        }
        catch (err) {
            setRecoveryError(apiError(err, 'Could not remove recovery email'));
        }
        finally {
            setRecoveryBusy(false);
        }
    }
    function renderHub() {
        const groups = [
            { id: 'security', label: 'Security' },
            { id: 'privacy', label: 'Privacy & Sessions' },
            { id: 'account', label: 'Account' },
        ];
        return (_jsxs(_Fragment, { children: [_jsx("p", { className: "muted", children: "Password, privacy, sessions, recovery email, and deactivate or delete your account." }), groups.map((group) => (_jsxs("div", { children: [_jsx("p", { className: "settings-section-label", children: group.label }), _jsx("div", { className: "settings-group", children: (() => {
                                const items = HUB_ITEMS.filter((item) => item.group === group.id);
                                const extraWebDelete = group.id === 'account';
                                return (_jsxs(_Fragment, { children: [items.map((item, index) => {
                                            const last = index === items.length - 1 && !extraWebDelete;
                                            return (_jsxs(Link, { to: `/settings/account/${item.id}`, className: `settings-row${last ? ' last' : ''}`, children: [_jsxs("div", { className: "settings-row-body", children: [_jsx("span", { className: "settings-row-label", children: item.label }), _jsx("span", { className: "settings-row-sub", children: item.hint })] }), _jsx("span", { className: "settings-row-chevron", "aria-hidden": true, children: "\u203A" })] }, item.id));
                                        }), extraWebDelete ? (_jsxs(Link, { to: "/delete-account", className: "settings-row last", children: [_jsxs("div", { className: "settings-row-body", children: [_jsx("span", { className: "settings-row-label", children: "Delete Account (Web)" }), _jsx("span", { className: "settings-row-sub", children: "Play Store web deletion link" })] }), _jsx("span", { className: "settings-row-chevron", "aria-hidden": true, children: "\u203A" })] })) : null] }));
                            })() })] }, group.id)))] }));
    }
    function renderSection() {
        if (!section)
            return null;
        if (section === 'password') {
            return (_jsxs("div", { className: "settings-card", children: [_jsx("h2", { className: "profile-section-title", children: "Change Password" }), !user.hasPassword ? (_jsx("p", { className: "muted", children: "This account signs in with Google and has no password to change." })) : (_jsxs("form", { className: "profile-form-grid", onSubmit: onChangePassword, children: [_jsx("p", { className: "muted", children: PASSWORD_RULES_HINT }), _jsx(PasswordField, { id: "acc-current", label: "Current password", autoComplete: "current-password", value: currentPassword, onChange: setCurrentPassword, required: true }), _jsx(PasswordField, { id: "acc-new", label: "New password", autoComplete: "new-password", value: newPassword, onChange: setNewPassword, minLength: 8, required: true }), _jsx(PasswordField, { id: "acc-confirm", label: "Confirm new password", autoComplete: "new-password", value: confirmPassword, onChange: setConfirmPassword, minLength: 8, required: true }), passwordError ? _jsx("p", { className: "error", children: passwordError }) : null, passwordInfo ? _jsx("p", { className: "muted", children: passwordInfo }) : null, _jsx("div", { className: "profile-actions", children: _jsx("button", { className: "btn btn-primary", type: "submit", disabled: passwordBusy ||
                                        !currentPassword ||
                                        !isStrongPassword(newPassword) ||
                                        newPassword !== confirmPassword, children: "Update Password" }) })] }))] }));
        }
        if (section === 'twoFactor') {
            return (_jsxs("div", { className: "settings-card", children: [_jsx("h2", { className: "profile-section-title", children: "Two-Factor Authentication" }), _jsx("p", { className: "muted", children: "Uses Google Authenticator (or any TOTP-compatible app)." }), _jsx("p", { className: `security-status${user.twoFactorEnabled ? ' on' : ''}`, children: user.twoFactorEnabled
                            ? 'Enabled — code required at login'
                            : 'Disabled — add an extra layer' }), twoFactorError ? _jsx("p", { className: "error", children: twoFactorError }) : null, twoFactorInfo ? _jsx("p", { className: "muted", children: twoFactorInfo }) : null, user.twoFactorEnabled ? (showDisableForm ? (_jsxs("form", { className: "profile-form-grid", onSubmit: onDisableTwoFactor, children: [_jsx(PasswordField, { id: "acc-disable", label: "Your password", autoComplete: "current-password", value: disablePassword, onChange: setDisablePassword, required: true }), _jsxs("div", { className: "profile-actions", children: [_jsx("button", { className: "btn btn-primary", type: "submit", disabled: disableBusy || !disablePassword, children: "Confirm Disable" }), _jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => {
                                            setShowDisableForm(false);
                                            setDisablePassword('');
                                            setTwoFactorError(null);
                                        }, children: "Cancel" })] })] })) : (_jsx("button", { type: "button", className: "btn btn-ghost", style: { color: 'var(--danger)' }, onClick: () => setShowDisableForm(true), children: "Disable 2FA" }))) : (_jsx("button", { type: "button", className: "btn btn-primary", style: { width: 'auto' }, onClick: () => navigate('/settings/2fa'), children: "Enable 2FA" }))] }));
        }
        if (section === 'sessions') {
            return (_jsxs("div", { className: "settings-card", children: [_jsx("h2", { className: "profile-section-title", children: "Active Sessions" }), _jsx("p", { className: "muted", children: "Devices signed into your account. Mark trusted ones you recognize, or end anything that looks unfamiliar." }), sessionsError ? _jsx("p", { className: "error", children: sessionsError }) : null, !sessionsLoaded ? (_jsx(ListSkeleton, { rows: 4 })) : (_jsxs(_Fragment, { children: [sessions.map((row) => {
                                const busy = sessionsBusyId === row.id;
                                return (_jsxs("div", { className: "settings-session-row", children: [_jsxs("div", { className: "settings-session-header", children: [_jsx("strong", { children: sessionTitle(row) }), row.current ? (_jsx("span", { className: "settings-session-badge", children: "This Device" })) : null] }), _jsxs("p", { className: "muted", children: ["Last active ", formatDateTime(row.lastSeenAt), row.ip ? ` · ${row.ip}` : ''] }), _jsxs("div", { className: "settings-session-actions", children: [_jsxs("label", { className: "settings-switch", children: [_jsx("span", { children: "Trusted" }), _jsx("input", { type: "checkbox", switch: true, checked: row.trusted, disabled: busy, onChange: (e) => void onToggleTrust(row, e.target.checked) })] }), !row.current ? (_jsx("button", { type: "button", className: "btn btn-ghost", style: { color: 'var(--danger)' }, disabled: busy, onClick: () => void onRevokeSession(row), children: "End" })) : (_jsx("span", { className: "muted", children: "Current" }))] })] }, row.id));
                            }), sessions.some((s) => !s.current) ? (_jsx("button", { type: "button", className: "btn btn-ghost", style: { color: 'var(--danger)', marginTop: 12 }, disabled: revokingOthers, onClick: () => void onRevokeOtherSessions(), children: revokingOthers
                                    ? 'Signing out…'
                                    : 'Sign out other devices' })) : null] }))] }));
        }
        if (section === 'recovery') {
            return (_jsxs("div", { className: "settings-card", children: [_jsx("h2", { className: "profile-section-title", children: "Recovery Email" }), _jsxs("p", { className: "muted", children: ["A second inbox for password resets if you lose access to", ' ', user.email, "."] }), recoveryError ? _jsx("p", { className: "error", children: recoveryError }) : null, recoveryInfo ? _jsx("p", { className: "muted", children: recoveryInfo }) : null, !recoveryLoaded ? (_jsx(ListSkeleton, { rows: 3 })) : recovery?.verified && recovery.recoveryEmail ? (_jsxs(_Fragment, { children: [_jsxs("p", { className: "security-status on", children: ["Verified \u00B7 ", recovery.recoveryEmail] }), _jsx("button", { type: "button", className: "btn btn-ghost", style: { color: 'var(--danger)' }, disabled: recoveryBusy, onClick: () => void onClearRecoveryEmail(), children: "Remove recovery email" })] })) : (_jsxs("div", { className: "profile-form-grid", children: [_jsxs("label", { children: ["Recovery email", _jsx("input", { type: "email", value: recoveryEmailDraft, onChange: (e) => setRecoveryEmailDraft(e.target.value), disabled: recoveryBusy, autoComplete: "email" })] }), _jsx("div", { className: "profile-actions", children: _jsx("button", { type: "button", className: "btn btn-primary", disabled: recoveryBusy || !recoveryEmailDraft.trim(), onClick: () => void onSendRecoveryCode(), children: recoveryBusy
                                        ? 'Sending…'
                                        : recoveryPendingEmail
                                            ? 'Resend code'
                                            : 'Send verification code' }) }), recoveryPendingEmail ? (_jsxs(_Fragment, { children: [_jsxs("p", { className: "muted", children: ["Enter the 6-digit code sent to ", recoveryPendingEmail, "."] }), _jsxs("label", { children: ["6-digit code", _jsx("input", { value: recoveryCode, onChange: (e) => setRecoveryCode(e.target.value), maxLength: 6, inputMode: "numeric", disabled: recoveryBusy })] }), _jsx("div", { className: "profile-actions", children: _jsx("button", { type: "button", className: "btn btn-primary", disabled: recoveryBusy || recoveryCode.trim().length !== 6, onClick: () => void onVerifyRecoveryCode(), children: recoveryBusy ? 'Verifying…' : 'Verify email' }) })] })) : null] }))] }));
        }
        if (section === 'danger') {
            return _jsx(AccountLifecyclePanel, {});
        }
        // privacy
        return (_jsxs("div", { className: "settings-card", children: [_jsx("h2", { className: "profile-section-title", children: "Visible To Teammates" }), _jsx("p", { className: "muted", children: "Turn on what others can see on your member profile. Off means hidden \u2014 your own Profile screen still shows everything." }), !privacyLoaded ? (_jsx(ListSkeleton, { rows: 5 })) : (_jsxs(_Fragment, { children: [_jsx("p", { className: "settings-section-label", children: "Contact" }), PRIVACY_TOGGLES.map((row) => (_jsxs("label", { className: "settings-privacy-row", children: [_jsxs("div", { className: "settings-row-body", children: [_jsx("span", { className: "settings-row-label", children: row.label }), _jsx("span", { className: "settings-row-sub", children: row.hint })] }), _jsx("input", { type: "checkbox", switch: true, checked: privacy[row.key], disabled: savingPrivacyKey === row.key, onChange: (e) => void onTogglePrivacy(row.key, e.target.checked) })] }, row.key))), _jsx("p", { className: "settings-section-label", children: "Games \u2014 IGN & UID" }), _jsx("p", { className: "muted", children: "Control IGN and UID separately for each title you play." }), GAME_OPTIONS.map((opt) => {
                            const vis = gameVisibility[opt.id];
                            const nameKey = `${opt.id}:name`;
                            const uidKey = `${opt.id}:uid`;
                            const uidLabel = opt.id === 'LOL' ? 'Riot ID / UID' : 'UID';
                            return (_jsxs("div", { className: "settings-game-privacy", children: [_jsx("strong", { children: opt.label }), _jsxs("label", { className: "settings-privacy-row", children: [_jsx("span", { className: "settings-row-label", children: "IGN" }), _jsx("input", { type: "checkbox", switch: true, checked: vis.showNameToMembers, disabled: savingPrivacyKey === nameKey, onChange: (e) => void onToggleGameVisibility(opt.id, 'showNameToMembers', e.target.checked) })] }), _jsxs("label", { className: "settings-privacy-row", children: [_jsx("span", { className: "settings-row-label", children: uidLabel }), _jsx("input", { type: "checkbox", switch: true, checked: vis.showUidToMembers, disabled: savingPrivacyKey === uidKey, onChange: (e) => void onToggleGameVisibility(opt.id, 'showUidToMembers', e.target.checked) })] })] }, opt.id));
                        })] }))] }));
    }
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: section ? sectionTitle(section) : 'Account Settings' }), _jsx("p", { children: section
                                ? 'Account security and privacy'
                                : 'Password, privacy, sessions, and account lifecycle' })] }) }), _jsxs("div", { className: "content settings-page", children: [_jsx("p", { className: "auth-footer", style: { marginTop: 0 }, children: _jsxs(Link, { to: section ? '/settings/account' : '/settings', children: ["\u2190 ", section ? 'Account Settings' : 'Settings'] }) }), section ? renderSection() : renderHub()] }), passwordBusy ? _jsx(SesLoader, { label: "Updating password" }) : null, disableBusy ? _jsx(SesLoader, { label: "Disabling 2FA" }) : null] }));
}
