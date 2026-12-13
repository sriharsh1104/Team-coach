import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { knownRolesOnly, roleLabel } from '../api/roles';
import * as usersApi from '../api/users';
import { useCachedQuery } from '../hooks/useCachedQuery';
import { copyText } from '../lib/copyText';
import { ListSkeleton } from '../ui/ListSkeleton';
import { IconButton } from '../ui/IconButton';
import { CreatorBadge, ProBadge } from '../ui/GameBadge';
const SOCIAL = [
    { key: 'whatsappUrl', label: 'WhatsApp' },
    { key: 'instagramUrl', label: 'Instagram' },
    { key: 'discordUrl', label: 'Discord' },
    { key: 'youtubeUrl', label: 'YouTube' },
    { key: 'kickUrl', label: 'Kick' },
];
function roleBadge(role, isOwner) {
    if (!role)
        return isOwner ? 'Owner' : null;
    const label = role.charAt(0) + role.slice(1).toLowerCase();
    return `${label}${isOwner ? ' (Owner)' : ''}`;
}
function errorMessage(err) {
    const msg = err
        ?.response?.data?.message;
    return Array.isArray(msg) ? msg.join(', ') : msg?.toString() || 'Could not load profile';
}
function CopyRow({ label, value }) {
    const [copied, setCopied] = useState(false);
    return (_jsxs("div", { className: "member-profile-row", children: [_jsxs("div", { children: [_jsx("span", { className: "muted", children: label }), _jsx("strong", { children: value })] }), _jsx(IconButton, { icon: copied ? 'check' : 'copy', label: copied ? 'Copied' : 'Copy', onClick: async () => {
                    if (await copyText(value)) {
                        setCopied(true);
                        window.setTimeout(() => setCopied(false), 1200);
                    }
                } })] }));
}
/** Read-only teammate profile: game, devices, social — phone only if they opted in. */
export function MemberProfilePage() {
    const { userId } = useParams();
    const navigate = useNavigate();
    const { data: profile, error: loadError, loading: queryLoading, } = useCachedQuery(`member:${userId ?? ''}`, () => userId
        ? usersApi.getMemberProfile(userId)
        : Promise.reject(new Error('Missing member id')));
    const error = !userId
        ? 'Missing member id'
        : loadError && !profile
            ? errorMessage(loadError)
            : null;
    const loading = userId ? queryLoading : false;
    if (loading) {
        return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsx("div", { children: _jsx("h1", { children: "Member" }) }) }), _jsx("div", { className: "content", children: _jsx(ListSkeleton, { rows: 6 }) })] }));
    }
    if (error || !profile) {
        return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: "Member" }), _jsx("p", { children: _jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => navigate(-1), children: "Back" }) })] }) }), _jsx("div", { className: "content", children: _jsx("p", { className: "error", children: error ?? 'Not found' }) })] }));
    }
    const badge = roleBadge(profile.role, profile.isOwner);
    const gameRoles = knownRolesOnly(profile.roles ?? []);
    const socials = SOCIAL.filter((s) => profile[s.key]);
    const devices = profile.devices ?? [];
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsxs("h1", { className: "name-with-badge", children: [profile.isContentCreator ? _jsx(CreatorBadge, {}) : null, profile.role || profile.isOwner ? _jsx(ProBadge, {}) : null, _jsx("span", { children: profile.name })] }), _jsxs("p", { children: [badge ?? 'Guild member', ' · ', _jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => navigate(-1), children: "Back" })] })] }) }), _jsxs("div", { className: "content member-profile", children: [_jsxs("section", { className: "panel", children: [_jsx("h2", { className: "profile-section-title", children: "Game" }), gameRoles.length > 0 ? (_jsx("p", { className: "member-role-chips", children: gameRoles.map((role) => (_jsx("span", { className: "role-chip", children: roleLabel(role) }, role))) })) : (_jsx("p", { className: "muted", children: "No in-game role set yet" })), profile.inGameName ? (_jsx(CopyRow, { label: "In-game name", value: profile.inGameName })) : null, profile.inGameUid ? (_jsx(CopyRow, { label: "UID", value: profile.inGameUid })) : null, profile.phone ? (_jsx(CopyRow, { label: profile.phoneVerifiedAt ? 'Phone (verified)' : 'Phone', value: profile.phone })) : null, !profile.inGameName && !profile.inGameUid ? (_jsx("p", { className: "muted", children: "No IGN / UID yet" })) : null] }), _jsxs("section", { className: "panel", children: [_jsx("h2", { className: "profile-section-title", children: "Devices" }), devices.length === 0 ? (_jsx("p", { className: "muted", children: "No devices listed" })) : (devices.map((device) => (_jsx(CopyRow, { label: device.name, value: device.model }, device.id))))] }), _jsxs("section", { className: "panel", children: [_jsx("h2", { className: "profile-section-title", children: "Social" }), socials.length === 0 ? (_jsx("p", { className: "muted", children: "No social links yet" })) : (socials.map(({ key, label }) => {
                                const url = profile[key];
                                return (_jsxs("div", { className: "member-profile-row", children: [_jsxs("div", { children: [_jsx("span", { className: "muted", children: label }), _jsx("a", { href: url, target: "_blank", rel: "noreferrer", children: url })] }), _jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => copyText(url), children: "Copy" })] }, key));
                            }))] }), _jsxs("p", { className: "muted", children: ["Email stays private. Phone and social links follow each member's privacy settings.", ' ', _jsx(Link, { to: "/profile", children: "Edit your own profile" })] })] })] }));
}
