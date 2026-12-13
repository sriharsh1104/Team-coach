import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import * as authApi from '../api/auth';
import { useAuth } from '../auth/AuthContext';
import { copyText } from '../lib/copyText';
import { SesLoader } from '../ui/SesLoader';
import { IconButton } from '../ui/IconButton';
function apiError(err, fallback) {
    const msg = err
        ?.response?.data?.message;
    if (Array.isArray(msg))
        return msg.join(', ');
    return msg?.toString() || fallback;
}
export function TwoFactorSetupPage() {
    const { refreshUser } = useAuth();
    const navigate = useNavigate();
    const [password, setPassword] = useState('');
    const [starting, setStarting] = useState(false);
    const [startError, setStartError] = useState(null);
    const [secret, setSecret] = useState('');
    const [qrCodeDataUrl, setQrCodeDataUrl] = useState('');
    const [code, setCode] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [backupCodes, setBackupCodes] = useState(null);
    const [copied, setCopied] = useState(null);
    // Setup/enable both require re-entering the current password — a stolen
    // access token alone must never be enough to plant 2FA on someone's
    // account (see backend/src/auth/auth.service.ts assertCurrentPassword).
    async function onStart(e) {
        e.preventDefault();
        setStarting(true);
        setStartError(null);
        try {
            const result = await authApi.setupTwoFactor(password);
            setSecret(result.secret);
            setQrCodeDataUrl(result.qrCodeDataUrl);
        }
        catch (err) {
            setStartError(apiError(err, 'Could not start setup'));
        }
        finally {
            setStarting(false);
        }
    }
    async function onEnable(e) {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
            const result = await authApi.enableTwoFactor(code.trim(), password);
            await refreshUser();
            setBackupCodes(result.backupCodes);
        }
        catch (err) {
            setError(apiError(err, 'Check the code and try again'));
        }
        finally {
            setBusy(false);
        }
    }
    async function onCopy(value) {
        const ok = await copyText(value);
        if (ok) {
            setCopied(value);
            window.setTimeout(() => setCopied(null), 1500);
        }
    }
    if (!secret) {
        return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: "Enable 2FA" }), _jsx("p", { children: "Confirm your password to continue" })] }) }), _jsx("div", { className: "content profile-page", children: _jsx("div", { className: "panel profile-panel", children: _jsxs("form", { className: "profile-form-grid", onSubmit: onStart, children: [_jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "twofa-password", children: "Current password" }), _jsx("input", { id: "twofa-password", type: "password", autoComplete: "current-password", value: password, onChange: (e) => setPassword(e.target.value), required: true })] }), startError ? _jsx("p", { className: "error", children: startError }) : null, _jsxs("div", { className: "profile-actions", children: [_jsx("button", { className: "btn btn-primary", type: "submit", disabled: starting || !password, children: "Continue" }), _jsx(Link, { className: "btn btn-ghost", to: "/settings/account/twoFactor", children: "Cancel" })] })] }) }) }), starting ? _jsx(SesLoader, { label: "Checking password" }) : null] }));
    }
    if (backupCodes) {
        return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: "Two-Factor Enabled" }), _jsx("p", { children: "Save your backup codes" })] }) }), _jsx("div", { className: "content profile-page", children: _jsxs("div", { className: "panel profile-panel", children: [_jsx("p", { className: "muted", style: { marginTop: 0 }, children: "Save these backup codes somewhere safe. Each one can be used once if you lose your authenticator app \u2014 they will not be shown again." }), _jsx("ul", { className: "backup-code-list", children: backupCodes.map((backupCode) => (_jsxs("li", { className: "backup-code-row", children: [_jsx("code", { children: backupCode }), _jsx(IconButton, { icon: copied === backupCode ? 'check' : 'copy', label: copied === backupCode ? 'Copied' : 'Copy', onClick: () => onCopy(backupCode) })] }, backupCode))) }), _jsx("button", { type: "button", className: "btn btn-primary", style: { width: 'auto', marginTop: 16 }, onClick: () => navigate('/settings/account/twoFactor'), children: "I've saved these codes" })] }) })] }));
    }
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: "Enable 2FA" }), _jsx("p", { children: "Scan with your authenticator app" })] }) }), _jsx("div", { className: "content profile-page", children: _jsxs("div", { className: "panel profile-panel", children: [qrCodeDataUrl ? (_jsx("img", { className: "twofa-qr", src: qrCodeDataUrl, alt: "2FA QR code" })) : null, _jsx("p", { className: "muted", children: "Can't scan? Enter this code manually:" }), _jsxs("div", { className: "profile-field-row", style: { marginBottom: 16 }, children: [_jsx("code", { className: "profile-field-value", children: secret }), _jsx(IconButton, { icon: copied === secret ? 'check' : 'copy', label: copied === secret ? 'Copied' : 'Copy', onClick: () => onCopy(secret) })] }), _jsxs("form", { className: "profile-form-grid", onSubmit: onEnable, children: [_jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "twofa-code", children: "Authenticator code" }), _jsx("input", { id: "twofa-code", inputMode: "numeric", autoComplete: "one-time-code", value: code, onChange: (e) => setCode(e.target.value), required: true })] }), error ? _jsx("p", { className: "error", children: error }) : null, _jsxs("div", { className: "profile-actions", children: [_jsx("button", { className: "btn btn-primary", type: "submit", disabled: busy || !code.trim(), children: "Enable 2FA" }), _jsx(Link, { className: "btn btn-ghost", to: "/settings/account/twoFactor", children: "Cancel" })] })] })] }) }), busy ? _jsx(SesLoader, { label: "Enabling 2FA" }) : null] }));
}
