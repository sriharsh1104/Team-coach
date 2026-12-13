import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useState } from 'react';
import * as adminApi from '../../api/admin';
import { ListSkeleton } from '../../ui/ListSkeleton';
const PAGE_SIZE = 25;
/** Health is the one panel worth re-reading on its own; the rest is manual. */
const HEALTH_REFRESH_MS = 30_000;
const TABS = [
    { id: 'overview', label: 'Overview' },
    { id: 'creates', label: 'Org requests' },
    { id: 'guilds', label: 'Guilds' },
    { id: 'voice', label: 'Voice access' },
    { id: 'health', label: 'Health' },
];
export function AdminPage() {
    const [tab, setTab] = useState('overview');
    const [overview, setOverview] = useState(null);
    const [health, setHealth] = useState(null);
    const [list, setList] = useState(null);
    const [search, setSearch] = useState('');
    const [skip, setSkip] = useState(0);
    const [selected, setSelected] = useState(null);
    const [selectedId, setSelectedId] = useState(null);
    const [memberTab, setMemberTab] = useState('members');
    const [voiceUsers, setVoiceUsers] = useState(null);
    /** The user id a grant/revoke is in flight for — stops a double-click. */
    const [voiceBusyId, setVoiceBusyId] = useState(null);
    const [orgCreates, setOrgCreates] = useState(null);
    const [createBusyId, setCreateBusyId] = useState(null);
    const [error, setError] = useState(null);
    const [notice, setNotice] = useState(null);
    const loadOverview = useCallback(() => adminApi
        .getOverview()
        .then(setOverview)
        .catch(() => setError('Could not load platform stats')), []);
    const loadHealth = useCallback(() => adminApi
        .getHealth()
        .then(setHealth)
        .catch(() => setError('Could not reach the backend health endpoint')), []);
    const loadVoiceUsers = useCallback(() => adminApi
        .listDirectVoiceUsers()
        .then(setVoiceUsers)
        .catch(() => setError('Could not load who has 1-on-1 voice')), []);
    const loadOrgCreates = useCallback(() => adminApi
        .listOrgCreationRequests({ status: 'PENDING', take: PAGE_SIZE })
        .then((res) => setOrgCreates(res.requests))
        .catch(() => setError('Could not load org creation requests')), []);
    // Everything the dashboard shows is fetched once up front, in parallel, so
    // switching tabs is instant instead of a spinner per tab.
    useEffect(() => {
        void loadOverview();
        void loadHealth();
        void loadVoiceUsers();
        void loadOrgCreates();
    }, [loadOverview, loadHealth, loadVoiceUsers, loadOrgCreates]);
    // Only poll while the health tab is actually on screen — a dashboard left
    // open on another tab has no business hitting the database every 30s.
    useEffect(() => {
        if (tab !== 'health')
            return;
        const timer = setInterval(() => void loadHealth(), HEALTH_REFRESH_MS);
        return () => clearInterval(timer);
    }, [tab, loadHealth]);
    const loadOrgs = useCallback(() => {
        adminApi
            .listOrgs({ search: search.trim() || undefined, skip, take: PAGE_SIZE })
            .then(setList)
            .catch(() => setError('Could not load guilds'));
    }, [search, skip]);
    // Debounced so typing in the search box isn't one request per keystroke.
    useEffect(() => {
        const timer = setTimeout(loadOrgs, 250);
        return () => clearTimeout(timer);
    }, [loadOrgs]);
    const openOrg = (id) => {
        setSelectedId(id);
        setMemberTab('members');
        adminApi
            .getOrg(id)
            .then((detail) => {
            // A slower earlier request must not overwrite a newer selection.
            setSelected((prev) => (detail.id === id ? detail : prev));
        })
            .catch(() => setError('Could not load that guild'));
    };
    const refreshAll = () => {
        setError(null);
        setNotice(null);
        void loadOverview();
        void loadHealth();
        void loadVoiceUsers();
        loadOrgs();
        if (selectedId)
            openOrg(selectedId);
    };
    /**
     * Grant or revoke 1-on-1 voice. `who` carries an id when the admin clicked
     * a member row and an email when they typed one into the grant box.
     *
     * On success both the holders list and the open guild are re-read rather
     * than patched locally — the server is the only thing that actually knows
     * whether the write landed, and a stale toggle here would be a lie about a
     * permission.
     */
    const toggleDirectVoice = async (who, enabled) => {
        setError(null);
        setNotice(null);
        setVoiceBusyId(who.userId ?? who.email ?? 'pending');
        try {
            const result = await adminApi.setDirectVoice({ ...who, enabled });
            setNotice(`1-on-1 voice ${result.canDirectVoice ? 'granted to' : 'revoked from'} ${result.email ?? result.name ?? 'that account'}.`);
            await loadVoiceUsers();
            if (selectedId)
                openOrg(selectedId);
        }
        catch (err) {
            setError(err?.response?.data?.message ??
                'Could not change that permission. Check the email and try again.');
        }
        finally {
            setVoiceBusyId(null);
        }
    };
    /**
     * Delete a guild. The typed name is passed straight through to the server,
     * which checks it again — the field is not a client-side nicety, it is the
     * thing the API demands.
     */
    const deleteGuild = async (id, typedName) => {
        setError(null);
        setNotice(null);
        try {
            const res = await adminApi.deleteOrg(id, typedName);
            setNotice(`Deleted “${res.name}” — ${res.removed.members} member(s) sent back to the join screen.`);
            setSelected(null);
            setSelectedId(null);
            loadOrgs();
            void loadOverview();
        }
        catch (err) {
            setError(err?.response?.data?.message ?? 'Could not delete that guild.');
        }
    };
    /**
     * Block / unblock / delete one account.
     *
     * Delete asks for the email rather than a yes/no, because the server asks
     * for it too — and because a member row sits one tap away from the voice
     * toggle, which is not a neighbourhood for an irreversible action.
     */
    const moderate = async (member, action) => {
        setError(null);
        setNotice(null);
        try {
            if (action === 'delete') {
                const typed = window.prompt(`Delete ${member.name} permanently? This removes their account, messages, media and every seat they hold. It cannot be undone.\n\nType their email to confirm:`);
                if (!typed)
                    return;
                await adminApi.deleteUser(member.id, typed.trim());
                setNotice(`Deleted ${member.email}.`);
            }
            else if (action === 'block') {
                const reason = window.prompt(`Block ${member.name}? They are signed out on their next action and cannot sign back in.\n\nReason (shown to them, optional):`) ?? '';
                // An empty string is a deliberate "no reason"; null means cancelled.
                if (reason === null)
                    return;
                await adminApi.blockUser(member.id, reason.trim() || undefined);
                setNotice(`Blocked ${member.email}.`);
            }
            else {
                await adminApi.unblockUser(member.id);
                setNotice(`Unblocked ${member.email}.`);
            }
            if (selectedId)
                openOrg(selectedId);
            void loadOverview();
        }
        catch (err) {
            setError(err?.response?.data?.message ?? 'Could not apply that change.');
        }
    };
    const downServices = health?.services.filter((s) => s.status === 'down') ?? [];
    return (_jsxs(_Fragment, { children: [_jsxs("div", { className: "topbar", children: [_jsxs("div", { children: [_jsx("h1", { children: "Platform admin" }), _jsx("p", { children: "Guilds, people, and backend health across the whole platform." })] }), _jsx("div", { className: "topbar-actions", children: _jsx("button", { type: "button", onClick: refreshAll, children: "Refresh" }) })] }), _jsxs("div", { className: "content", children: [error ? _jsx("p", { className: "error", children: error }) : null, notice ? _jsx("p", { className: "admin-notice", children: notice }) : null, _jsx("div", { className: "pill-switch", role: "tablist", "aria-label": "Admin sections", children: TABS.map((t) => (_jsxs("button", { type: "button", role: "tab", "aria-selected": tab === t.id, className: `pill-switch-btn${tab === t.id ? ' active' : ''}`, onClick: () => setTab(t.id), children: [t.label, t.id === 'health' && downServices.length > 0 ? (_jsx("span", { className: "admin-dot admin-dot-down", "aria-label": "service down" })) : null] }, t.id))) }), tab === 'overview' ? (_jsx(OverviewTab, { overview: overview, health: health, onOpenHealth: () => setTab('health') })) : null, tab === 'creates' ? (_jsx(OrgCreatesTab, { requests: orgCreates, busyId: createBusyId, onApprove: (id) => {
                            setCreateBusyId(id);
                            setError(null);
                            setNotice(null);
                            void adminApi
                                .approveOrgCreation(id)
                                .then(() => {
                                setNotice('Org approved and created');
                                void loadOrgCreates();
                                void loadOverview();
                            })
                                .catch(() => setError('Could not approve that request'))
                                .finally(() => setCreateBusyId(null));
                        }, onReject: (id) => {
                            const reason = window.prompt('Reject reason (account stays active):', 'Org creation request rejected') ?? undefined;
                            if (reason === undefined)
                                return;
                            setCreateBusyId(id);
                            setError(null);
                            setNotice(null);
                            void adminApi
                                .rejectOrgCreation(id, {
                                reason: reason || undefined,
                                ban: false,
                            })
                                .then(() => {
                                setNotice('Request rejected');
                                void loadOrgCreates();
                                void loadOverview();
                            })
                                .catch(() => setError('Could not reject that request'))
                                .finally(() => setCreateBusyId(null));
                        }, onRejectBan: (id) => {
                            const reason = window.prompt('Reject & ban reason:', 'Org creation request rejected') ?? undefined;
                            if (reason === undefined)
                                return;
                            setCreateBusyId(id);
                            setError(null);
                            setNotice(null);
                            void adminApi
                                .rejectOrgCreation(id, {
                                reason: reason || undefined,
                                ban: true,
                            })
                                .then(() => {
                                setNotice('Request rejected — user account banned');
                                void loadOrgCreates();
                                void loadOverview();
                            })
                                .catch(() => setError('Could not reject that request'))
                                .finally(() => setCreateBusyId(null));
                        }, onBan: (row) => {
                            if (!window.confirm(`Ban ${row.user.email}? Request stays pending until you approve or reject it.`)) {
                                return;
                            }
                            setCreateBusyId(row.id);
                            setError(null);
                            setNotice(null);
                            void adminApi
                                .blockUser(row.user.id, 'Banned by admin from org creation inbox')
                                .then(() => {
                                setNotice(`Banned ${row.user.email}`);
                                void loadOrgCreates();
                                void loadOverview();
                            })
                                .catch(() => setError('Could not ban that user'))
                                .finally(() => setCreateBusyId(null));
                        } })) : null, tab === 'guilds' ? (_jsx(GuildsTab, { list: list, search: search, skip: skip, selected: selected, selectedId: selectedId, memberTab: memberTab, onSearch: (value) => {
                            setSkip(0);
                            setSearch(value);
                        }, onSkip: setSkip, onOpen: openOrg, onMemberTab: setMemberTab, onClose: () => {
                            setSelected(null);
                            setSelectedId(null);
                        }, voiceBusyId: voiceBusyId, onToggleVoice: (userId, enabled) => void toggleDirectVoice({ userId }, enabled), onDelete: (id, typedName) => void deleteGuild(id, typedName), onModerate: (member, action) => void moderate(member, action) })) : null, tab === 'voice' ? (_jsx(VoiceAccessTab, { users: voiceUsers, busyId: voiceBusyId, onGrant: (email) => void toggleDirectVoice({ email }, true), onRevoke: (userId) => void toggleDirectVoice({ userId }, false) })) : null, tab === 'health' ? _jsx(HealthTab, { health: health }) : null] })] }));
}
/* ---------------- Overview ---------------- */
function OverviewTab({ overview, health, onOpenHealth, }) {
    const down = health?.services.filter((s) => s.status === 'down') ?? [];
    return (_jsxs(_Fragment, { children: [_jsxs("section", { className: "admin-section", children: [_jsx("h2", { children: "People" }), _jsxs("div", { className: "admin-stats", children: [_jsx(Stat, { label: "Total users", value: overview?.users }), _jsx(Stat, { label: "Verified", value: overview?.verifiedUsers }), _jsx(Stat, { label: "New (24h)", value: overview?.newUsersLast24Hours }), _jsx(Stat, { label: "New (7d)", value: overview?.newUsersLast7Days }), _jsx(Stat, { label: "Platform admins", value: overview?.admins })] })] }), _jsxs("section", { className: "admin-section", children: [_jsx("h2", { children: "Active" }), _jsxs("div", { className: "admin-stats", children: [_jsx(Stat, { label: "Online now", value: overview?.onlineNow, accent: true }), _jsx(Stat, { label: "Active (24h)", value: overview?.activeUsers24h }), _jsx(Stat, { label: "Active (7d)", value: overview?.activeUsers7d }), _jsx(Stat, { label: "Active (30d)", value: overview?.activeUsers30d })] }), _jsx("p", { className: "muted admin-note", children: "\u201COnline now\u201D is live socket presence and resets when the backend restarts. \u201CActive\u201D is last-seen time, which does not." })] }), _jsxs("section", { className: "admin-section", children: [_jsx("h2", { children: "Guilds" }), _jsxs("div", { className: "admin-stats", children: [_jsx(Stat, { label: "Guilds", value: overview?.orgs }), _jsx(Stat, { label: "Guild members", value: overview?.guildMembers }), _jsx(Stat, { label: "Roster seats", value: overview?.rosterMembers }), _jsx(Stat, { label: "Pending join requests", value: overview?.pendingJoinRequests }), _jsx(Stat, { label: "Pending org creates", value: overview?.pendingOrgCreations, accent: (overview?.pendingOrgCreations ?? 0) > 0 }), _jsx(Stat, { label: "Messages", value: overview?.messages }), _jsx(Stat, { label: "Scrims", value: overview?.scrims })] })] }), _jsxs("section", { className: "admin-section", children: [_jsx("h2", { children: "Backend" }), health ? (_jsxs("button", { type: "button", className: "admin-health-summary", onClick: onOpenHealth, children: [_jsx("span", { className: `admin-dot ${down.length ? 'admin-dot-down' : 'admin-dot-up'}` }), _jsxs("span", { children: [_jsx("strong", { children: down.length
                                            ? `${down.length} service${down.length === 1 ? '' : 's'} need attention`
                                            : 'All services reporting healthy' }), _jsxs("span", { className: "muted", children: [health.process.env, " \u00B7 up ", formatUptime(health.process.uptimeSeconds), " \u00B7", ' ', health.process.memoryMb, " MB"] })] })] })) : (_jsx("p", { className: "muted", children: "Checking\u2026" }))] })] }));
}
/* ---------------- Guilds ---------------- */
function GuildsTab({ list, search, skip, selected, selectedId, memberTab, onSearch, onSkip, onOpen, onMemberTab, onClose, voiceBusyId, onToggleVoice, onDelete, onModerate, }) {
    const total = list?.total ?? 0;
    const pageEnd = Math.min(skip + PAGE_SIZE, total);
    return (_jsxs(_Fragment, { children: [_jsx("input", { className: "admin-search", placeholder: "Search by guild name, join code, or owner\u2026", value: search, onChange: (e) => onSearch(e.target.value), "aria-label": "Search guilds" }), _jsxs("div", { className: "list admin-guild-list", children: [list?.orgs.map((org) => (_jsxs("button", { type: "button", className: `list-row${selectedId === org.id ? ' active' : ''}`, onClick: () => onOpen(org.id), children: [_jsxs("span", { className: "admin-cell", children: [_jsx("strong", { children: org.name }), _jsx("span", { children: org.owner ? `${org.owner.name} · ${org.owner.email}` : 'No owner' })] }), _jsxs("span", { className: "admin-row-meta", children: [org.guildCount, " guild \u00B7 ", org.rosterCount, " roster \u00B7 ", org.messageCount, " msgs"] })] }, org.id))), list && list.orgs.length === 0 ? (_jsx("p", { className: "muted", children: "No guilds match that search." })) : null, !list ? _jsx("p", { className: "muted", children: "Loading guilds\u2026" }) : null] }), total > PAGE_SIZE ? (_jsxs("div", { className: "admin-pager", children: [_jsx("button", { type: "button", disabled: skip === 0, onClick: () => onSkip(Math.max(0, skip - PAGE_SIZE)), children: "Previous" }), _jsxs("span", { className: "muted", children: [skip + 1, "\u2013", pageEnd, " of ", total] }), _jsx("button", { type: "button", disabled: pageEnd >= total, onClick: () => onSkip(skip + PAGE_SIZE), children: "Next" })] })) : null, selectedId && !selected ? _jsx("p", { className: "muted", children: "Loading guild\u2026" }) : null, selected ? (_jsx(GuildDetail, { detail: selected, memberTab: memberTab, onMemberTab: onMemberTab, onClose: onClose, voiceBusyId: voiceBusyId, onToggleVoice: onToggleVoice, onDelete: onDelete, onModerate: onModerate })) : null] }));
}
function GuildDetail({ detail, memberTab, onMemberTab, onClose, voiceBusyId, onToggleVoice, onDelete, onModerate, }) {
    // One list: guild and roster seats were the same people twice over. Each
    // row now says which seats it holds instead.
    const memberRows = detail.members ?? [];
    const requestRows = detail.pendingRequests ?? [];
    const tabs = [
        { id: 'members', label: 'Members', count: memberRows.length },
        { id: 'requests', label: 'Requests', count: requestRows.length },
    ];
    return (_jsxs("section", { className: "admin-detail", children: [_jsxs("div", { className: "admin-detail-head", children: [_jsxs("div", { children: [_jsx("h2", { children: detail.name }), _jsxs("p", { className: "muted", children: [detail.owner ? `Owner: ${detail.owner.name} · ${detail.owner.email}` : 'No owner', ' · ', "Code ", detail.orgCode, " \u00B7 Created ", formatDate(detail.createdAt)] })] }), _jsx("button", { type: "button", onClick: onClose, children: "Close" })] }), _jsxs("div", { className: "admin-stats", children: [_jsx(Stat, { label: "Guild members", value: detail.counts.guildMembers }), _jsx(Stat, { label: "Active (24h)", value: detail.counts.activeGuildMembers24h }), _jsx(Stat, { label: "Roster", value: detail.counts.rosterMembers }), _jsx(Stat, { label: "Messages", value: detail.counts.messages }), _jsx(Stat, { label: "Scrims", value: detail.counts.scrims }), _jsx(Stat, { label: "Media", value: detail.counts.mediaPosts }), _jsx(Stat, { label: "Stats", value: detail.counts.playerStats })] }), _jsx("div", { className: "pill-switch", role: "tablist", "aria-label": "Members", children: tabs.map((t) => (_jsxs("button", { type: "button", role: "tab", "aria-selected": memberTab === t.id, className: `pill-switch-btn${memberTab === t.id ? ' active' : ''}`, onClick: () => onMemberTab(t.id), children: [t.label, " (", t.count, ")"] }, t.id))) }), memberTab === 'requests' ? (_jsxs("div", { className: "list", children: [requestRows.map((r) => (_jsxs("div", { className: "list-row", style: { cursor: 'default' }, children: [_jsxs("span", { className: "admin-cell", children: [_jsx("strong", { children: r.user.name }), _jsx("span", { children: r.user.email })] }), _jsxs("span", { className: "admin-row-meta", children: ["Asked ", formatDate(r.requestedAt)] })] }, r.id))), requestRows.length === 0 ? (_jsx("p", { className: "muted", children: "No one is waiting to join." })) : null] })) : (_jsx(MemberList, { members: memberRows, voiceBusyId: voiceBusyId, onToggleVoice: onToggleVoice, onModerate: onModerate })), _jsx(DangerZone, { detail: detail, onDelete: onDelete })] }));
}
/**
 * Guild deletion. The name has to be typed back rather than a yes/no box,
 * because this reaches across into an org the admin is not even in and wipes
 * its chat, media, stats and every membership — and the server demands the
 * same thing, so the field here is the API's requirement, not decoration.
 */
