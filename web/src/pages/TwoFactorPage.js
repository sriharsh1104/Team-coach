import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { postAuthPath } from '../auth/postAuthPath';
import { SesLoader } from '../ui/SesLoader';
export function TwoFactorPage() {
    const { completeTwoFactorLogin } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const state = (location.state || {});
    const challengeToken = state.challengeToken;
    const [code, setCode] = useState('');
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    if (!challengeToken) {
        return (_jsxs("div", { className: "auth-shell", children: [_jsx("div", { className: "brand-watermark auth", "aria-hidden": "true", children: _jsx("img", { src: "/sacred-logo-512.png", alt: "" }) }), _jsxs("div", { className: "auth-card", children: [_jsx("p", { className: "auth-sub", children: "No 2FA challenge. Sign in again." }), _jsx(Link, { to: "/", children: "Back to login" })] })] }));
    }
    async function onSubmit(e) {
        e.preventDefault();
        if (!challengeToken)
            return;
        setBusy(true);
        setError(null);
        try {
            const auth = await completeTwoFactorLogin(challengeToken, {
                code: code.trim(),
            });
            navigate(state.next && auth.user.profileComplete
                ? state.next
                : postAuthPath(auth.user, auth.org));
        }
        catch (err) {
            const msg = err
                ?.response?.data?.message;
            setError(Array.isArray(msg) ? msg.join(', ') : msg?.toString() || 'Invalid code');
        }
        finally {
            setBusy(false);
        }
    }
    return (_jsxs("div", { className: "auth-shell", children: [_jsx("div", { className: "brand-watermark auth", "aria-hidden": "true", children: _jsx("img", { src: "/sacred-logo-512.png", alt: "" }) }), _jsxs("form", { className: "auth-card", onSubmit: onSubmit, children: [_jsx("h1", { className: "brand", children: "Two-factor" }), _jsx("p", { className: "auth-sub", children: "Enter the code from your authenticator app." }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "code", children: "Code" }), _jsx("input", { id: "code", value: code, onChange: (e) => setCode(e.target.value), required: true })] }), error ? _jsx("p", { className: "error", children: error }) : null, _jsx("button", { className: "btn btn-primary", type: "submit", disabled: busy, children: "Continue" })] }), busy ? _jsx(SesLoader, { label: "Verifying" }) : null] }));
}
