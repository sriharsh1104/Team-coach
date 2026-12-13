import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { emailCompact } from '../auth/emailCompact';
import { useAuth } from '../auth/AuthContext';
import { postAuthPath } from '../auth/postAuthPath';
import { SesLoader } from '../ui/SesLoader';
const OTP_LENGTH = 6;
const EMPTY_CODE = ' '.repeat(OTP_LENGTH);
function otpDigits(code) {
    return code.padEnd(OTP_LENGTH, ' ').slice(0, OTP_LENGTH).split('');
}
export function VerifyEmailPage() {
    const { completeEmailVerification, resendEmailVerification } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const state = (location.state || {});
    const [code, setCode] = useState(EMPTY_CODE);
    const [error, setError] = useState(null);
    const [info, setInfo] = useState(null);
    const [pending, setPending] = useState(null);
    if (!state.challengeToken) {
        return (_jsxs("div", { className: "auth-shell", children: [_jsx("div", { className: "brand-watermark auth", "aria-hidden": "true", children: _jsx("img", { src: "/sacred-logo-512.png", alt: "" }) }), _jsxs("div", { className: "auth-card", children: [_jsx("p", { className: "auth-sub", children: "No verification session. Start from sign-in." }), _jsx(Link, { to: "/", children: "Back to sign in" })] })] }));
    }
    async function onSubmit(e) {
        e.preventDefault();
        const otp = code.replace(/\s/g, '');
        if (otp.length !== OTP_LENGTH) {
            setError('Enter the full code');
            return;
        }
        setPending('verify');
        setError(null);
        try {
            const auth = await completeEmailVerification(state.challengeToken, otp);
            navigate(state.next === '/guild' && auth.user.profileComplete
                ? '/guild'
                : postAuthPath(auth.user, auth.org));
        }
        catch (err) {
            const msg = err
                ?.response?.data?.message;
            setError(Array.isArray(msg) ? msg.join(', ') : msg?.toString() || 'Invalid code');
        }
        finally {
            setPending(null);
        }
    }
    async function onResend() {
        setInfo(null);
        setError(null);
        setPending('resend');
        try {
            await resendEmailVerification(state.challengeToken);
            setCode(EMPTY_CODE);
            setInfo('Code resent.');
        }
        catch {
            setError('Could not resend code');
        }
        finally {
            setPending(null);
        }
    }
    const shownEmail = state.email ? emailCompact(state.email) : 'your email';
    function onCodeChange(next) {
        setCode(next);
        setError(null);
    }
    return (_jsxs("div", { className: "auth-shell", children: [_jsx("div", { className: "brand-watermark auth", "aria-hidden": "true", children: _jsx("img", { src: "/sacred-logo-512.png", alt: "" }) }), _jsxs("form", { className: "auth-card", onSubmit: onSubmit, children: [_jsxs("button", { type: "button", className: "auth-back", onClick: () => navigate(-1), children: [_jsx("span", { className: "auth-back-chevron", "aria-hidden": "true" }), "Back"] }), _jsx("h1", { className: "brand", children: "Verify email" }), _jsxs("p", { className: "auth-sub", children: ["Enter the code sent to ", shownEmail, "."] }), _jsxs("div", { className: "field", children: [_jsx("span", { className: "otp-label", id: "otp-label", children: "Code" }), _jsx(OtpBoxes, { value: code, onChange: onCodeChange, disabled: pending !== null })] }), error ? _jsx("p", { className: "error", children: error }) : null, info ? _jsx("p", { className: "muted", children: info }) : null, _jsx("button", { className: "btn btn-primary", type: "submit", disabled: pending !== null, children: "Verify" }), _jsx("button", { type: "button", className: "otp-resend", onClick: onResend, disabled: pending !== null, children: "Resend code" })] }), pending ? _jsx(SesLoader, { label: pending === 'verify' ? 'Verifying' : 'Sending code' }) : null] }));
}
function OtpBoxes({ value, onChange, disabled, }) {
    const refs = useRef([]);
    const digits = otpDigits(value);
    function focusAt(index) {
        refs.current[Math.max(0, Math.min(index, OTP_LENGTH - 1))]?.focus();
    }
    function commit(next) {
        onChange(next.map((digit) => digit.trim() || ' ').join(''));
    }
    function applyDigits(raw, start) {
        const chars = raw.replace(/\D/g, '').slice(0, OTP_LENGTH - start).split('');
        if (chars.length === 0)
            return;
        const next = digits.slice();
        chars.forEach((ch, offset) => {
            next[start + offset] = ch;
        });
        commit(next);
        focusAt(Math.min(start + chars.length, OTP_LENGTH - 1));
    }
    return (_jsx("div", { className: "otp-boxes", role: "group", "aria-labelledby": "otp-label", children: digits.map((digit, index) => (_jsx("input", { ref: (node) => {
                refs.current[index] = node;
            }, className: "otp-box", inputMode: "numeric", autoComplete: index === 0 ? 'one-time-code' : 'off', "aria-label": `Digit ${index + 1} of ${OTP_LENGTH}`, maxLength: index === 0 ? OTP_LENGTH : 1, value: digit.trim(), disabled: disabled, autoFocus: index === 0, onChange: (e) => {
                const raw = e.target.value;
                if (!raw) {
                    const next = digits.slice();
                    next[index] = ' ';
                    commit(next);
                    return;
                }
                applyDigits(raw, index);
            }, onKeyDown: (e) => {
                if (e.key === 'Backspace') {
                    e.preventDefault();
                    const next = digits.slice();
                    if (digit.trim()) {
                        next[index] = ' ';
                        commit(next);
                    }
                    else if (index > 0) {
                        next[index - 1] = ' ';
                        commit(next);
                        focusAt(index - 1);
                    }
                    return;
                }
                if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    focusAt(index - 1);
                }
                if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    focusAt(index + 1);
                }
            }, onPaste: (e) => {
                const text = e.clipboardData?.getData('text');
                if (!text)
                    return;
                e.preventDefault();
                applyDigits(text, index);
            }, onFocus: (e) => e.currentTarget.select() }, index))) }));
}