function DangerZone({ detail, onDelete, }) {
    const [open, setOpen] = useState(false);
    const [typed, setTyped] = useState('');
    // Reset whenever a different guild is opened, so a name typed for one
    // guild can never be left sitting in the box for another.
    useEffect(() => {
        setOpen(false);
        setTyped('');
    }, [detail.id]);
    if (!open) {
        return (_jsx("div", { className: "admin-danger", children: _jsx("button", { type: "button", className: "admin-danger-btn", onClick: () => setOpen(true), children: "Delete this guild" }) }));
    }
    return (_jsxs("form", { className: "admin-danger admin-danger-open", onSubmit: (e) => {
            e.preventDefault();
            onDelete(detail.id, typed.trim());
        }, children: [_jsxs("p", { children: ["This deletes ", _jsx("strong", { children: detail.name }), " and every message, media post, stat, scrim and member seat in it. It cannot be undone.", ' ', detail.counts.guildMembers + detail.counts.rosterMembers, " member seat (s) will be sent back to the join screen."] }), _jsxs("label", { children: ["Type ", _jsx("strong", { children: detail.name }), " to confirm", _jsx("input", { value: typed, onChange: (e) => setTyped(e.target.value), placeholder: detail.name, "aria-label": "Type the guild name to confirm deletion" })] }), _jsxs("div", { className: "admin-danger-actions", children: [_jsx("button", { type: "button", onClick: () => setOpen(false), children: "Cancel" }), _jsx("button", { type: "submit", className: "admin-danger-btn", disabled: typed.trim() !== detail.name, children: "Delete permanently" })] })] }));
}
function MemberList({ members, voiceBusyId, onToggleVoice, onModerate, }) {
    if (members.length === 0)
        return _jsx("p", { className: "muted", children: "Nobody here yet." });
    return (_jsx("div", { className: "list", children: members.map((m) => (_jsxs("div", { className: "list-row admin-member", style: { cursor: 'default' }, children: [_jsx("span", { className: `admin-dot ${m.online ? 'admin-dot-up' : 'admin-dot-idle'}` }), _jsxs("span", { className: "admin-cell", children: [_jsxs("strong", { children: [m.name, m.inGameName ? _jsxs("span", { className: "admin-ign", children: [" \u00B7 ", m.inGameName] }) : null] }), _jsxs("span", { children: [m.email, m.emailVerified ? '' : ' (unverified)', m.phone ? ` · ${m.phone}` : '', m.inGameUid ? ` · UID ${m.inGameUid}` : ''] })] }), _jsxs("span", { className: "admin-row-meta", children: [seatLabel(m), _jsx("br", {}), "joined ", formatDate(m.joinedAt), " \u00B7 seen ", formatRelative(m.lastSeenAt)] }), _jsx("button", { type: "button", className: `admin-voice-btn${m.canDirectVoice ? ' on' : ''}`, disabled: voiceBusyId === m.id, onClick: () => onToggleVoice(m.id, !m.canDirectVoice), title: m.canDirectVoice
                        ? 'Revoke 1-on-1 voice for this person'
                        : 'Grant 1-on-1 voice to this person', children: voiceBusyId === m.id
                        ? '…'
                        : m.canDirectVoice
                            ? 'Voice on'
                            : 'Voice off' }), _jsx("button", { type: "button", className: `admin-voice-btn${m.blockedAt ? ' on' : ''}`, onClick: () => onModerate(m, m.blockedAt ? 'unblock' : 'block'), title: m.blockedAt
                        ? `Blocked ${formatDate(m.blockedAt)}${m.blockedReason ? ` — ${m.blockedReason}` : ''}`
                        : 'Block this account', children: m.blockedAt ? 'Blocked' : 'Block' }), _jsx("button", { type: "button", className: "admin-danger-btn admin-row-btn", onClick: () => onModerate(m, 'delete'), title: "Delete this account permanently", children: "Delete" })] }, m.id))) }));
}
/* ---------------- Voice access ---------------- */
function OrgCreatesTab({ requests, busyId, onApprove, onReject, onRejectBan, onBan, }) {
    if (!requests) {
        return (_jsx("section", { className: "admin-section", children: _jsx("p", { className: "muted", children: "Loading org creation requests\u2026" }) }));
    }
    if (requests.length === 0) {
        return (_jsxs("section", { className: "admin-section", children: [_jsx("h2", { children: "Pending org creates" }), _jsx("p", { className: "muted", children: "No requests waiting for approval." })] }));
    }
    return (_jsxs("section", { className: "admin-section", children: [_jsx("h2", { children: "Pending org creates" }), _jsx("p", { className: "muted admin-note", children: "Approve creates the org. Reject / Ban / Reject & ban are separate actions." }), _jsx("div", { className: "admin-table-wrap", children: _jsxs("table", { className: "admin-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Org name" }), _jsx("th", { children: "Requester" }), _jsx("th", { children: "Game" }), _jsx("th", { children: "Requested" }), _jsx("th", {})] }) }), _jsx("tbody", { children: requests.map((row) => (_jsxs("tr", { children: [_jsxs("td", { children: [_jsx("strong", { children: row.name }), row.freeFireGuildId ? (_jsxs("div", { className: "muted", children: ["FF ID ", row.freeFireGuildId] })) : null] }), _jsxs("td", { children: [row.user.name, _jsx("div", { className: "muted", children: row.user.email }), row.user.blockedAt ? (_jsx("div", { className: "muted", children: "Banned" })) : null] }), _jsx("td", { children: row.game }), _jsx("td", { children: new Date(row.createdAt).toLocaleString() }), _jsxs("td", { className: "admin-actions", children: [_jsx("button", { type: "button", className: "btn btn-primary", disabled: busyId === row.id, onClick: () => onApprove(row.id), children: "Approve" }), _jsx("button", { type: "button", className: "btn btn-ghost", disabled: busyId === row.id, onClick: () => onReject(row.id), children: "Reject" }), _jsx("button", { type: "button", className: "btn btn-ghost", disabled: busyId === row.id || !!row.user.blockedAt, onClick: () => onBan(row), children: "Ban" }), _jsx("button", { type: "button", className: "btn btn-ghost", disabled: busyId === row.id, onClick: () => onRejectBan(row.id), children: "Reject & ban" })] })] }, row.id))) })] }) })] }));
}
function VoiceAccessTab({ users, busyId, onGrant, onRevoke, }) {
    const [email, setEmail] = useState('');
    const groups = groupByGuild(users ?? []);
    return (_jsxs(_Fragment, { children: [_jsxs("section", { className: "admin-section", children: [_jsx("h2", { children: "Grant 1-on-1 voice" }), _jsxs("form", { className: "admin-grant-form", onSubmit: (e) => {
                            e.preventDefault();
                            const value = email.trim();
                            if (!value)
                                return;
                            onGrant(value);
                            setEmail('');
                        }, children: [_jsx("input", { className: "admin-search", type: "email", placeholder: "Email of the owner or member to grant\u2026", value: email, onChange: (e) => setEmail(e.target.value), "aria-label": "Email to grant 1-on-1 voice to" }), _jsx("button", { type: "submit", disabled: !email.trim() || busyId !== null, children: "Grant" })] }), _jsxs("p", { className: "muted admin-note", children: ["Only the people listed below see the 1-on-1 voice section at all. A call needs the permission on ", _jsx("strong", { children: "both" }), " sides and both people in the ", _jsx("strong", { children: "same guild" }), " \u2014 so grant it to a pair inside one guild. You can also toggle it straight from a member row under Guilds."] })] }), _jsxs("section", { className: "admin-section", children: [_jsxs("h2", { children: ["Who has it (", users?.length ?? 0, ")"] }), !users ? _jsx(ListSkeleton, { rows: 5 }) : null, users && users.length === 0 ? (_jsx("p", { className: "muted", children: "Nobody has 1-on-1 voice yet." })) : null, groups.map((group) => (_jsxs("div", { className: "admin-voice-group", children: [_jsxs("div", { className: "admin-voice-group-head", children: [_jsx("strong", { children: group.label }), _jsx("span", { className: "muted", children: group.guildless
                                            ? 'Granted, but in no guild — they can call nobody until they join one'
                                            : group.users.length === 1
                                                ? 'Only one person here — a call needs two in the same guild'
                                                : `${group.users.length} people can call each other` })] }), _jsx("div", { className: "list", children: group.users.map((u) => (_jsxs("div", { className: "list-row", style: { cursor: 'default' }, children: [_jsxs("span", { className: "admin-cell", children: [_jsxs("strong", { children: [u.name, u.inGameName ? (_jsxs("span", { className: "admin-ign", children: [" \u00B7 ", u.inGameName] })) : null] }), _jsx("span", { children: u.email })] }), _jsx("button", { type: "button", className: "admin-voice-btn on", disabled: busyId === u.id, onClick: () => onRevoke(u.id), children: busyId === u.id ? '…' : 'Revoke' })] }, u.id))) })] }, group.key)))] })] }));
}
/**
 * Bucket holders by guild, no-guild last. A holder with no guild cannot call
 * anyone at all, so they are called out rather than quietly listed as if the
 * permission were working for them.
 */
