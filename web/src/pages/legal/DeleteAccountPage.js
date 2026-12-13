import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import * as usersApi from '../../api/users';
import { PasswordField } from '../../auth/PasswordField';
import { useAuth } from '../../auth/AuthContext';
import { LegalDocLayout } from './LegalDocLayout';
const CONTACT_EMAIL = 'sacredesportsss@gmail.com';
const DELETE_MAILTO = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Sacred Team Coach — Account deletion request')}&body=${encodeURIComponent('Please delete my Sacred Team Coach account and associated personal data.\n\nAccount email: \n\nI confirm I want permanent deletion.\n')}`;
function apiError(err, fallback) {
    const msg = err
        ?.response?.data?.message;
    if (Array.isArray(msg))
        return msg.join(', ');
    return msg?.toString() || fallback;
}
/**
 * Google Play requires a public web URL where users can request account
 * deletion outside the app. Logged-in users can delete here; others can
 * email support or sign in first.
 */
export function DeleteAccountPage() {
    const { user, logout } = useAuth();
    const navigate = useNavigate();
    const [confirmEmail, setConfirmEmail] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [done, setDone] = useState(false);
    const hasPassword = !!user?.hasPassword;
    const canSubmit = confirmEmail.trim().length > 3 &&
        (!hasPassword || password.trim().length >= 8);
    async function onDelete(e) {
        e.preventDefault();
        if (!user || !canSubmit)
            return;
        setBusy(true);
        setError(null);
        try {
            await usersApi.deleteMyAccount({
                confirmEmail: confirmEmail.trim(),
                ...(hasPassword ? { password } : {}),
            });
            setDone(true);
            await logout();
        }
        catch (err) {
            setError(apiError(err, 'Could not delete account'));
        }
        finally {
            setBusy(false);
        }
    }
    return (_jsxs(LegalDocLayout, { title: "Delete Account", updated: "27 November 2026", children: [_jsx("p", { children: "Sacred Team Coach lets you permanently delete your account and associated personal data. Temporary deactivation is not the same as deletion." }), _jsx("h2", { children: "Option 1 \u2014 In the Mobile App" }), _jsxs("ol", { children: [_jsx("li", { children: "Open Sacred Team Coach and sign in" }), _jsx("li", { children: "Go to Settings \u2192 Account Settings \u2192 Delete Or Deactivate" }), _jsx("li", { children: "Choose Delete Account and confirm with your email (and password if you have one)" })] }), _jsx("h2", { children: "Option 2 \u2014 On This Website" }), done ? (_jsx("p", { className: "legal-ok", role: "status", children: "Your account has been deleted. You can close this page." })) : user ? (_jsxs("form", { className: "legal-delete-form", method: "post", action: "/delete-account", "aria-labelledby": "delete-form-heading", onSubmit: onDelete, children: [_jsx("h3", { id: "delete-form-heading", children: "Delete Signed-In Account" }), _jsxs("p", { children: ["Signed in as ", _jsx("strong", { children: user.email }), ". Type your email exactly to confirm. If you own a team, transfer ownership or delete the team first."] }), _jsxs("div", { className: "field", children: [_jsxs("label", { htmlFor: "delete-confirm-email", children: ["Confirm email ", _jsx("span", { "aria-hidden": "true", children: "*" })] }), _jsx("input", { id: "delete-confirm-email", name: "confirmEmail", type: "email", autoComplete: "email", autoCapitalize: "none", spellCheck: false, required: true, value: confirmEmail, onChange: (e) => setConfirmEmail(e.target.value), "aria-invalid": error ? true : undefined, "aria-describedby": error ? 'delete-error' : 'delete-email-help' }), _jsxs("span", { id: "delete-email-help", className: "hint", children: ["Must match ", user.email] })] }), hasPassword ? (_jsx(PasswordField, { id: "delete-password", label: "Password *", value: password, onChange: setPassword, autoComplete: "current-password", required: true, minLength: 8 })) : (_jsx("p", { className: "hint", children: "Google sign-in accounts confirm with email only." })), error ? (_jsx("p", { id: "delete-error", className: "error", role: "alert", children: error })) : null, _jsx("button", { className: "btn btn-danger", type: "submit", disabled: busy || !canSubmit, style: { width: '100%', marginTop: 4 }, children: busy ? 'Deleting…' : 'Permanently Delete Account' })] })) : (_jsxs("p", { children: [_jsx(Link, { to: "/", children: "Sign in" }), " on this site, then return here to delete your account, or use Option 3 below."] })), _jsx("h2", { children: "Option 3 \u2014 Email Request" }), _jsxs("p", { children: ["If you cannot sign in, email us from your account address:", ' ', _jsx("a", { href: DELETE_MAILTO, children: CONTACT_EMAIL }), ". Include the email on the account and that you want permanent deletion. We process requests as soon as reasonably possible (typically within a few days)."] }), _jsx("h2", { children: "What Gets Deleted" }), _jsxs("p", { children: ["Account profile, personal settings, and associated personal data in our primary systems. Limited security / legal logs may be retained for a short period where required. See the", ' ', _jsx(Link, { to: "/privacy", children: "Privacy Policy" }), " for details."] }), !done && user ? (_jsx("p", { className: "legal-footnote", children: _jsx("button", { type: "button", className: "linkish", onClick: () => {
                        void logout().then(() => navigate('/'));
                    }, children: "Sign out instead" }) })) : null] }));
}
