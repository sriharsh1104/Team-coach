import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import * as authApi from '../api/auth';
import { SesLoader } from '../ui/SesLoader';
export function ForgotPasswordPage() {
    const navigate = useNavigate();
    const [email, setEmail] = useState('');
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    async function onSubmit(e) {
        e.preventDefault();
        setError(null);
        setBusy(true);
        try {
            await authApi.forgotPassword(email.trim());
            navigate('/reset-password', { state: { email: email.trim() } });
        }
        catch (err) {
            const msg = err
                ?.response?.data?.message;
            setError(Array.isArray(msg) ? msg.join(', ') : msg?.toString() || 'Something went wrong');
        }
        finally {
            setBusy(false);
        }
    }
    return (_jsxs("div", { className: "auth-shell", children: [_jsx("div", { className: "brand-watermark auth", "aria-hidden": "true", children: _jsx("img", { src: "/sacred-logo-512.png", alt: "" }) }), _jsxs("form", { className: "auth-card", onSubmit: onSubmit, children: [_jsxs("h1", { className: "brand", children: ["Sacred ", _jsx("span", { children: "Esports" })] }), _jsx("h2", { className: "auth-title", children: "Forgot password" }), _jsx("p", { className: "auth-sub", children: "Enter your account email and we'll send you a code to reset your password." }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "email", children: "Email" }), _jsx("input", { id: "email", type: "email", autoComplete: "email", value: email, onChange: (e) => setEmail(e.target.value), required: true })] }), error ? _jsx("p", { className: "error", children: error }) : null, _jsx("button", { className: "btn btn-primary", type: "submit", disabled: busy, children: "Send code" }), _jsx("p", { className: "auth-footer", children: _jsx(Link, { to: "/", children: "\u2190 Back to log in" }) })] }), busy ? _jsx(SesLoader, { label: "Sending code" }) : null] }));
}
