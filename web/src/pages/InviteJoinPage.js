import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import * as orgApi from '../api/org';
import { useAuth } from '../auth/AuthContext';
import { clearPendingInvite, extractInviteToken, inviteJoinPath, savePendingInvite, } from '../auth/invitePending';
import { postAuthPath } from '../auth/postAuthPath';
import { SesLoader } from '../ui/SesLoader';
const APP_PACKAGE = 'com.teamcoach.app';
const APP_SCHEME = 'teamcoach';
function isAndroidBrowser() {
    return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
}
/** Link that opens the installed Android app straight on this invite. */
function appInviteLink(token, seat, ref) {
    const qs = new URLSearchParams();
    if (seat === 'roster')
        qs.set('seat', 'roster');
    if (ref)
        qs.set('ref', ref);
    const query = qs.toString();
    return `intent://join/${encodeURIComponent(token)}${query ? `?${query}` : ''}#Intent;scheme=${APP_SCHEME};package=${APP_PACKAGE};end`;
}
function errorMessage(err) {
    const msg = err
        ?.response?.data?.message;
    return Array.isArray(msg)
        ? msg.join(', ')
        : msg?.toString() || 'Could not join';
}
/**
 * /join/:token — shareable invite + QR target.
 * Default: guild only. `?seat=roster` (owner/coach share link) joins guild +
 * esports roster as Player.
 */
export function InviteJoinPage() {
    const { token: rawToken } = useParams();
    const [searchParams] = useSearchParams();
    const token = extractInviteToken(rawToken || '');
    const invitedByUserId = searchParams.get('ref')?.trim() || undefined;
    const seat = searchParams.get('seat') === 'roster' ? 'roster' : 'guild';
    const { isLoading, user, org, guild, setOrg, setGuild } = useAuth();
    const navigate = useNavigate();
    const [error, setError] = useState(null);
    const [requestedOrgName, setRequestedOrgName] = useState(null);
    const [busy, setBusy] = useState(false);
    // On Android, offer the app first (it joins in one tap). "Continue in
    // browser" or ?web=1 falls back to the normal web flow below.
    const [webMode, setWebMode] = useState(() => !isAndroidBrowser() || searchParams.get('web') === '1');
    const appLink = token ? appInviteLink(token, seat, invitedByUserId) : '';
    useEffect(() => {
        if (webMode || !appLink)
            return;
        const t = window.setTimeout(() => {
            window.location.href = appLink;
        }, 200);
        return () => window.clearTimeout(t);
    }, [webMode, appLink]);
    useEffect(() => {
        if (!webMode)
            return;
        if (!token) {
            setError('This invite link is missing a code.');
            return;
        }
        savePendingInvite(token, invitedByUserId, seat);
        if (isLoading)
            return;
        if (!user) {
            // Public web is login-only; invite token is stashed so join runs after
            // sign-in. New accounts use the mobile app.
            const qs = new URLSearchParams({ invite: token });
            if (invitedByUserId)
                qs.set('ref', invitedByUserId);
            if (seat === 'roster')
                qs.set('seat', 'roster');
            navigate(`/?${qs.toString()}`, { replace: true });
            return;
        }
        if (!user.profileComplete) {
            navigate('/profile', { replace: true });
            return;
        }
        if (org || (seat === 'guild' && guild)) {
            clearPendingInvite();
            navigate(postAuthPath(user, org), { replace: true });
            return;
        }
        let cancelled = false;
        (async () => {
            setBusy(true);
            setError(null);
            try {
                if (seat === 'roster') {
                    const joined = await orgApi.joinOrg({ referralToken: token });
                    if (cancelled)
                        return;
                    setOrg({
                        id: joined.id,
                        name: joined.name,
                        role: joined.myRole,
                        isOwner: joined.isOwner,
                    });
                    setGuild({ id: joined.id, name: joined.name, role: 'MEMBER' });
                    clearPendingInvite();
                    navigate('/app', { replace: true });
                }
                else {
                    const joined = await orgApi.joinGuild({
                        referralToken: token,
                        invitedByUserId,
                    });
                    if (cancelled)
                        return;
                    clearPendingInvite();
                    if (joined.status === 'ALREADY_MEMBER') {
                        setGuild({ id: joined.id, name: joined.name, role: joined.role });
                        navigate('/guild', { replace: true });
                    }
                    else {
                        // The link only found the guild — the owner still has to accept
                        // the request it just filed, same as a browse-list ask.
                        setRequestedOrgName(joined.name);
                    }
                }
            }
            catch (err) {
                if (cancelled)
                    return;
                setError(errorMessage(err));
                clearPendingInvite();
            }
            finally {
                if (!cancelled)
                    setBusy(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [
        webMode,
        token,
        invitedByUserId,
        seat,
        isLoading,
        user,
        org,
        guild,
        navigate,
        setOrg,
        setGuild,
    ]);
    if (!webMode && token) {
        return (_jsx("div", { className: "auth-shell", children: _jsxs("div", { className: "auth-card", children: [_jsx("h1", { className: "brand", children: "Invite" }), _jsx("p", { children: seat === 'roster'
                            ? 'You were invited to join the esports roster.'
                            : 'You were invited to join a guild.' }), _jsx("a", { className: "btn btn-primary", href: appLink, children: "Open in the app" }), _jsx("p", { className: "auth-footer", children: "App not installed?" }), _jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => setWebMode(true), children: "Continue in browser" })] }) }));
    }
    if (requestedOrgName) {
        return (_jsx("div", { className: "auth-shell", children: _jsxs("div", { className: "auth-card", children: [_jsx("h1", { className: "brand", children: "Request sent" }), _jsxs("p", { children: ["Your request to join ", requestedOrgName, " is waiting on the owner to accept it. You'll be let in as soon as they do."] }), _jsx("p", { className: "auth-footer", children: _jsx(Link, { to: "/", children: "Back home" }) })] }) }));
    }
    if (error) {
        return (_jsx("div", { className: "auth-shell", children: _jsxs("div", { className: "auth-card", children: [_jsx("h1", { className: "brand", children: "Invite" }), _jsx("p", { className: "error", children: error }), _jsxs("p", { className: "auth-footer", children: [_jsx(Link, { to: "/", children: "Back home" }), ' · ', _jsx(Link, { to: token ? inviteJoinPath(token, invitedByUserId, seat) : '/', children: "Try again" })] })] }) }));
    }
    return (_jsx(_Fragment, { children: (isLoading || busy || !user) && (_jsx(SesLoader, { label: busy
                ? seat === 'roster'
                    ? 'Joining roster'
                    : 'Joining guild'
                : 'Opening invite' })) }));
}