function groupByGuild(users) {
    const NO_GUILD = '__none__';
    const byGuild = new Map();
    for (const user of users) {
        const key = user.guild?.id ?? NO_GUILD;
        let group = byGuild.get(key);
        if (!group) {
            group = {
                key,
                label: user.guild?.name ?? 'No guild',
                guildless: !user.guild,
                users: [],
            };
            byGuild.set(key, group);
        }
        group.users.push(user);
    }
    return [...byGuild.values()].sort((a, b) => a.key === NO_GUILD ? 1 : b.key === NO_GUILD ? -1 : 0);
}
/* ---------------- Health ---------------- */
function HealthTab({ health }) {
    if (!health)
        return _jsx("p", { className: "muted", children: "Checking backend\u2026" });
    const live = health.services.filter((s) => s.kind === 'live');
    const configured = health.services.filter((s) => s.kind === 'config');
    return (_jsxs(_Fragment, { children: [_jsxs("section", { className: "admin-section", children: [_jsx("h2", { children: "API process" }), _jsxs("div", { className: "admin-stats", children: [_jsx(Stat, { label: "Environment", text: health.process.env }), _jsx(Stat, { label: "Uptime", text: formatUptime(health.process.uptimeSeconds) }), _jsx(Stat, { label: "Memory", text: `${health.process.memoryMb} MB` }), _jsx(Stat, { label: "Heap", text: `${health.process.heapUsedMb} MB` }), _jsx(Stat, { label: "Node", text: health.process.nodeVersion })] }), _jsxs("p", { className: "muted admin-note", children: ["Started ", formatDate(health.process.startedAt), " \u00B7 checked", ' ', formatRelative(health.checkedAt), " \u00B7 re-checks every 30s on this tab."] })] }), _jsxs("section", { className: "admin-section", children: [_jsx("h2", { children: "Probed now" }), _jsx("div", { className: "list", children: live.map((s) => (_jsx(ServiceRow, { check: s }, s.key))) })] }), _jsxs("section", { className: "admin-section", children: [_jsx("h2", { children: "Configuration" }), _jsx("div", { className: "list", children: configured.map((s) => (_jsx(ServiceRow, { check: s }, s.key))) }), _jsx("p", { className: "muted admin-note", children: "These report whether credentials are present on the backend host \u2014 not that the provider answered. Nothing here calls out to a third party, so refreshing this page costs no quota." })] })] }));
}
function ServiceRow({ check }) {
    const dot = check.status === 'up'
        ? 'admin-dot-up'
        : check.status === 'down'
            ? 'admin-dot-down'
            : 'admin-dot-idle';
    return (_jsxs("div", { className: "list-row", style: { cursor: 'default' }, children: [_jsx("span", { className: `admin-dot ${dot}` }), _jsxs("span", { className: "admin-cell", children: [_jsx("strong", { children: check.label }), _jsx("span", { children: check.detail })] }), _jsxs("span", { className: "admin-row-meta", children: [check.status === 'up' ? 'OK' : check.status === 'down' ? 'Needs attention' : 'Off', typeof check.latencyMs === 'number' ? ` · ${check.latencyMs} ms` : ''] })] }));
}
/* ---------------- Bits ---------------- */
function Stat({ label, value, text, accent, }) {
    const display = text ?? (typeof value === 'number' ? value.toLocaleString() : '—');
    return (_jsxs("div", { className: `admin-stat${accent ? ' admin-stat-accent' : ''}`, children: [_jsx("span", { className: "admin-stat-value", children: display }), _jsx("span", { className: "admin-stat-label", children: label })] }));
}
/** Which seats this person holds — the reason the two lists became one. */
function seatLabel(member) {
    if (member.isOwner)
        return 'Owner';
    if (!member.inGuild)
        return `Roster only · ${member.rosterRole ?? 'no role'}`;
    const guild = member.guildRole ?? 'member';
    return member.onRoster ? `${guild} · on roster` : `${guild} · guild only`;
}
function formatUptime(seconds) {
    if (seconds < 60)
        return `${seconds}s`;
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60)
        return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24)
        return `${hours}h ${minutes % 60}m`;
    return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}
function formatDate(iso) {
    return new Date(iso).toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
    });
}
function formatRelative(iso) {
    if (!iso)
        return 'never';
    const diff = Date.now() - new Date(iso).getTime();
    const minutes = Math.round(diff / 60_000);
    if (minutes < 1)
        return 'just now';
    if (minutes < 60)
        return `${minutes}m ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24)
        return `${hours}h ago`;
    return `${Math.round(hours / 24)}d ago`;
}
