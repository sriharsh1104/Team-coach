import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import * as authApi from '../api/auth';
import { PasswordField } from '../auth/PasswordField';
import { useAuth } from '../auth/AuthContext';
import { isStrongPassword, PASSWORD_RULES_ERROR, PASSWORD_RULES_HINT, } from '../auth/passwordRules';
import { BookStage, useBookTabs } from '../ui/BookTabs';
import { SesLoader } from '../ui/SesLoader';
const TABS = [
    { id: 'password', label: 'Password' },
    { id: 'twoFactor', label: '2FA' },
];
const TAB_IDS = TABS.map((t) => t.id);
function apiError(err, fallback) {
    const msg = err
        ?.response?.data?.message;
    if (Array.isArray(msg))
        return msg.join(', ');
    return msg?.toString() || fallback;
}
export function SecurityPage() {
    const { user, applyAuthResponse, refreshUser } = useAuth();
    const navigate = useNavigate();
    const { tab, openTab, turn } = useBookTabs(TAB_IDS, 'password');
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
    if (!user)
        return null;
    // Narrowed local — nested render helpers don't keep the null check.
    const me = user;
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
    function renderTab(active) {
        if (active === 'password') {
            return (_jsxs("div", { children: [_jsx("h2", { className: "profile-section-title", children: "Change Password" }), !me.hasPassword ? (_jsx("p", { className: "muted", children: "This account signs in with Google and has no password to change." })) : (_jsxs("form", { className: "profile-form-grid", onSubmit: onChangePassword, children: [_jsx("p", { className: "muted", children: PASSWORD_RULES_HINT }), _jsx(PasswordField, { id: "sec-current", label: "Current password", autoComplete: "current-password", value: currentPassword, onChange: setCurrentPassword, required: true }), _jsx(PasswordField, { id: "sec-new", label: "New password", autoComplete: "new-password", value: newPassword, onChange: setNewPassword, minLength: 8, required: true }), _jsx(PasswordField, { id: "sec-confirm", label: "Confirm new password", autoComplete: "new-password", value: confirmPassword, onChange: setConfirmPassword, minLength: 8, required: true }), passwordError ? _jsx("p", { className: "error", children: passwordError }) : null, passwordInfo ? _jsx("p", { className: "muted", children: passwordInfo }) : null, _jsx("div", { className: "profile-actions", children: _jsx("button", { className: "btn btn-primary", type: "submit", disabled: passwordBusy ||
                                        !currentPassword ||
                                        !isStrongPassword(newPassword) ||
                                        newPassword !== confirmPassword, children: "Update Password" }) })] }))] }));
        }
        return (_jsxs("div", { children: [_jsx("h2", { className: "profile-section-title", children: "Two-Factor Authentication" }), _jsx("p", { className: "muted", children: "Uses Google Authenticator (or any TOTP-compatible app)." }), _jsx("p", { className: `security-status${me.twoFactorEnabled ? ' on' : ''}`, children: me.twoFactorEnabled
                        ? 'Enabled — code required at login'
                        : 'Disabled — add an extra layer' }), twoFactorError ? _jsx("p", { className: "error", children: twoFactorError }) : null, twoFactorInfo ? _jsx("p", { className: "muted", children: twoFactorInfo }) : null, me.twoFactorEnabled ? (showDisableForm ? (_jsxs("form", { className: "profile-form-grid", onSubmit: onDisableTwoFactor, children: [_jsx(PasswordField, { id: "sec-disable", label: "Your password", autoComplete: "current-password", value: disablePassword, onChange: setDisablePassword, required: true }), _jsxs("div", { className: "profile-actions", children: [_jsx("button", { className: "btn btn-primary", type: "submit", disabled: disableBusy || !disablePassword, children: "Confirm Disable" }), _jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => {
                                        setShowDisableForm(false);
                                        setDisablePassword('');
                                        setTwoFactorError(null);
                                    }, children: "Cancel" })] })] })) : (_jsx("button", { type: "button", className: "btn btn-ghost", style: { color: 'var(--danger)' }, onClick: () => setShowDisableForm(true), children: "Disable 2FA" }))) : (_jsx("button", { type: "button", className: "btn btn-primary", style: { width: 'auto' }, onClick: () => navigate('/settings/2fa'), children: "Enable 2FA" }))] }));
    }
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: "Security" }), _jsx("p", { children: "Password and two-factor authentication" })] }) }), _jsxs("div", { className: "content profile-page", children: [_jsx("nav", { className: "pill-switch", "aria-label": "Security sections", role: "tablist", children: TABS.map((t) => (_jsx("button", { type: "button", role: "tab", "aria-selected": tab === t.id, className: `pill-switch-btn${tab === t.id ? ' active' : ''}`, onClick: () => openTab(t.id), children: t.label }, t.id))) }), _jsx(BookStage, { tab: tab, turn: turn, className: "panel profile-panel book-profile-panel security-panel", children: (active) => renderTab(active) }), _jsx("p", { className: "auth-footer", children: _jsx(Link, { to: "/profile", children: "Back to profile" }) })] }), passwordBusy ? _jsx(SesLoader, { label: "Updating password" }) : null, disableBusy ? _jsx(SesLoader, { label: "Disabling 2FA" }) : null] }));
}
