import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useState } from 'react';
import * as orgApi from '../api/org';
import { resolveMediaUrl } from '../api/client';
import { ListSkeleton } from '../ui/ListSkeleton';
function errorMessage(err, fallback) {
    const msg = err
        ?.response?.data?.message;
    return Array.isArray(msg) ? msg.join(', ') : msg?.toString() || fallback;
}
function formatAchievementDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!m)
        return iso;
    return `${m[3]}/${m[2]}/${m[1]}`;
}
function todayIso() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
/**
 * Guild trophy shelf — grand finals. Everyone in the guild reads; only the
 * org owner can add/remove (server-enforced). Points come as a table image.
 * Owners can import from Stats → Tournament entries that finished Qualified.
 */
export function AchievementsPage() {
    const [detail, setDetail] = useState(null);
    const [candidates, setCandidates] = useState([]);
    const [error, setError] = useState(null);
    const [name, setName] = useState('');
    const [date, setDate] = useState(todayIso);
    const [standing, setStanding] = useState('');
    const [link, setLink] = useState('');
    const [pointsTable, setPointsTable] = useState(null);
    const [previewUrl, setPreviewUrl] = useState(null);
    const [sourceScrimEventId, setSourceScrimEventId] = useState(null);
    const [saving, setSaving] = useState(false);
    const [busyId, setBusyId] = useState(null);
    const load = useCallback(async () => {
        try {
            const next = await orgApi.getMyGuild();
            setDetail(next);
            setError(null);
            if (next.isOwner) {
                const list = await orgApi.listAchievementCandidates().catch(() => []);
                setCandidates(list);
            }
            else {
                setCandidates([]);
            }
        }
        catch (err) {
            setDetail(null);
            setCandidates([]);
            const status = err?.response
                ?.status;
            setError(status === 404
                ? 'Join a guild to see its achievements.'
                : errorMessage(err, 'Could not load achievements'));
        }
    }, []);
    useEffect(() => {
        void load();
    }, [load]);
    useEffect(() => {
        if (!pointsTable) {
            setPreviewUrl(null);
            return;
        }
        const url = URL.createObjectURL(pointsTable);
        setPreviewUrl(url);
        return () => URL.revokeObjectURL(url);
    }, [pointsTable]);
    const canManage = !!detail?.isOwner;
    const achievements = detail?.achievements ?? [];
    const canSubmit = name.trim().length >= 2 &&
        /^\d{4}-\d{2}-\d{2}$/.test(date.trim()) &&
        standing.trim().length >= 1 &&
        !saving;
    function pickCandidate(c) {
        setSourceScrimEventId(c.scrimEventId);
        setName(c.name);
        setDate(c.date);
        setStanding(c.standing);
        setError(null);
    }
    function clearImport() {
        setSourceScrimEventId(null);
    }
    async function onAdd(e) {
        e.preventDefault();
        if (!canSubmit)
            return;
        setSaving(true);
        setError(null);
        try {
            await orgApi.createGuildAchievement({
                name: name.trim(),
                date: date.trim(),
                standing: standing.trim(),
                ...(link.trim() ? { grandFinalLink: link.trim() } : {}),
                ...(pointsTable ? { pointsTable } : {}),
                ...(sourceScrimEventId
                    ? { sourceScrimEventId }
                    : {}),
            });
            setName('');
            setDate(todayIso());
            setStanding('');
            setLink('');
            setPointsTable(null);
            setSourceScrimEventId(null);
            await load();
        }
        catch (err) {
            setError(errorMessage(err, 'Could not add achievement'));
        }
        finally {
            setSaving(false);
        }
    }
    async function onDelete(item) {
        if (!window.confirm(`Remove “${item.name}” from achievements?`))
            return;
        setBusyId(item.id);
        setError(null);
        try {
            await orgApi.deleteGuildAchievement(item.id);
            await load();
        }
        catch (err) {
            setError(errorMessage(err, 'Could not remove achievement'));
        }
        finally {
            setBusyId(null);
        }
    }
    return (_jsxs("div", { className: "content", children: [_jsx("h1", { children: "Achievements" }), _jsx("p", { className: "muted", children: "Grand finals this guild played \u2014 standing and optional points-table screenshot. Only the org owner can add or remove entries. Import from Stats \u2192 Tournament when the last round is marked Qualified." }), error ? _jsx("p", { className: "error", children: error }) : null, !detail && !error ? _jsx(ListSkeleton, { rows: 5 }) : null, canManage && candidates.length > 0 ? (_jsxs("section", { className: "card", style: { marginBottom: 16 }, children: [_jsx("h2", { style: { fontSize: 15, margin: '0 0 8px' }, children: "Add from tournament wins" }), _jsx("p", { className: "muted", style: { marginTop: 0, fontSize: 13 }, children: "Select a finished tournament \u2014 fields fill in; tweak standing / points table, then Add." }), _jsx("div", { className: "list", children: candidates.map((c) => {
                            const selected = sourceScrimEventId === c.scrimEventId;
                            return (_jsxs("button", { type: "button", className: `list-row${selected ? ' is-active' : ''}`, style: {
                                    width: '100%',
                                    textAlign: 'left',
                                    cursor: 'pointer',
                                }, onClick: () => pickCandidate(c), children: [_jsxs("div", { style: { flex: 1, minWidth: 0 }, children: [_jsx("strong", { children: c.name }), _jsxs("span", { children: [formatAchievementDate(c.date), " \u00B7 Round ", c.roundNumber, " \u00B7", ' ', c.standing] })] }), _jsx("span", { className: "muted", children: selected ? 'Selected' : 'Use' })] }, c.scrimEventId));
                        }) })] })) : null, canManage ? (_jsxs("form", { onSubmit: onAdd, className: "card", style: { marginBottom: 16 }, children: [_jsx("h2", { style: { fontSize: 15, margin: '0 0 8px' }, children: sourceScrimEventId ? 'Confirm imported achievement' : 'Add achievement' }), sourceScrimEventId ? (_jsxs("p", { className: "muted", style: { fontSize: 13 }, children: ["Prefill from Stats tournament.", ' ', _jsx("button", { type: "button", className: "btn btn-ghost", style: { padding: '0 4px' }, onClick: clearImport, children: "Clear import" })] })) : null, _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "ach-name", children: "Tournament name" }), _jsx("input", { id: "ach-name", value: name, onChange: (e) => setName(e.target.value), required: true, minLength: 2 })] }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "ach-date", children: "Date" }), _jsx("input", { id: "ach-date", type: "date", value: date, onChange: (e) => setDate(e.target.value), required: true })] }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "ach-standing", children: "Standing" }), _jsx("input", { id: "ach-standing", value: standing, onChange: (e) => setStanding(e.target.value), placeholder: "e.g. 1st / Champion", required: true })] }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "ach-link", children: "Grand final link (optional)" }), _jsx("input", { id: "ach-link", type: "url", value: link, onChange: (e) => setLink(e.target.value), placeholder: "https://\u2026" })] }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "ach-table", children: "Points table image (optional)" }), _jsx("input", { id: "ach-table", type: "file", accept: "image/*", onChange: (e) => setPointsTable(e.target.files?.[0] ?? null) })] }), previewUrl ? (_jsx("img", { src: previewUrl, alt: "Points table preview", style: {
                            maxWidth: '100%',
                            maxHeight: 200,
                            borderRadius: 8,
                            marginBottom: 12,
                        } })) : null, _jsx("button", { className: "btn btn-primary", type: "submit", disabled: !canSubmit, children: saving ? 'Saving…' : 'Add' })] })) : null, _jsxs("div", { className: "list", children: [achievements.map((item) => {
                        const tableUrl = resolveMediaUrl(item.pointsTableUrl);
                        return (_jsxs("div", { className: "list-row", style: { cursor: 'default', alignItems: 'flex-start' }, children: [_jsxs("div", { style: { flex: 1, minWidth: 0 }, children: [_jsx("strong", { children: item.name }), _jsxs("span", { children: [formatAchievementDate(item.date), " \u00B7 ", item.standing] }), item.grandFinalLink ? (_jsx("span", { children: _jsx("a", { href: item.grandFinalLink, target: "_blank", rel: "noreferrer", children: "Grand final" }) })) : null, tableUrl ? (_jsx("img", { src: tableUrl, alt: `${item.name} points table`, style: {
                                                display: 'block',
                                                maxWidth: '100%',
                                                maxHeight: 220,
                                                marginTop: 8,
                                                borderRadius: 8,
                                            } })) : null] }), canManage ? (_jsx("button", { type: "button", className: "btn btn-ghost", disabled: busyId === item.id, onClick: () => void onDelete(item), children: "Remove" })) : null] }, item.id));
                    }), detail && achievements.length === 0 ? (_jsx("p", { className: "muted", children: "No grand finals logged yet." })) : null] })] }));
}
