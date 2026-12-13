import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import * as orgApi from '../../api/org';
import { useAuth } from '../../auth/AuthContext';
import { copyText } from '../../lib/copyText';
import { BookStage, useBookTabs } from '../../ui/BookTabs';
import { InviteSharePanel } from '../../ui/InviteSharePanel';
import { SesLoader } from '../../ui/SesLoader';
import { IconButton } from '../../ui/IconButton';
const PAGE_SIZE = 10;
const GUILD_TABS = [
    { id: 'members', label: 'Members' },
    { id: 'roster', label: 'Roster' },
];
const GUILD_TAB_IDS = GUILD_TABS.map((t) => t.id);
function paginate(items, page, pageSize) {
    const totalPages = Math.max(1, Math.ceil(items.length / pageSize) || 1);
    const safePage = Math.min(Math.max(1, page), totalPages);
    const start = (safePage - 1) * pageSize;
    return {
        slice: items.slice(start, start + pageSize),
        safePage,
        totalPages,
        total: items.length,
        from: items.length === 0 ? 0 : start + 1,
        to: Math.min(start + pageSize, items.length),
    };
}
const GUILD_ROLE_LABEL = {
    MEMBER: 'Member',
    ELDER: 'Elder',
    ACTIVE_LEADER: 'Active Leader',
    LEADER: 'Leader',
};
const ROSTER_ROLE_LABEL = {
    PLAYER: 'Player',
    COACH: 'Coach',
    ANALYST: 'Analyst',
};
function errorMessage(err, fallback) {
    const msg = err
        ?.response?.data?.message;
    return Array.isArray(msg) ? msg.join(', ') : msg?.toString() || fallback;
}
function personLabel(name, inGameName) {
    return inGameName ? `${inGameName} · ${name}` : name;
}
export function GuildSpacePage() {
    const { user, org, guild, setOrg, setGuild, pendingOrgCreation, setPendingOrgCreation, refreshUser, } = useAuth();
    if (!user)
        return null;
    if (org && !org.isOwner)
        return _jsx(Navigate, { to: "/app", replace: true });
    if (!guild && !org) {
        return (_jsx(GuildSetup, { setOrg: setOrg, setGuild: setGuild, pendingOrgCreation: pendingOrgCreation, setPendingOrgCreation: setPendingOrgCreation, refreshUser: refreshUser }));
    }
    return _jsx(GuildHome, {});
}
function GuildSetup({ setOrg, setGuild, pendingOrgCreation, setPendingOrgCreation, refreshUser, }) {
    const [mode, setMode] = useState(pendingOrgCreation ? 'create' : 'choice');
    const [name, setName] = useState('');
    const [freeFireGuildId, setFreeFireGuildId] = useState('');
    const [orgCode, setOrgCode] = useState('');
    const [requestedOrgName, setRequestedOrgName] = useState('');
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    async function onCreate(e) {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
            const created = await orgApi.createOrg(name.trim(), {
                freeFireGuildId: freeFireGuildId.trim() || undefined,
            });
            if (orgApi.isOrgCreationPending(created)) {
                setPendingOrgCreation({
                    id: created.id,
                    name: created.name,
                    game: created.game,
                    freeFireGuildId: created.freeFireGuildId,
                    status: created.status,
                    createdAt: created.createdAt,
                });
                return;
            }
            setOrg({
                id: created.id,
                name: created.name,
                role: created.myRole,
                isOwner: created.isOwner,
            });
            setGuild({ id: created.id, name: created.name, role: 'LEADER' });
        }
        catch (err) {
            setError(errorMessage(err, 'Could not create the org'));
        }
        finally {
            setBusy(false);
        }
    }
    async function onJoin(e) {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
            const joined = await orgApi.joinGuild({ orgCode: orgCode.trim() });
            if (joined.status === 'ALREADY_MEMBER') {
                setGuild({ id: joined.id, name: joined.name, role: joined.role });
            }
            else {
                setRequestedOrgName(joined.name);
                setMode('requested');
            }
        }
        catch (err) {
            setError(errorMessage(err, 'Could not join that guild'));
        }
        finally {
            setBusy(false);
        }
    }
    return (_jsxs("div", { className: "auth-shell", children: [_jsxs("div", { className: "auth-card", children: [mode === 'choice' ? (_jsxs(_Fragment, { children: [_jsx("h1", { className: "brand", children: "Join a Guild" }), _jsx("p", { className: "auth-sub", children: "Enter your org code to join the guild, or create a new org. Guild join does not put you on the esports roster." }), _jsx("button", { className: "btn btn-primary", type: "button", onClick: () => setMode('join'), children: "Join with org code" }), _jsx("button", { className: "btn btn-ghost", type: "button", onClick: () => setMode('create'), children: "Create a new org" })] })) : null, mode === 'join' ? (_jsxs("form", { onSubmit: onJoin, children: [_jsx("h1", { className: "brand", children: "Join Guild" }), _jsx("p", { className: "auth-sub", children: "You can see the roster and use guild chat. The owner adds you to the roster separately." }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "guild-org-code", children: "Org code" }), _jsx("input", { id: "guild-org-code", value: orgCode, onChange: (e) => setOrgCode(e.target.value), autoCapitalize: "characters", required: true })] }), error ? _jsx("p", { className: "error", children: error }) : null, _jsx("button", { className: "btn btn-primary", type: "submit", disabled: busy, children: "Join guild" }), _jsx("p", { className: "auth-footer", children: _jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => setMode('choice'), children: "Back" }) })] })) : null, mode === 'requested' ? (_jsxs(_Fragment, { children: [_jsx("h1", { className: "brand", children: "Request sent" }), _jsxs("p", { className: "auth-sub", children: ["Your request to join \u201C", requestedOrgName, "\u201D is waiting on the owner to accept it. You'll be let in as soon as they do."] }), _jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => setMode('choice'), children: "Back" })] })) : null, mode === 'create' && pendingOrgCreation ? (_jsxs(_Fragment, { children: [_jsx("h1", { className: "brand", children: "Request pending" }), _jsxs("p", { className: "auth-sub", children: ["\u201C", pendingOrgCreation.name, "\u201D was sent to a platform admin. If they approve, your org goes live. If they reject, this account will be banned."] }), _jsx("button", { type: "button", className: "btn btn-primary", disabled: busy, onClick: () => {
                                    setBusy(true);
                                    void refreshUser().finally(() => setBusy(false));
                                }, children: busy ? 'Checking…' : 'Check status' })] })) : null, mode === 'create' && !pendingOrgCreation ? (_jsxs("form", { onSubmit: onCreate, children: [_jsx("h1", { className: "brand", children: "Create Org" }), _jsx("p", { className: "auth-sub", children: "Submit for admin approval. After approval you become the owner." }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "new-org-name", children: "Org name" }), _jsx("input", { id: "new-org-name", value: name, onChange: (e) => setName(e.target.value), required: true })] }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "new-ff-guild", children: "Free Fire guild ID (optional)" }), _jsx("input", { id: "new-ff-guild", inputMode: "numeric", pattern: "[0-9]*", value: freeFireGuildId, onChange: (e) => setFreeFireGuildId(e.target.value.replace(/\D/g, '')), placeholder: "e.g. 3015174327" })] }), error ? _jsx("p", { className: "error", children: error }) : null, _jsx("button", { className: "btn btn-primary", type: "submit", disabled: busy, children: "Request org" }), _jsx("p", { className: "auth-footer", children: _jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => setMode('choice'), children: "Back" }) })] })) : null] }), busy ? (_jsx(SesLoader, { label: mode === 'join'
                    ? 'Joining guild'
                    : pendingOrgCreation
                        ? 'Checking'
                        : 'Submitting request' })) : null] }));
}
function ListPagination({ total, from, to, page, totalPages, onPage, }) {
    if (total <= PAGE_SIZE)
        return null;
    return (_jsxs("div", { className: "records-pagination", children: [_jsxs("span", { className: "muted", children: [from, "\u2013", to, " of ", total] }), _jsxs("div", { className: "records-pagination-actions", children: [_jsx("button", { type: "button", className: "btn btn-ghost", disabled: page <= 1, onClick: () => onPage(page - 1), children: "Previous" }), _jsxs("span", { className: "records-page-label", children: [page, " / ", totalPages] }), _jsx("button", { type: "button", className: "btn btn-ghost", disabled: page >= totalPages, onClick: () => onPage(page + 1), children: "Next" })] })] }));
}
function GuildHome() {
    const { user, refreshUser } = useAuth();
    const [detail, setDetail] = useState(null);
    const [error, setError] = useState(null);
    const [busyId, setBusyId] = useState(null);
    const [copied, setCopied] = useState(false);
    const [ffCopied, setFfCopied] = useState(false);
    const [membersPage, setMembersPage] = useState(1);
    const [rosterPage, setRosterPage] = useState(1);
    const { tab, openTab, turn } = useBookTabs(GUILD_TAB_IDS, 'members');
    async function onCopyOrgCode() {
        if (!detail?.orgCode)
            return;
        const ok = await copyText(detail.orgCode);
        if (ok) {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
        }
    }
    async function onCopyFfId() {
        if (!detail?.freeFireGuildId)
            return;
        const ok = await copyText(detail.freeFireGuildId);
        if (ok) {
            setFfCopied(true);
            window.setTimeout(() => setFfCopied(false), 1600);
        }
    }
    async function load() {
        const next = await orgApi.getMyGuild();
        setDetail(next);
        await refreshUser();
    }
    useEffect(() => {
        load().catch(() => setError('Could not load the guild'));
        // Initial load only.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    function switchTab(next) {
        openTab(next);
        if (next === 'members')
            setMembersPage(1);
        else if (next === 'roster')
            setRosterPage(1);
    }
    async function onAdd(userId, role) {
        setBusyId(userId);
        setError(null);
        try {
            await orgApi.addGuildMemberToRoster(userId, role);
            await load();
        }
        catch (err) {
            setError(errorMessage(err, 'Could not add them to the roster'));
        }
        finally {
            setBusyId(null);
        }
    }
    async function onRemove(userId) {
        setBusyId(userId);
        setError(null);
        try {
            await orgApi.removeFromRoster(userId);
            await load();
        }
        catch (err) {
            setError(errorMessage(err, 'Could not remove them from the roster'));
        }
        finally {
            setBusyId(null);
        }
    }
    const guildMembers = detail?.members ?? [];
    const roster = detail?.roster ?? [];
    const waitingCount = guildMembers.filter((m) => !m.onRoster).length;
    const membersPaging = paginate(guildMembers, membersPage, PAGE_SIZE);
    const rosterPaging = paginate(roster, rosterPage, PAGE_SIZE);
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: detail?.name ?? 'Guild' }), _jsxs("p", { children: [detail?.orgCode ? (_jsxs(_Fragment, { children: [_jsxs("button", { type: "button", className: "copyable-code", onClick: onCopyOrgCode, "aria-label": "Copy guild code", children: ["Guild code ", detail.orgCode] }), copied ? ' · Copied' : ''] })) : ('Roster is view only'), detail?.freeFireGuildId ? (_jsxs(_Fragment, { children: [' · ', _jsxs("button", { type: "button", className: "copyable-code", onClick: () => void onCopyFfId(), "aria-label": "Copy Free Fire guild ID", children: ["FF guild ", detail.freeFireGuildId] }), ffCopied ? ' · Copied' : ''] })) : null, detail ? ` · ${GUILD_ROLE_LABEL[detail.myGuildRole]}` : '', detail
                                    ? ` · ${guildMembers.length} member(s) · ${roster.length} on roster`
                                    : ''] })] }) }), _jsxs("div", { className: "content", children: [error ? _jsx("p", { className: "error", children: error }) : null, detail?.referralLink ? (_jsx(InviteSharePanel, { referralLink: detail.referralLink, orgCode: detail.orgCode, title: "Guild invite", inviteCount: detail.myInviteCount })) : null, _jsx("nav", { className: "pill-switch", "aria-label": "Guild lists", role: "tablist", children: GUILD_TABS.map((t) => (_jsx("button", { type: "button", role: "tab", "aria-selected": tab === t.id, className: `pill-switch-btn${tab === t.id ? ' active' : ''}`, onClick: () => switchTab(t.id), children: t.label }, t.id))) }), _jsx(BookStage, { tab: tab, turn: turn, className: "guild-list-stage", children: (active) => active === 'members' ? (_jsx(MembersTab, { members: membersPaging.slice, canManage: !!detail?.canManageRoster, busyId: busyId, waitingCount: waitingCount, total: membersPaging.total, onAdd: onAdd, paging: membersPaging, onPage: setMembersPage })) : (_jsx(RosterTab, { roster: rosterPaging.slice, canManage: !!detail?.canManageRoster, selfId: user?.id, busyId: busyId, onRemove: onRemove, paging: rosterPaging, onPage: setRosterPage })) })] }), busyId ? _jsx(SesLoader, { label: "Updating roster" }) : null] }));
}
function MembersTab({ members, canManage, busyId, waitingCount, total, onAdd, paging, onPage, }) {
    return (_jsxs(_Fragment, { children: [_jsx("p", { className: "muted", style: { marginTop: 0 }, children: "Everyone who joined the guild. Tap a name to open their game profile (devices + social \u2014 phone and email stay private)." }), _jsxs("div", { className: "list", children: [members.map((member) => (_jsxs("div", { className: "list-row guild-add-row", style: { cursor: 'default' }, children: [_jsxs("div", { children: [_jsx(Link, { className: "member-name-link", to: `/members/${member.userId}`, children: _jsxs("strong", { children: [personLabel(member.name, member.inGameName), member.isOwner ? ' · Owner' : ''] }) }), _jsxs("span", { children: [GUILD_ROLE_LABEL[member.guildRole], member.onRoster
                                                ? member.rosterRole
                                                    ? ` · Roster ${ROSTER_ROLE_LABEL[member.rosterRole]}`
                                                    : ' · On roster'
                                                : ' · Not on roster'] })] }), canManage && !member.onRoster ? (_jsx(AddActions, { label: personLabel(member.name, member.inGameName), busy: busyId === member.userId, onAdd: (role) => onAdd(member.userId, role) })) : null] }, member.userId))), total === 0 ? _jsx("p", { className: "muted", children: "No guild members yet." }) : null] }), canManage && waitingCount === 0 && total > 0 ? (_jsx("p", { className: "muted", style: { marginTop: 12 }, children: "Everyone in the guild is already on the roster." })) : null, _jsx(ListPagination, { total: paging.total, from: paging.from, to: paging.to, page: paging.safePage, totalPages: paging.totalPages, onPage: onPage })] }));
}
function RosterTab({ roster, canManage, selfId, busyId, onRemove, paging, onPage, }) {
    return (_jsxs(_Fragment, { children: [_jsx("p", { className: "muted", style: { marginTop: 0 }, children: "Esports roster seats. Tap a name for their game profile." }), _jsxs("div", { className: "list", children: [roster.map((member) => (_jsxs("div", { className: "list-row", style: { cursor: 'default' }, children: [_jsxs("div", { children: [_jsx(Link, { className: "member-name-link", to: `/members/${member.userId}`, children: _jsxs("strong", { children: [personLabel(member.name, member.inGameName), member.isOwner ? ' · Owner' : ''] }) }), _jsx("span", { children: member.role ? ROSTER_ROLE_LABEL[member.role] : 'Owner' })] }), canManage && !member.isOwner && member.userId !== selfId ? (_jsx(IconButton, { icon: "person-remove", label: "Remove", danger: true, disabled: busyId === member.userId, onClick: () => onRemove(member.userId) })) : null] }, member.userId))), paging.total === 0 ? (_jsx("p", { className: "muted", children: "No one is on the roster yet." })) : null] }), _jsx(ListPagination, { total: paging.total, from: paging.from, to: paging.to, page: paging.safePage, totalPages: paging.totalPages, onPage: onPage })] }));
}
function AddActions({ label, busy, onAdd, }) {
    const [role, setRole] = useState('PLAYER');
    return (_jsxs("div", { className: "guild-add-actions", children: [_jsxs("select", { "aria-label": `Roster role for ${label}`, name: "role", className: "brand-select", value: role, onChange: (e) => setRole(e.target.value), children: [_jsx("option", { value: "PLAYER", children: "Player" }), _jsx("option", { value: "COACH", children: "Coach" }), _jsx("option", { value: "ANALYST", children: "Analyst" })] }), _jsx("button", { type: "button", className: "btn btn-primary topbar-add-btn", disabled: busy, onClick: () => onAdd(role), children: "Add" })] }));
}
