import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { resolveMediaUrl } from '../api/client';
import * as ccApi from '../api/contentCreators';
import * as orgApi from '../api/org';
import { useAuth } from '../auth/AuthContext';
import { CreatorBadge, GameBadgeRow, ProBadge } from '../ui/GameBadge';
import { IconButton } from '../ui/IconButton';
import { ListSkeleton } from '../ui/ListSkeleton';
import { AppDialog } from '../ui/AppDialog';
const GAME_FILTERS = [
    { id: 'all', label: 'All' },
    { id: 'FREE_FIRE', label: 'Free Fire' },
    { id: 'BGMI', label: 'BGMI' },
    { id: 'MOBILE_LEGENDS', label: 'Mobile Legends' },
    { id: 'LOL', label: 'League of Legends' },
];
function fmtMinutes(mins) {
    if (mins < 60)
        return `${mins}m`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m ? `${h}h ${m}m` : `${h}h`;
}
function initials(name) {
    return (name.trim()[0] ?? '?').toUpperCase();
}
/**
 * Org content-creator roster — everyone can browse; owner can add/remove.
 * Mirrors the mobile Content Creators screen for the web shell.
 */
export function ContentCreatorsPage() {
    const { org } = useAuth();
    const isOwner = !!org?.isOwner;
    const [filter, setFilter] = useState('all');
    const [rows, setRows] = useState(null);
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    const [showAdd, setShowAdd] = useState(false);
    const load = useCallback(async (next) => {
        try {
            const list = await ccApi.listContentCreators(next === 'all' ? undefined : next);
            setRows(list);
            setError(null);
        }
        catch (err) {
            setError(err?.response?.data
                ?.message || 'Could not load content creators');
        }
    }, []);
    useEffect(() => {
        void load(filter);
    }, [filter, load]);
    const onRemove = async (row) => {
        if (!window.confirm(`Remove ${row.name} from content creators?`))
            return;
        setBusy(true);
        try {
            await ccApi.removeContentCreator(row.userId);
            setRows((prev) => prev?.filter((r) => r.userId !== row.userId) ?? prev);
        }
        catch (err) {
            setError(err?.response?.data
                ?.message || 'Could not remove');
        }
        finally {
            setBusy(false);
        }
    };
    return (_jsxs(_Fragment, { children: [_jsxs("div", { className: "topbar", children: [_jsxs("div", { children: [_jsx("h1", { children: "Content Creators" }), _jsx("p", { children: "Who goes live for the org \u2014 sessions and live time from Go Live." })] }), isOwner ? (_jsx(IconButton, { icon: "plus", label: "Add creator", onClick: () => setShowAdd(true) })) : null] }), _jsxs("div", { className: "content", children: [_jsx("div", { className: "cc-filters", role: "tablist", "aria-label": "Filter by game", children: GAME_FILTERS.map((f) => (_jsx("button", { type: "button", role: "tab", "aria-selected": filter === f.id, className: `cc-filter${filter === f.id ? ' active' : ''}`, onClick: () => setFilter(f.id), children: f.label }, f.id))) }), error ? _jsx("p", { className: "error", children: error }) : null, rows === null ? (_jsx(ListSkeleton, { rows: 6 })) : rows.length === 0 ? (_jsx("p", { className: "muted", children: isOwner
                            ? 'No content creators yet — add one from your roster or guild.'
                            : 'No content creators here yet.' })) : (_jsx("div", { className: "list", children: rows.map((row) => {
                            const src = resolveMediaUrl(row.avatarUrl);
                            const stats = row.stats ?? ccApi.emptyCreatorStats();
                            return (_jsxs("div", { className: "list-row cc-row", children: [_jsxs(Link, { to: `/app/content-creators/${row.userId}`, className: "cc-row-main", children: [_jsx("span", { className: "games-avatar", children: src ? (_jsx("img", { src: src, alt: "" })) : (_jsx("span", { children: initials(row.name) })) }), _jsxs("div", { className: "cc-row-copy", children: [_jsxs("strong", { className: "cc-row-name", children: [row.name, _jsx(CreatorBadge, {}), _jsx(GameBadgeRow, { games: row.games }), row.onRoster ? _jsx(ProBadge, {}) : null] }), _jsxs("span", { className: "muted", children: [stats.totalSessions ?? 0, " lives \u00B7", ' ', fmtMinutes(stats.totalMinutes ?? 0), " live"] })] }), _jsxs("div", { className: "cc-stats", children: [_jsxs("span", { children: [_jsx("strong", { children: stats.totalSessions ?? 0 }), _jsx("small", { children: "Lives" })] }), _jsxs("span", { children: [_jsx("strong", { children: fmtMinutes(stats.totalMinutes ?? 0) }), _jsx("small", { children: "Live" })] })] })] }), isOwner ? (_jsx(IconButton, { icon: "person-remove", label: `Remove ${row.name}`, danger: true, disabled: busy, onClick: () => void onRemove(row) })) : null] }, row.id));
                        }) }))] }), showAdd && isOwner ? (_jsx(AddCreatorDialog, { existingUserIds: rows?.map((r) => r.userId) ?? [], onClose: () => setShowAdd(false), onAdded: (row) => {
                    setShowAdd(false);
                    setRows((prev) => {
                        const safe = {
                            ...row,
                            stats: ccApi.normalizeCreatorStats(row.stats),
                        };
                        if (!prev)
                            return [safe];
                        if (prev.some((r) => r.userId === safe.userId)) {
                            return prev.map((r) => (r.userId === safe.userId ? safe : r));
                        }
                        return [...prev, safe];
                    });
                } })) : null] }));
}
function AddCreatorDialog({ existingUserIds, onClose, onAdded, }) {
    const [members, setMembers] = useState([]);
    const [query, setQuery] = useState('');
    const [picked, setPicked] = useState(null);
    const [games, setGames] = useState([]);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState(null);
    useEffect(() => {
        const found = new Map();
        void Promise.all([
            orgApi
                .getMyOrg()
                .then((detail) => detail.members?.forEach((m) => found.set(m.userId, {
                userId: m.userId,
                name: m.name,
                avatarUrl: m.avatarUrl ?? null,
            })))
                .catch(() => undefined),
            orgApi
                .getMyGuild()
                .then((detail) => detail.members?.forEach((m) => found.set(m.userId, {
                userId: m.userId,
                name: m.name,
                avatarUrl: m.avatarUrl ?? null,
            })))
                .catch(() => undefined),
        ]).then(() => {
            setMembers([...found.values()].filter((m) => !existingUserIds.includes(m.userId)));
        });
    }, [existingUserIds]);
    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        if (!q)
            return members;
        return members.filter((m) => m.name.toLowerCase().includes(q));
    }, [members, query]);
    const onSubmit = async (e) => {
        e.preventDefault();
        if (!picked)
            return;
        setSaving(true);
        setError(null);
        try {
            const row = await ccApi.addContentCreator(picked, games);
            onAdded(row);
        }
        catch (err) {
            setError(err?.response?.data
                ?.message || 'Could not add content creator');
        }
        finally {
            setSaving(false);
        }
    };
    return (_jsx(AppDialog, { open: true, title: "Add content creator", onClose: onClose, children: _jsxs("form", { className: "cc-modal-form", onSubmit: (e) => void onSubmit(e), children: [_jsx("input", { type: "search", className: "cc-search", value: query, onChange: (e) => setQuery(e.target.value), placeholder: "Search roster / guild\u2026", "aria-label": "Search members", autoCorrect: "off", autoCapitalize: "none", spellCheck: false }), _jsxs("div", { className: "cc-member-list", role: "listbox", children: [filtered.map((m) => {
                            const src = resolveMediaUrl(m.avatarUrl);
                            const on = picked === m.userId;
                            return (_jsxs("button", { type: "button", role: "option", "aria-selected": on, className: `cc-member${on ? ' active' : ''}`, onClick: () => setPicked(m.userId), children: [_jsx("span", { className: "games-avatar", children: src ? _jsx("img", { src: src, alt: "" }) : _jsx("span", { children: initials(m.name) }) }), m.name] }, m.userId));
                        }), filtered.length === 0 ? (_jsx("p", { className: "muted", children: "No matching members left to add." })) : null] }), _jsx("p", { className: "muted", children: "Games (optional \u2014 blank means all)" }), _jsx("div", { className: "cc-filters", children: GAME_FILTERS.filter((g) => g.id !== 'all').map((g) => {
                        const on = games.includes(g.id);
                        return (_jsxs("button", { type: "button", className: `cc-filter${on ? ' active' : ''}`, "aria-pressed": on, onClick: () => setGames((prev) => on
                                ? prev.filter((x) => x !== g.id)
                                : [...prev, g.id]), children: [_jsx(GameBadgeRow, { games: [g.id] }), g.label] }, g.id));
                    }) }), error ? _jsx("p", { className: "error", children: error }) : null, _jsxs("div", { className: "cc-modal-actions", children: [_jsx("button", { type: "button", className: "btn btn-ghost", onClick: onClose, children: "Cancel" }), _jsx("button", { type: "submit", className: "btn btn-primary", disabled: !picked || saving, children: saving ? 'Adding…' : 'Add' })] })] }) }));
}
