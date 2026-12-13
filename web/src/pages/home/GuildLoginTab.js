import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { GoogleSignInButton } from '../../auth/GoogleSignInButton';
import { PasswordField } from '../../auth/PasswordField';
import { useAuth } from '../../auth/AuthContext';
import { extractInviteToken, savePendingInvite } from '../../auth/invitePending';
import { postAuthPath } from '../../auth/postAuthPath';
import { SesLoader } from '../../ui/SesLoader';
const GUILD_HOME = '/guild';
function errorMessage(err, fallback) {
    const msg = err
        ?.response?.data?.message;
    return Array.isArray(msg) ? msg.join(', ') : msg?.toString() || fallback;
}
/** Public sign-in card — login only (no signup). Used on Home + Guild tabs. */
export function GuildLoginTab() {
    const { login, loginWithGoogle, user, org } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const [searchParams] = useSearchParams();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    const resetSuccess = Boolean(location.state
        ?.passwordResetSuccess);
    useEffect(() => {
        // Invite deep-links still stash the token so join runs after sign-in.
        const invite = extractInviteToken(searchParams.get('invite') || '');
        const ref = searchParams.get('ref')?.trim() || undefined;
        const seat = searchParams.get('seat') === 'roster' ? 'roster' : undefined;
        if (invite)
            savePendingInvite(invite, ref, seat);
    }, [searchParams]);
    if (user) {
        return (_jsxs("div", { className: "guild-login-card", children: [_jsxs("p", { className: "landing-section-lead", children: ["You're signed in as ", user.name, ". Guild membership stays separate from the esports roster."] }), _jsx("button", { type: "button", className: "landing-cta", onClick: () => navigate(org && !org.isOwner ? '/app' : GUILD_HOME), children: org && !org.isOwner ? 'Open team' : 'Open guild' })] }));
    }
    async function onSubmit(e) {
        e.preventDefault();
        setError(null);
        setBusy(true);
        try {
            const challenge = await login(email.trim(), password);
            if ('requiresEmailVerification' in challenge) {
                navigate('/verify-email', {
                    state: {
                        challengeToken: challenge.challengeToken,
                        email,
                        next: GUILD_HOME,
                    },
                });
                return;
            }
            if ('requiresTwoFactor' in challenge) {
                navigate('/2fa', {
                    state: { challengeToken: challenge.challengeToken, next: GUILD_HOME },
                });
                return;
            }
            navigate(postAuthPath(challenge.user, challenge.org));
        }
        catch (err) {
            setError(errorMessage(err, 'Login failed'));
        }
        finally {
            setBusy(false);
        }
    }
    async function onGoogle(idToken) {
        setError(null);
        setBusy(true);
        try {
            const challenge = await loginWithGoogle(idToken);
            if ('requiresTwoFactor' in challenge) {
                navigate('/2fa', {
                    state: { challengeToken: challenge.challengeToken, next: GUILD_HOME },
                });
                return;
            }
            navigate(postAuthPath(challenge.user, challenge.org));
        }
        catch (err) {
            setError(errorMessage(err, 'Google sign-in failed'));
        }
        finally {
            setBusy(false);
        }
    }
    return (_jsxs("div", { className: "guild-login-card", children: [_jsxs("div", { className: "auth-mode-copy", children: [_jsx("h2", { children: "Welcome back" }), _jsx("p", { className: "landing-section-lead", children: "Sign in to your guild. This does not add you to the esports roster." })] }), _jsxs("form", { className: "team-login-form", onSubmit: onSubmit, children: [_jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "guild-email", children: "Email" }), _jsx("input", { id: "guild-email", type: "email", autoComplete: "email", value: email, onChange: (e) => setEmail(e.target.value), required: true })] }), _jsx(PasswordField, { id: "guild-password", label: "Password", autoComplete: "current-password", value: password, onChange: setPassword, required: true }), _jsx("p", { className: "auth-footer team-login-forgot", children: _jsx(Link, { to: "/forgot-password", children: "Forgot password?" }) }), resetSuccess ? (_jsx("p", { className: "muted", children: "Password reset \u2014 sign in with your new password." })) : null, error ? _jsx("p", { className: "error", children: error }) : null, _jsx("button", { className: "landing-cta", type: "submit", disabled: busy, children: "Sign in" }), _jsx("p", { className: "team-auth-or", children: "or" }), _jsx(GoogleSignInButton, { disabled: busy, onCredential: onGoogle, onError: setError })] }), busy ? _jsx(SesLoader, { label: "Signing in" }) : null] }));
}
