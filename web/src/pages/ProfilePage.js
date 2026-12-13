import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { roleLabel } from '../api/roles';
import * as orgApi from '../api/org';
import * as usersApi from '../api/users';
const WEB_GAME_OPTIONS = [
    { id: 'FREE_FIRE', label: 'Free Fire' },
    { id: 'BGMI', label: 'BGMI' },
    { id: 'MOBILE_LEGENDS', label: 'Mobile Legends' },
    { id: 'LOL', label: 'League of Legends' },
];
const WEB_GAME_ROLES = {
    FREE_FIRE: [
        'IGL',
        'PRIMARY_RUSHER',
        'SECONDARY_RUSHER',
        'GRENADIER_SUPPORT',
        'SNIPER',
    ],
    BGMI: ['IGL', 'ASSAULTER', 'SUPPORT', 'SNIPER', 'ENTRY'],
    MOBILE_LEGENDS: [
        'TANK',
        'FIGHTER',
        'ASSASSIN',
        'MAGE',
        'MARKSMAN',
        'SUPPORT',
    ],
    LOL: ['TOP', 'JUNGLE', 'MID', 'ADC', 'SUPPORT'],
};
function lockedPrimaryGame(profile) {
    const raw = profile.primaryGame;
    if (raw === 'FREE_FIRE' ||
        raw === 'BGMI' ||
        raw === 'MOBILE_LEGENDS' ||
        raw === 'LOL') {
        return raw;
    }
    return null;
}
import { useAuth } from '../auth/AuthContext';
import { postAuthPath } from '../auth/postAuthPath';
import { SOCIAL_PLACEHOLDERS, validateAllSocialUrls, } from '../lib/socialUrls';
import { BookStage, useBookTabs } from '../ui/BookTabs';
import { ListSkeleton } from '../ui/ListSkeleton';
import { SesLoader } from '../ui/SesLoader';
import { IconButton } from '../ui/IconButton';
import { CreatorBadge, ProBadge } from '../ui/GameBadge';
const TABS = [
    { id: 'user', label: 'User' },
    { id: 'game', label: 'Game' },
    { id: 'devices', label: 'Devices' },
    { id: 'social', label: 'Social' },
];
const TAB_IDS = TABS.map((t) => t.id);
const SOCIAL_FIELDS = [
    { key: 'whatsapp', label: 'WhatsApp', profileKey: 'whatsappUrl' },
    { key: 'instagram', label: 'Instagram', profileKey: 'instagramUrl' },
    { key: 'discord', label: 'Discord', profileKey: 'discordUrl' },
    { key: 'youtube', label: 'YouTube', profileKey: 'youtubeUrl' },
    { key: 'kick', label: 'Kick', profileKey: 'kickUrl' },
];
function SocialPlatformIcon({ name }) {
    switch (name) {
        case 'whatsapp':
            return (_jsx("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", children: _jsx("path", { fill: "currentColor", d: "M12 2a10 10 0 0 0-8.67 14.94L2 22l5.2-1.36A10 10 0 1 0 12 2zm0 1.8a8.2 8.2 0 0 1 6.9 12.64l.4.7-.72 2.17-2.25-.59-.67.39A8.2 8.2 0 1 1 12 3.8zm4.55 10.63c-.22-.11-1.3-.64-1.5-.71-.2-.08-.35-.11-.5.11-.14.22-.57.71-.7.86-.13.14-.26.16-.48.05-.22-.11-.93-.34-1.77-1.1-.65-.58-1.1-1.3-1.23-1.52-.13-.22-.01-.34.1-.45.1-.1.22-.26.33-.4.11-.13.15-.22.22-.37.08-.15.04-.28-.02-.39-.06-.11-.5-1.2-.68-1.65-.18-.43-.36-.37-.5-.38h-.42c-.15 0-.39.06-.59.28-.2.22-.78.76-.78 1.86s.8 2.16.91 2.31c.11.15 1.57 2.4 3.81 3.36.53.23.95.37 1.27.47.54.17 1.03.15 1.42.09.43-.06 1.3-.53 1.49-1.05.18-.51.18-.95.13-1.05-.05-.09-.2-.15-.42-.26z" }) }));
        case 'kick':
            return (_jsx("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", children: _jsx("path", { fill: "currentColor", d: "M2 2h6v6h2V6h2V2h6v6h-2v2h-2v4h2v2h2v6h-6v-4h-2v-2h-2v6H2z" }) }));
        case 'instagram':
            return (_jsx("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", children: _jsx("path", { fill: "currentColor", d: "M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zm5 5.5A4.5 4.5 0 1 0 16.5 12 4.5 4.5 0 0 0 12 7.5zm0 7.2A2.7 2.7 0 1 1 14.7 12 2.7 2.7 0 0 1 12 14.7zM17.8 6.9a1.1 1.1 0 1 0 1.1 1.1 1.1 1.1 0 0 0-1.1-1.1z" }) }));
        case 'discord':
            return (_jsx("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", children: _jsx("path", { fill: "currentColor", d: "M19.27 5.33A16.6 16.6 0 0 0 14.9 4.2l-.2.37a14.8 14.8 0 0 1 3.55 1.4 12.7 12.7 0 0 0-11.5 0 14.5 14.5 0 0 1 3.5-1.4l-.2-.37A16.5 16.5 0 0 0 5.7 5.33 17.7 17.7 0 0 0 2.5 16.6a16.3 16.3 0 0 0 5 2.5l.64-.99a10.7 10.7 0 0 1-1.6-.76l.4-.3a12.1 12.1 0 0 0 10.1 0l.4.3a10.7 10.7 0 0 1-1.6.76l.64.99a16.3 16.3 0 0 0 5-2.5 17.6 17.6 0 0 0-3.28-11.27zM9.3 14.3c-.9 0-1.64-.8-1.64-1.78S8.4 10.74 9.3 10.74s1.65.8 1.64 1.78-.74 1.78-1.64 1.78zm5.4 0c-.9 0-1.64-.8-1.64-1.78s.74-1.78 1.64-1.78 1.65.8 1.64 1.78-.74 1.78-1.64 1.78z" }) }));
        case 'youtube':
            return (_jsx("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", children: _jsx("path", { fill: "currentColor", d: "M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31.5 31.5 0 0 0 0 12a31.5 31.5 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1A31.5 31.5 0 0 0 24 12a31.5 31.5 0 0 0-.5-5.8zM9.8 15.5v-7L16 12z" }) }));
    }
}
function formatRoleBadge(role, isOwner) {
    if (!role)
        return isOwner ? 'Owner' : null;
    const label = role.charAt(0) + role.slice(1).toLowerCase();
    return `${label}${isOwner ? ' (Owner)' : ''}`;
}
function apiError(err) {
    const msg = err
        ?.response?.data?.message;
    if (Array.isArray(msg))
        return msg.join(', ');
    return msg?.toString() || 'Please try again.';
}
async function copyText(value) {
    if (!value)
        return;
    try {
        await navigator.clipboard.writeText(value);
    }
    catch {
        /* ignore */
    }
}
function CopyField({ label, value, icon, }) {
    const heading = (_jsxs("span", { className: "profile-field-label", children: [icon, label] }));
    if (!value) {
        return (_jsxs("div", { className: "profile-field", children: [heading, _jsx("span", { className: "muted", children: "\u2014" })] }));
    }
    return (_jsxs("div", { className: "profile-field", children: [heading, _jsxs("div", { className: "profile-field-row", children: [_jsx("span", { className: "profile-field-value", children: value }), _jsx(IconButton, { icon: "copy", label: "Copy", onClick: () => copyText(value) })] })] }));
}
function isRequiredProfileFilled(profile) {
    // Phone is optional — Telegram verify is temporarily disabled.
    return !!(profile.inGameName && profile.inGameUid);
}
function initialProfileTab(raw) {
    if (raw === 'user' || raw === 'game' || raw === 'devices' || raw === 'social') {
        return raw;
    }
    return 'user';
}
export function ProfilePage() {
    const { user, org, refreshUser, logout } = useAuth();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const startEditing = searchParams.get('edit') === '1';
    const [profile, setProfile] = useState(null);
    const { tab, openTab, turn } = useBookTabs(TAB_IDS, initialProfileTab(searchParams.get('tab')));
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(true);
    // Sticky for the whole User→Game→Devices→Social walk — stays true even
    // after required fields flip profileComplete, so optional tabs still get Continue.
    const [onboarding] = useState(() => !(user?.profileComplete ?? false));
    const load = useCallback(async () => {
        const data = await usersApi.getMyProfile();
        setProfile(data);
        setLoading(false);
    }, []);
    useEffect(() => {
        load().catch(() => {
            setError('Could not load profile');
            setLoading(false);
        });
    }, [load]);
    useEffect(() => {
        const next = initialProfileTab(searchParams.get('tab'));
        if (next !== tab)
            openTab(next);
        // Only react to the URL — openTab identity is stable enough for this sync.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [searchParams]);
    async function onProfileUpdated(updated) {
        setProfile(updated);
        await refreshUser();
    }
    if (loading) {
        return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: "Profile" }), _jsx("p", { children: user?.email })] }) }), _jsx("div", { className: "content", children: _jsx(ListSkeleton, { rows: 6 }) })] }));
    }
    if (!profile) {
        return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: "Profile" }), _jsx("p", { children: user?.email })] }) }), _jsx("div", { className: "content", children: error ? _jsx("p", { className: "error", children: error }) : null })] }));
    }
    const roleBadge = formatRoleBadge(profile.role, profile.isOwner);
    const current = profile;
    const userDone = !!current.name?.trim();
    const gameDone = !!(current.inGameName && current.inGameUid);
    function canOpenTab(next) {
        if (!onboarding)
            return true;
        if (next === 'user')
            return true;
        if (next === 'game')
            return userDone;
        // Devices / Social only after required User + Game are saved.
        return userDone && gameDone;
    }
    function tryOpenTab(next) {
        if (!canOpenTab(next)) {
            setError(!userDone
                ? 'Save your name first.'
                : 'Save your in-game name and UID first.');
            openTab(!userDone ? 'user' : 'game');
            return;
        }
        setError(null);
        openTab(next);
    }
    async function onRequiredSaved(updated, fromTab) {
        await onProfileUpdated(updated);
        if (!onboarding)
            return;
        if (fromTab === 'user') {
            openTab('game');
            return;
        }
        if (fromTab === 'game') {
            // Required fields done — walk optional Devices → Social before leaving.
            openTab('devices');
        }
    }
    async function finishProfileGate() {
        const me = await usersApi.getMyProfile();
        setProfile(me);
        await refreshUser();
        if (!isRequiredProfileFilled(me)) {
            setError('In-game name and UID are required before you continue.');
            openTab('game');
            return;
        }
        navigate(postAuthPath({ profileComplete: true }, org));
    }
    function renderTab(active) {
        if (active === 'user') {
            return (_jsx(UserSection, { profile: current, email: user?.email ?? '', mustComplete: onboarding, startEditing: startEditing, onUpdated: onboarding
                    ? (updated) => onRequiredSaved(updated, 'user')
                    : onProfileUpdated }));
        }
        if (active === 'game') {
            return (_jsx(GameSection, { profile: current, mustComplete: onboarding, startEditing: startEditing, onUpdated: onboarding
                    ? (updated) => onRequiredSaved(updated, 'game')
                    : onProfileUpdated }));
        }
        if (active === 'devices') {
            return (_jsx(DevicesSection, { profile: current, onDevicesChanged: load, mustComplete: onboarding, onContinue: () => openTab('social') }));
        }
        return (_jsx(SocialSection, { profile: current, onUpdated: onProfileUpdated, mustComplete: onboarding, startEditing: startEditing, onContinue: () => void finishProfileGate() }));
    }
    return (_jsxs(_Fragment, { children: [_jsxs("div", { className: "topbar", children: [_jsxs("div", { children: [_jsxs("h1", { className: "name-with-badge", children: [!onboarding && profile.isContentCreator ? _jsx(CreatorBadge, {}) : null, !onboarding && (profile.role || profile.isOwner) ? _jsx(ProBadge, {}) : null, _jsx("span", { children: onboarding ? 'Complete your profile' : profile.name })] }), _jsxs("p", { children: [onboarding
                                        ? 'In-game name and UID are required before you continue. Finish within 5 minutes, or this signup will be cleared.'
                                        : null, !onboarding && roleBadge ? `${roleBadge} · ` : null, user?.email] })] }), onboarding ? (_jsx("button", { type: "button", className: "btn", onClick: () => void logout(), children: "Log Out" })) : null] }), _jsxs("div", { className: "content profile-page", children: [onboarding ? (_jsx("p", { className: "muted", style: { marginTop: 0 }, children: "User and Game are required. Devices and Social are optional \u2014 use Continue to skip ahead. Not ready? Log out \u2014 unfinished signups are cleared after 5 minutes." })) : null, error ? _jsx("p", { className: "error", children: error }) : null, _jsx("nav", { className: "profile-tabs", "aria-label": "Profile sections", children: TABS.map((t) => (_jsx("button", { type: "button", className: `profile-tab${tab === t.id ? ' active' : ''}`, onClick: () => tryOpenTab(t.id), "aria-disabled": onboarding && !canOpenTab(t.id), children: t.label }, t.id))) }), _jsx(BookStage, { tab: tab, turn: turn, className: "panel profile-panel book-profile-panel", children: (active) => renderTab(active) })] })] }));
}
function UserSection({ profile, email, mustComplete = false, startEditing = false, onUpdated, }) {
    const [editing, setEditing] = useState(mustComplete || startEditing);
    useEffect(() => {
        if (startEditing)
            setEditing(true);
    }, [startEditing]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [name, setName] = useState(profile.name);
    const [phone, setPhone] = useState(profile.phone ?? '');
    const [rosterRole, setRosterRole] = useState(profile.role ?? '');
    useEffect(() => {
        setName(profile.name);
        setPhone(profile.phone ?? '');
        setRosterRole(profile.role ?? '');
    }, [profile]);
    async function onSave(e) {
        e.preventDefault();
        if (!name.trim()) {
            setError('Name is required.');
            return;
        }
        setBusy(true);
        setError(null);
        try {
            // Phone is never sent from here: it is set only through Telegram verification.
            const updated = await usersApi.updateMyProfile({
                name: name.trim(),
            });
            let role = updated.role;
            if (profile.isOwner) {
                const saved = await orgApi.setOwnRosterRole(rosterRole || null);
                role = saved.role;
            }
            await onUpdated({ ...updated, role });
            if (!mustComplete)
                setEditing(false);
        }
        catch (err) {
            setError(apiError(err));
        }
        finally {
            setBusy(false);
        }
    }
    if (!editing) {
        return (_jsxs("div", { children: [_jsxs("div", { className: "profile-fields-grid", children: [_jsx(CopyField, { label: "Name", value: profile.name }), _jsx(CopyField, { label: "Email", value: email }), _jsx(CopyField, { label: "Phone", value: profile.phone ?? '' })] }), _jsx("button", { type: "button", className: "btn profile-edit-btn", onClick: () => setEditing(true), children: "Edit" })] }));
    }
    return (_jsxs("form", { className: "profile-form-grid", onSubmit: onSave, children: [_jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "pf-name", children: "Name *" }), _jsx("input", { id: "pf-name", value: name, onChange: (e) => setName(e.target.value), required: true })] }), profile.phone ? (_jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "pf-phone", children: "Phone" }), _jsx("input", { id: "pf-phone", type: "tel", value: phone, disabled: true, readOnly: true }), _jsx("small", { children: profile.phoneVerifiedAt
                            ? 'Verified.'
                            : 'Saved on your account.' })] })) : null, _jsxs("div", { className: "field field-span", children: [_jsx("label", { htmlFor: "pf-email", children: "Email" }), _jsx("input", { id: "pf-email", type: "email", value: email || '', disabled: true, readOnly: true })] }), profile.isOwner ? (_jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "pf-roster-role", children: "Roster role" }), _jsxs("select", { id: "pf-roster-role", name: "rosterRole", className: "brand-select", value: rosterRole, onChange: (e) => setRosterRole(e.target.value), children: [_jsx("option", { value: "", children: "Owner" }), _jsx("option", { value: "PLAYER", children: "Player" }), _jsx("option", { value: "COACH", children: "Coach" }), _jsx("option", { value: "ANALYST", children: "Analyst" })] }), _jsx("p", { className: "muted", style: { margin: '6px 0 0' }, children: "Optional. You remain the owner if you leave this unset." })] })) : null, error ? _jsx("p", { className: "error", children: error }) : null, _jsxs("div", { className: "profile-actions", children: [_jsx("button", { className: "btn btn-primary", type: "submit", disabled: busy, children: mustComplete ? 'Continue' : 'Save' }), !mustComplete ? (_jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => {
                            setName(profile.name);
                            setPhone(profile.phone ?? '');
                            setRosterRole(profile.role ?? '');
                            setEditing(false);
                            setError(null);
                        }, children: "Cancel" })) : null] }), busy ? _jsx(SesLoader, { label: "Saving profile" }) : null] }));
}
function GameSection({ profile, mustComplete = false, startEditing = false, onUpdated, }) {
    const pinned = lockedPrimaryGame(profile);
    const gameLocked = !!pinned;
    const [editing, setEditing] = useState(mustComplete || startEditing);
    useEffect(() => {
        if (startEditing)
            setEditing(true);
    }, [startEditing]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [game, setGame] = useState(pinned ?? 'FREE_FIRE');
    const [role, setRole] = useState(() => profile.roles[0] ?? null);
    const [ign, setIgn] = useState(profile.inGameName ?? '');
    const [uid, setUid] = useState(profile.inGameUid ?? '');
    useEffect(() => {
        const next = lockedPrimaryGame(profile) ?? 'FREE_FIRE';
        setGame(next);
        setRole(profile.roles[0] ?? null);
        setIgn(profile.inGameName ?? '');
        setUid(profile.inGameUid ?? '');
    }, [profile]);
    const roleOptions = WEB_GAME_ROLES[game];
    async function onSave(e) {
        e.preventDefault();
        if (!ign.trim() || !uid.trim()) {
            setError('In-game name and UID are required.');
            return;
        }
        setBusy(true);
        setError(null);
        try {
            const updated = await usersApi.upsertGameProfile({
                game,
                inGameName: ign.trim(),
                inGameUid: uid.trim(),
                role,
            });
            await onUpdated(updated);
            if (!mustComplete)
                setEditing(false);
        }
        catch (err) {
            setError(apiError(err));
        }
        finally {
            setBusy(false);
        }
    }
    if (!editing) {
        const gameLabel = WEB_GAME_OPTIONS.find((o) => o.id === (pinned ?? 'FREE_FIRE'))?.label ??
            'Game';
        return (_jsxs("div", { children: [_jsxs("div", { className: "profile-fields-grid", children: [_jsxs("div", { className: "profile-field profile-field-span", children: [_jsx("span", { className: "profile-field-label", children: "Game" }), _jsx("p", { style: { margin: '8px 0 0' }, children: gameLabel }), gameLocked ? (_jsx("p", { className: "muted", style: { margin: '6px 0 0' }, children: "Locked. Ask your team owner to change it from Members." })) : null] }), _jsxs("div", { className: "profile-field profile-field-span", children: [_jsx("span", { className: "profile-field-label", children: "Role" }), profile.roles[0] ? (_jsx("p", { style: { margin: '8px 0 0' }, children: roleLabel(profile.roles[0]) })) : (_jsx("p", { className: "muted", style: { margin: '8px 0 0' }, children: "No role set yet" }))] }), _jsx(CopyField, { label: "In-Game Name (IGN)", value: profile.inGameName ?? '' }), _jsx(CopyField, { label: "UID", value: profile.inGameUid ?? '' })] }), _jsx("button", { type: "button", className: "btn profile-edit-btn", onClick: () => setEditing(true), children: "Edit" })] }));
    }
    return (_jsxs("form", { className: "profile-form-grid", onSubmit: onSave, children: [_jsxs("div", { className: "field field-span", children: [_jsx("label", { children: "Game" }), _jsx("div", { className: "role-chips", style: { marginTop: 8 }, children: WEB_GAME_OPTIONS.map((opt) => {
                            const active = game === opt.id;
                            const disabled = gameLocked && opt.id !== game;
                            return (_jsx("button", { type: "button", className: `role-chip${active ? ' active' : ''}`, disabled: disabled, onClick: () => {
                                    if (disabled)
                                        return;
                                    setGame(opt.id);
                                    setRole(null);
                                }, children: opt.label }, opt.id));
                        }) }), _jsx("small", { children: gameLocked
                            ? 'Locked after signup. Ask your team owner to change it from Members.'
                            : 'Pick your game once — you cannot change it later without the owner.' })] }), _jsxs("div", { className: "field field-span", children: [_jsx("label", { children: "Role" }), _jsx("div", { className: "role-chips", style: { marginTop: 8 }, children: roleOptions.map((opt) => {
                            const active = role === opt;
                            return (_jsx("button", { type: "button", className: `role-chip${active ? ' active' : ''}`, onClick: () => setRole(active ? null : opt), children: roleLabel(opt) }, opt));
                        }) })] }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "pf-ign", children: "In-Game Name (IGN) *" }), _jsx("input", { id: "pf-ign", value: ign, onChange: (e) => setIgn(e.target.value), placeholder: "Your in-game name", required: true })] }), _jsxs("div", { className: "field", children: [_jsxs("label", { htmlFor: "pf-uid", children: [game === 'LOL' ? 'Riot ID / UID' : 'UID', " *"] }), _jsx("input", { id: "pf-uid", value: uid, onChange: (e) => setUid(game === 'LOL'
                            ? e.target.value.slice(0, 50)
                            : e.target.value.replace(/\D/g, '').slice(0, 50)), placeholder: game === 'LOL' ? 'Name#TAG or account id' : 'Your in-game UID', inputMode: game === 'LOL' ? 'text' : 'numeric', autoComplete: "off", required: true })] }), error ? _jsx("p", { className: "error", children: error }) : null, _jsxs("div", { className: "profile-actions", children: [_jsx("button", { className: "btn btn-primary", type: "submit", disabled: busy, children: mustComplete ? 'Continue' : 'Save' }), !mustComplete ? (_jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => {
                            setGame(pinned ?? 'FREE_FIRE');
                            setRole(profile.roles[0] ?? null);
                            setIgn(profile.inGameName ?? '');
                            setUid(profile.inGameUid ?? '');
                            setEditing(false);
                            setError(null);
                        }, children: "Cancel" })) : null] }), busy ? _jsx(SesLoader, { label: "Saving game profile" }) : null] }));
}
function DevicesSection({ profile, onDevicesChanged, mustComplete = false, onContinue, }) {
    const devices = profile.devices ?? [];
    const empty = devices.length === 0;
    // Empty list / first-time gate opens the add form so Name/Model are visible.
    const [editing, setEditing] = useState(empty || mustComplete);
    const [deviceName, setDeviceName] = useState('');
    const [deviceModel, setDeviceModel] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    useEffect(() => {
        if (empty || mustComplete)
            setEditing(true);
    }, [empty, mustComplete]);
    async function onAdd(e) {
        e.preventDefault();
        if (!deviceName.trim() || !deviceModel.trim())
            return;
        setBusy(true);
        setError(null);
        try {
            await usersApi.addDevice(deviceName.trim(), deviceModel.trim());
            setDeviceName('');
            setDeviceModel('');
            await onDevicesChanged();
        }
        catch (err) {
            setError(apiError(err));
        }
        finally {
            setBusy(false);
        }
    }
    async function onRemove(id) {
        setBusy(true);
        setError(null);
        try {
            await usersApi.removeDevice(id);
            await onDevicesChanged();
        }
        catch (err) {
            setError(apiError(err));
        }
        finally {
            setBusy(false);
        }
    }
    return (_jsxs("div", { children: [_jsx("h3", { className: "profile-section-title", children: "My Devices" }), empty ? (_jsx("p", { className: "muted", children: "No devices yet \u2014 add your first below." })) : (_jsx("ul", { className: "profile-device-list", children: devices.map((device) => (_jsxs("li", { className: "profile-device-row", children: [_jsxs("span", { children: [device.name, " \u2014 ", device.model] }), _jsxs("div", { className: "profile-device-actions", children: [_jsx(IconButton, { icon: "copy", label: "Copy", onClick: () => copyText(`${device.name} — ${device.model}`) }), editing ? (_jsx(IconButton, { icon: "trash", label: "Remove", danger: true, disabled: busy, onClick: () => onRemove(device.id) })) : null] })] }, device.id))) })), editing ? (_jsxs("form", { className: "profile-form-grid", onSubmit: onAdd, style: { marginTop: 16 }, children: [_jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "pf-dev-name", children: "Device name" }), _jsx("input", { id: "pf-dev-name", value: deviceName, onChange: (e) => setDeviceName(e.target.value), placeholder: "Main rig", required: true })] }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "pf-dev-model", children: "Device model" }), _jsx("input", { id: "pf-dev-model", value: deviceModel, onChange: (e) => setDeviceModel(e.target.value), placeholder: "ROG Phone 8", required: true })] }), error ? _jsx("p", { className: "error", children: error }) : null, _jsxs("div", { className: "profile-actions", children: [mustComplete ? (_jsx("button", { type: "button", className: "btn btn-primary", onClick: () => onContinue?.(), children: "Continue" })) : null, _jsx("button", { className: mustComplete ? 'btn btn-ghost' : 'btn btn-primary', type: "submit", disabled: busy || !deviceName.trim() || !deviceModel.trim(), children: "Add Device" }), !empty && !mustComplete ? (_jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => {
                                    setDeviceName('');
                                    setDeviceModel('');
                                    setEditing(false);
                                    setError(null);
                                }, children: "Done" })) : null] })] })) : (_jsx("button", { type: "button", className: "btn profile-edit-btn", onClick: () => setEditing(true), children: "Edit" })), busy ? _jsx(SesLoader, { label: "Adding device" }) : null] }));
}
function SocialSection({ profile, onUpdated, mustComplete = false, startEditing = false, onContinue, }) {
    const [editing, setEditing] = useState(mustComplete || startEditing);
    useEffect(() => {
        if (startEditing)
            setEditing(true);
    }, [startEditing]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [whatsappUrl, setWhatsappUrl] = useState(profile.whatsappUrl ?? '');
    const [instagramUrl, setInstagramUrl] = useState(profile.instagramUrl ?? '');
    const [discordUrl, setDiscordUrl] = useState(profile.discordUrl ?? '');
    const [youtubeUrl, setYoutubeUrl] = useState(profile.youtubeUrl ?? '');
    const [kickUrl, setKickUrl] = useState(profile.kickUrl ?? '');
    useEffect(() => {
        setWhatsappUrl(profile.whatsappUrl ?? '');
        setInstagramUrl(profile.instagramUrl ?? '');
        setDiscordUrl(profile.discordUrl ?? '');
        setYoutubeUrl(profile.youtubeUrl ?? '');
        setKickUrl(profile.kickUrl ?? '');
    }, [profile]);
    function socialDraft() {
        return {
            whatsapp: whatsappUrl,
            instagram: instagramUrl,
            discord: discordUrl,
            youtube: youtubeUrl,
            kick: kickUrl,
        };
    }
    async function persistSocial() {
        const updated = await usersApi.updateMyProfile({
            whatsappUrl: whatsappUrl.trim() || undefined,
            instagramUrl: instagramUrl.trim() || undefined,
            discordUrl: discordUrl.trim() || undefined,
            youtubeUrl: youtubeUrl.trim() || undefined,
            kickUrl: kickUrl.trim() || undefined,
        });
        await onUpdated(updated);
        return updated;
    }
    async function onSave(e) {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
            const invalid = validateAllSocialUrls(socialDraft());
            if (invalid) {
                setError(invalid);
                return;
            }
            await persistSocial();
            if (!mustComplete)
                setEditing(false);
        }
        catch (err) {
            setError(apiError(err));
        }
        finally {
            setBusy(false);
        }
    }
    async function onContinueClick() {
        setBusy(true);
        setError(null);
        try {
            const invalid = validateAllSocialUrls(socialDraft());
            if (invalid) {
                setError(invalid);
                return;
            }
            // Save whatever they typed (all optional), then leave the gate.
            const hasAny = whatsappUrl.trim() ||
                instagramUrl.trim() ||
                discordUrl.trim() ||
                youtubeUrl.trim() ||
                kickUrl.trim();
            if (hasAny)
                await persistSocial();
            onContinue?.();
        }
        catch (err) {
            setError(apiError(err));
        }
        finally {
            setBusy(false);
        }
    }
    const draftByKey = {
        whatsapp: whatsappUrl,
        instagram: instagramUrl,
        discord: discordUrl,
        youtube: youtubeUrl,
        kick: kickUrl,
    };
    const setDraftByKey = {
        whatsapp: setWhatsappUrl,
        instagram: setInstagramUrl,
        discord: setDiscordUrl,
        youtube: setYoutubeUrl,
        kick: setKickUrl,
    };
    if (!editing) {
        return (_jsxs("div", { children: [_jsx("div", { className: "profile-fields-grid", children: SOCIAL_FIELDS.map((field) => (_jsx(CopyField, { label: field.label, value: profile[field.profileKey] ?? '', icon: _jsx("span", { className: `profile-social-icon platform-${field.key}`, "aria-hidden": "true", children: _jsx(SocialPlatformIcon, { name: field.key }) }) }, field.key))) }), _jsx("button", { type: "button", className: "btn profile-edit-btn", onClick: () => setEditing(true), children: "Edit" })] }));
    }
    return (_jsxs("form", { className: "profile-form-grid", onSubmit: onSave, children: [SOCIAL_FIELDS.map((field) => (_jsxs("div", { className: "field", children: [_jsxs("label", { htmlFor: `pf-${field.key}`, className: "profile-social-label", children: [_jsx("span", { className: `profile-social-icon platform-${field.key}`, "aria-hidden": "true", children: _jsx(SocialPlatformIcon, { name: field.key }) }), field.label] }), _jsx("input", { id: `pf-${field.key}`, value: draftByKey[field.key], onChange: (e) => setDraftByKey[field.key](e.target.value), placeholder: SOCIAL_PLACEHOLDERS[field.key], inputMode: "url", autoCapitalize: "off", autoCorrect: "off", spellCheck: false })] }, field.key))), error ? _jsx("p", { className: "error", children: error }) : null, _jsxs("div", { className: "profile-actions", children: [mustComplete ? (_jsx("button", { type: "button", className: "btn btn-primary", disabled: busy, onClick: () => void onContinueClick(), children: "Continue" })) : (_jsx("button", { className: "btn btn-primary", type: "submit", disabled: busy, children: "Save" })), !mustComplete ? (_jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => {
                            setWhatsappUrl(profile.whatsappUrl ?? '');
                            setInstagramUrl(profile.instagramUrl ?? '');
                            setDiscordUrl(profile.discordUrl ?? '');
                            setYoutubeUrl(profile.youtubeUrl ?? '');
                            setKickUrl(profile.kickUrl ?? '');
                            setEditing(false);
                            setError(null);
                        }, children: "Cancel" })) : null] }), busy ? _jsx(SesLoader, { label: "Saving social links" }) : null] }));
}
