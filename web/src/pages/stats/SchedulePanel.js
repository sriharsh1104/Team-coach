import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as scrimsApi from '../../api/scrims';
import { uploadMediaFile } from '../../api/media';
import { CacheKeys, cacheFetch, cacheGet, cacheInvalidate, cacheSet, hasFreshEnough, } from '../../api/queryCache';
import * as statsApi from '../../api/stats';
import { useAuth } from '../../auth/AuthContext';
import { AppDialog } from '../../ui/AppDialog';
import { ScheduleDateTimeField } from '../../ui/ScheduleDateTimeField';
import { SesLoader } from '../../ui/SesLoader';
import { ExtractionReviewModal } from './ExtractionReviewModal';
import { IconButton } from '../../ui/IconButton';
function lastRelevantDate(event) {
    const last = event.rounds[event.rounds.length - 1];
    return new Date(last ? last.scheduledAt : event.scheduledAt).getTime();
}
function isHistorical(event) {
    const last = event.rounds[event.rounds.length - 1];
    if (last?.result === 'ELIMINATED')
        return true;
    return lastRelevantDate(event) < Date.now();
}
const RESULT_OPTIONS = [
    { value: 'PENDING', label: 'Pending' },
    { value: 'QUALIFIED', label: 'Qualified' },
    { value: 'ELIMINATED', label: 'Eliminated' },
];
function pad(n) {
    return String(n).padStart(2, '0');
}
/** Local datetime-local value; default evening slot like mobile. */
function defaultEventLocal() {
    const d = new Date();
    if (d.getHours() < 12)
        d.setHours(18, 0, 0, 0);
    else {
        d.setMinutes(0, 0, 0);
    }
    return toLocalInput(d);
}
function toLocalInput(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function fromLocalInput(value) {
    const d = new Date(value);
    return d;
}
function formatWhen(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime()))
        return '—';
    return d.toLocaleString(undefined, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
    });
}
function emptyRounds() {
    return [
        {
            roundNumber: 1,
            scheduledAt: defaultEventLocal(),
            result: 'PENDING',
        },
    ];
}
function resultClass(result) {
    switch (result) {
        case 'QUALIFIED':
            return 'place-champ';
        case 'ELIMINATED':
            return 'place-dnf';
        default:
            return 'place-top';
    }
}
export function SchedulePanel({ eventType, canManage = true, }) {
    const { org } = useAuth();
    const isReviewer = org?.role === 'COACH' || org?.isOwner === true;
    const fileRef = useRef(null);
    const pendingUploadId = useRef(null);
    const [uploadForId, setUploadForId] = useState(null);
    const [reviewing, setReviewing] = useState(null);
    const tab = eventType;
    const [items, setItems] = useState([]);
    const [listError, setListError] = useState(null);
    const [busy, setBusy] = useState(false);
    const [modalOpen, setModalOpen] = useState(false);
    const [editing, setEditing] = useState(null);
    const [error, setError] = useState(null);
    const [type, setType] = useState('TOURNAMENT');
    const [title, setTitle] = useState('');
    const [platform, setPlatform] = useState('');
    const [notes, setNotes] = useState('');
    const [remind30, setRemind30] = useState(false);
    const [remind10, setRemind10] = useState(true);
    const [rounds, setRounds] = useState(emptyRounds);
    const [listView, setListView] = useState('upcoming');
    const [resultHistory, setResultHistory] = useState([]);
    const [extractions, setExtractions] = useState([]);
    const cacheKey = CacheKeys.scrimsList(tab ?? 'ALL');
    const historyKey = `${cacheKey}:history`;
    const reload = useCallback(async (opts) => {
        if (!opts?.force) {
            const cached = cacheGet(cacheKey);
            if (cached && hasFreshEnough(cacheKey)) {
                setItems(cached.events);
                setResultHistory(cached.history);
                setExtractions(cached.extractions);
                return;
            }
            if (cached) {
                setItems(cached.events);
                setResultHistory(cached.history);
                setExtractions(cached.extractions);
            }
        }
        // Shared across Scrim/Tournament tabs — one /scrims round-trip.
        const allEvents = await cacheFetch(CacheKeys.scrimsAll(), () => scrimsApi.listScrims(), { force: opts?.force });
        const filtered = tab
            ? allEvents.filter((e) => e.type === tab)
            : allEvents;
        const modes = tab
            ? [tab === 'TOURNAMENT' ? 'TOURNAMENT' : 'SCRIM']
            : ['SCRIM', 'TOURNAMENT'];
        const extractionLists = await Promise.all(modes.map((m) => statsApi.listExtractions(m).catch(() => [])));
        const extractionList = extractionLists.flat();
        let historyEntries = cacheGet(historyKey) ?? [];
        const histories = await Promise.all(modes.map((m) => statsApi
            .getModeHistory(m)
            .catch(() => ({ entries: [] }))));
        historyEntries = histories.flatMap((h) => h.entries);
        cacheSet(historyKey, historyEntries);
        cacheSet(cacheKey, {
            events: filtered,
            history: historyEntries,
            extractions: extractionList,
        });
        setItems(filtered);
        setResultHistory(historyEntries);
        setExtractions(extractionList);
    }, [cacheKey, historyKey, tab]);
    useEffect(() => {
        reload().catch(() => setListError('Could not load scrims / tournaments'));
    }, [reload]);
    const upcoming = useMemo(() => items
        .filter((e) => !isHistorical(e))
        .sort((a, b) => lastRelevantDate(a) - lastRelevantDate(b)), [items]);
    const past = useMemo(() => items
        .filter(isHistorical)
        .sort((a, b) => lastRelevantDate(b) - lastRelevantDate(a)), [items]);
    const listRows = listView === 'upcoming' ? upcoming : past;
    const resultSummary = useMemo(() => {
        const tally = (mode) => resultHistory
            .filter((entry) => entry.mode === mode)
            .reduce((acc, entry) => ({
            kills: acc.kills + entry.kills,
            assists: acc.assists + entry.assists,
            damage: acc.damage + entry.damage,
        }), { kills: 0, assists: 0, damage: 0 });
        return {
            tournamentsPlayed: items.filter((event) => event.type === 'TOURNAMENT' && isHistorical(event)).length,
            scrimsPlayed: items.filter((event) => event.type === 'SCRIM' && isHistorical(event)).length,
            tournament: tally('TOURNAMENT'),
            scrim: tally('SCRIM'),
        };
    }, [items, resultHistory]);
    const typeLabel = tab === 'TOURNAMENT' ? 'Tournament' : tab === 'SCRIM' ? 'Scrim' : 'match';
    function openCreate() {
        setEditing(null);
        setType('SCRIM');
        setTitle('');
        setPlatform('');
        setNotes('');
        setRemind30(false);
        setRemind10(true);
        setRounds(emptyRounds());
        setError(null);
        setModalOpen(true);
    }
    function openEdit(event) {
        setEditing(event);
        setType(event.type);
        setTitle(event.title);
        setPlatform(event.platform ?? '');
        setNotes(event.notes ?? '');
        setRemind30(event.remind30);
        setRemind10(event.remind10);
        const source = event.rounds?.length > 0
            ? event.rounds
            : [
                {
                    roundNumber: 1,
                    scheduledAt: event.scheduledAt,
                    result: 'PENDING',
                },
            ];
        setRounds(source.map((r) => ({
            roundNumber: r.roundNumber,
            scheduledAt: toLocalInput(new Date(r.scheduledAt)),
            result: r.result,
        })));
        setError(null);
        setModalOpen(true);
    }
    function closeModal() {
        if (busy)
            return;
        setModalOpen(false);
        setEditing(null);
        setError(null);
    }
    function updateRound(index, patch) {
        setRounds((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
    }
    function addRound() {
        setRounds((prev) => {
            const last = prev[prev.length - 1];
            const next = fromLocalInput(last?.scheduledAt ?? defaultEventLocal());
            next.setDate(next.getDate() + 1);
            return [
                ...prev,
                {
                    roundNumber: (last?.roundNumber ?? 0) + 1,
                    scheduledAt: toLocalInput(next),
                    result: 'PENDING',
                },
            ];
        });
    }
    function removeRound(index) {
        if (rounds.length <= 1)
            return;
        setRounds((prev) => prev
            .filter((_, i) => i !== index)
            .map((r, i) => ({ ...r, roundNumber: i + 1 })));
    }
    async function onSubmit(e) {
        e.preventDefault();
        if (!title.trim()) {
            setError('Title is required');
            return;
        }
        const parsed = rounds.map((r) => ({
            roundNumber: r.roundNumber,
            scheduledAt: fromLocalInput(r.scheduledAt),
            result: r.result,
        }));
        if (parsed.some((r) => Number.isNaN(r.scheduledAt.getTime()))) {
            setError('Check every round date / time');
            return;
        }
        const activeRounds = type === 'SCRIM'
            ? [{ ...parsed[0], result: 'PENDING' }]
            : parsed;
        setBusy(true);
        setError(null);
        try {
            const input = {
                type,
                title: title.trim(),
                scheduledAt: activeRounds[0].scheduledAt.toISOString(),
                platform: platform.trim() || undefined,
                notes: notes.trim() || undefined,
                remind30,
                remind10,
                rounds: activeRounds.map((r) => ({
                    roundNumber: r.roundNumber,
                    scheduledAt: r.scheduledAt.toISOString(),
                    result: r.result,
                })),
            };
            if (editing) {
                await scrimsApi.updateScrim(editing.id, input);
            }
            else {
                await scrimsApi.createScrim(input);
            }
            cacheInvalidate('scrims:');
            await reload({ force: true });
            setModalOpen(false);
            setEditing(null);
        }
        catch (err) {
            const msg = err
                ?.response?.data?.message;
            setError(Array.isArray(msg)
                ? msg.join(', ')
                : typeof msg === 'string'
                    ? msg
                    : 'Could not save. Try again.');
        }
        finally {
            setBusy(false);
        }
    }
    async function onDelete(event) {
        if (!window.confirm(`Remove "${event.title}"?`))
            return;
        setBusy(true);
        try {
            await scrimsApi.deleteScrim(event.id);
            cacheInvalidate('scrims:');
            await reload({ force: true });
            if (editing?.id === event.id) {
                setModalOpen(false);
                setEditing(null);
                setError(null);
            }
        }
        catch {
            setListError('Could not delete entry');
        }
        finally {
            setBusy(false);
        }
    }
    async function uploadResult(event, file) {
        setUploadForId(event.id);
        setListError(null);
        try {
            const post = await uploadMediaFile(file, `${event.type} result: ${event.title}`);
            const mode = event.type === 'TOURNAMENT' ? 'TOURNAMENT' : 'SCRIM';
            const { created } = await statsApi.requestExtractions({
                mode,
                mediaPostIds: [post.id],
                scrimEventId: event.id,
            });
            cacheInvalidate('scrims:');
            await reload({ force: true });
            if (created[0])
                setReviewing(created[0]);
        }
        catch (err) {
            const msg = err
                ?.response?.data?.message;
            setListError(typeof msg === 'string'
                ? msg
                : 'Could not run OCR — try a clearer scoreboard.');
        }
        finally {
            setUploadForId(null);
            if (fileRef.current)
                fileRef.current.value = '';
        }
    }
    return (_jsxs(_Fragment, { children: [_jsx("input", { ref: fileRef, type: "file", accept: "image/*", hidden: true, onChange: (e) => {
                    const file = e.target.files?.[0];
                    const id = pendingUploadId.current;
                    pendingUploadId.current = null;
                    if (file && id) {
                        const event = items.find((x) => x.id === id);
                        if (event)
                            void uploadResult(event, file);
                    }
                    else {
                        setUploadForId(null);
                    }
                } }), listError ? _jsx("p", { className: "error", children: listError }) : null, _jsxs("div", { className: "panel stats-schedule-panel", children: [_jsxs("div", { className: "records-panel-head", children: [_jsxs("h3", { style: { margin: 0 }, children: [tab ? `${typeLabel} schedule` : 'Schedule', _jsxs("span", { className: "muted", style: { marginLeft: 8, fontWeight: 500 }, children: ["(", items.length, ")"] })] }), canManage ? (_jsxs("button", { type: "button", className: "btn btn-primary topbar-add-btn", onClick: openCreate, children: ["+ ", tab ? `Add ${typeLabel}` : 'Add schedule'] })) : null] }), _jsx("p", { className: "muted", style: { margin: '8px 0 0', fontSize: 13 }, children: canManage
                            ? tab
                                ? `Add ${typeLabel.toLowerCase()} date/time, then upload that match's scoreboard.`
                                : 'Pick Scrim or Tournament, add the date, then upload that match’s scoreboard when the result is in.'
                            : 'Scrim and tournament schedule is visible to everyone. Only the IGL (or coach/owner) can add entries or upload results.' }), _jsxs("div", { className: "sched-summary", "aria-label": "Results", children: [_jsxs("div", { className: "sched-summary-card", children: [_jsx("span", { children: "Tournaments played" }), _jsx("strong", { children: resultSummary.tournamentsPlayed })] }), _jsxs("div", { className: "sched-summary-card", children: [_jsx("span", { children: "Scrims played" }), _jsx("strong", { children: resultSummary.scrimsPlayed })] }), _jsxs("div", { className: "sched-summary-card", children: [_jsx("span", { children: "Tournament results" }), _jsxs("strong", { children: [resultSummary.tournament.kills, _jsx("small", { children: "K" })] }), _jsxs("em", { children: [resultSummary.tournament.assists, "A \u00B7 ", resultSummary.tournament.damage, " DMG"] })] }), _jsxs("div", { className: "sched-summary-card", children: [_jsx("span", { children: "Scrim results" }), _jsxs("strong", { children: [resultSummary.scrim.kills, _jsx("small", { children: "K" })] }), _jsxs("em", { children: [resultSummary.scrim.assists, "A \u00B7 ", resultSummary.scrim.damage, " DMG"] })] })] }), _jsxs("div", { className: "sched-view-row", children: [_jsx("h4", { children: listView === 'upcoming' ? 'Upcoming' : 'Past' }), _jsxs("label", { className: "sched-view-label", htmlFor: "schedule-view", children: ["Show", _jsxs("select", { id: "schedule-view", name: "scheduleView", className: "brand-select", value: listView, onChange: (e) => setListView(e.target.value), children: [_jsx("option", { value: "upcoming", children: "Upcoming" }), _jsx("option", { value: "past", children: "Past" })] })] })] }), _jsx("div", { className: "record-table-wrap", children: _jsxs("table", { className: "record-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: "record-sno", children: "#" }), _jsx("th", { children: "Title" }), _jsx("th", { children: "When" }), _jsx("th", { children: "Status" }), _jsx("th", { children: "Platform" }), _jsx("th", { children: "By" }), _jsx("th", { children: "Actions" })] }) }), _jsxs("tbody", { children: [listRows.map((event, index) => {
                                            const lastRound = event.rounds?.[event.rounds.length - 1] ?? null;
                                            const when = lastRound?.scheduledAt ?? event.scheduledAt;
                                            const status = event.type === 'TOURNAMENT' && lastRound
                                                ? lastRound.result
                                                : 'PENDING';
                                            const linked = extractions.find((ex) => ex.scrimEventId === event.id &&
                                                (ex.status === 'CONFIRMED' || ex.status === 'PENDING'));
                                            return (_jsxs("tr", { children: [_jsx("td", { className: "record-sno", children: index + 1 }), _jsxs("td", { children: [_jsx("strong", { children: event.title }), _jsx("span", { className: "record-note", children: event.type === 'TOURNAMENT' ? 'Tournament' : 'Scrim' }), event.type === 'TOURNAMENT' && event.rounds?.length ? (_jsxs("span", { className: "record-note", children: [event.rounds.length, " round", event.rounds.length === 1 ? '' : 's'] })) : null, linked ? (_jsxs("span", { className: "record-note", children: ["Result saved", linked.status === 'PENDING'
                                                                        ? ' · review pending'
                                                                        : ''] })) : null] }), _jsx("td", { children: formatWhen(when) }), _jsx("td", { children: _jsx("span", { className: `place-pill ${resultClass(status)}`, children: status === 'PENDING'
                                                                ? 'Pending'
                                                                : status === 'QUALIFIED'
                                                                    ? 'Qualified'
                                                                    : 'Eliminated' }) }), _jsx("td", { children: _jsx("span", { className: "record-note", children: event.platform?.trim() || '—' }) }), _jsx("td", { children: _jsx("span", { className: "record-note", children: event.createdByName }) }), _jsx("td", { children: _jsxs("div", { style: { display: 'flex', gap: 6, flexWrap: 'wrap' }, children: [canManage ? (_jsx(IconButton, { icon: "upload", label: "Upload result", disabled: uploadForId === event.id, onClick: () => {
                                                                        pendingUploadId.current = event.id;
                                                                        setUploadForId(event.id);
                                                                        fileRef.current?.click();
                                                                    } })) : null, _jsx(IconButton, { icon: "edit", label: "Edit", onClick: () => openEdit(event) }), _jsx(IconButton, { icon: "trash", label: "Delete", danger: true, onClick: () => onDelete(event), disabled: busy })] }) })] }, event.id));
                                        }), listRows.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 7, className: "muted", children: listView === 'upcoming'
                                                    ? tab
                                                        ? `No upcoming ${typeLabel.toLowerCase()}s. Tap Add ${typeLabel}.`
                                                        : 'No upcoming matches. Tap Add schedule.'
                                                    : tab
                                                        ? `No past ${typeLabel.toLowerCase()}s yet.`
                                                        : 'No past matches yet.' }) })) : null] })] }) })] }), reviewing ? (_jsx(ExtractionReviewModal, { extraction: reviewing, isReviewer: isReviewer, onClose: () => setReviewing(null), onDone: () => undefined })) : null, _jsx(AppDialog, { open: modalOpen, onClose: closeModal, title: editing ? 'Edit entry' : 'Add Scrim / Tournament', wide: true, children: _jsxs("form", { className: "sched-form", onSubmit: onSubmit, children: [_jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "scrim-type", children: "Type" }), _jsxs("select", { id: "scrim-type", name: "type", className: "brand-select", value: type, onChange: (e) => {
                                        const next = e.target.value;
                                        setType(next);
                                        if (next === 'SCRIM') {
                                            setRounds((prev) => [{ ...prev[0], result: 'PENDING' }]);
                                        }
                                    }, children: [_jsx("option", { value: "SCRIM", children: "Scrim" }), _jsx("option", { value: "TOURNAMENT", children: "Tournament" })] })] }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "scrim-title", children: "Title" }), _jsx("input", { id: "scrim-title", name: "title", value: title, onChange: (e) => setTitle(e.target.value), placeholder: type === 'TOURNAMENT'
                                        ? 'e.g. FFWS Qualifier Day 1'
                                        : 'e.g. Practice vs Team Beta', required: true, autoFocus: true })] }), _jsxs("fieldset", { className: "sched-fieldset", children: [_jsx("legend", { children: "Team reminders" }), _jsxs("label", { className: "sched-check", children: [_jsx("input", { type: "checkbox", name: "remind30", checked: remind30, onChange: (e) => setRemind30(e.target.checked) }), "30 minutes before (optional)"] }), _jsxs("label", { className: "sched-check", children: [_jsx("input", { type: "checkbox", name: "remind10", checked: remind10, onChange: (e) => setRemind10(e.target.checked) }), "15 minutes before (default)"] })] }), type === 'SCRIM' ? (_jsx(ScheduleDateTimeField, { id: "scrim-when", label: "Match date & time", value: rounds[0]?.scheduledAt ?? defaultEventLocal(), onChange: (scheduledAt) => updateRound(0, { scheduledAt }) })) : (_jsxs("div", { className: "field", children: [_jsx("span", { className: "field-label", children: "Rounds" }), _jsx("p", { className: "muted", style: { margin: '0 0 10px', fontSize: 13 }, children: "Add rounds as you qualify. Set the next round date after each qualify." }), _jsx("div", { className: "scrim-rounds", children: rounds.map((round, index) => (_jsxs("div", { className: "scrim-round-card", children: [_jsxs("div", { className: "scrim-round-head", children: [_jsxs("strong", { children: ["Round ", round.roundNumber] }), rounds.length > 1 ? (_jsx(IconButton, { icon: "trash", label: "Remove", danger: true, onClick: () => removeRound(index) })) : null] }), _jsx(ScheduleDateTimeField, { id: `round-when-${index}`, label: `Round ${round.roundNumber} date & time`, value: round.scheduledAt, onChange: (scheduledAt) => updateRound(index, { scheduledAt }) }), _jsx("div", { className: "sched-segment", role: "group", "aria-label": `Round ${round.roundNumber} result`, children: RESULT_OPTIONS.map((opt) => (_jsx("button", { type: "button", className: round.result === opt.value ? 'is-active' : undefined, "aria-pressed": round.result === opt.value, onClick: () => {
                                                        updateRound(index, { result: opt.value });
                                                        if (opt.value === 'QUALIFIED' &&
                                                            index === rounds.length - 1) {
                                                            addRound();
                                                        }
                                                    }, children: opt.label }, opt.value))) })] }, `round-${round.roundNumber}-${index}`))) }), rounds[rounds.length - 1]?.result === 'QUALIFIED' ? (_jsx(IconButton, { icon: "plus", label: "Add round", className: "icon-btn-inline", onClick: addRound })) : null] })), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "scrim-platform", children: "Platform / link" }), _jsx("input", { id: "scrim-platform", value: platform, onChange: (e) => setPlatform(e.target.value), placeholder: "Discord invite, lobby ID\u2026" })] }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "scrim-notes", children: "Notes" }), _jsx("textarea", { id: "scrim-notes", value: notes, onChange: (e) => setNotes(e.target.value), rows: 3, placeholder: "Drop plan, roster, custom room\u2026" })] }), error ? _jsx("p", { className: "error", children: error }) : null, _jsxs("div", { className: "modal-actions", children: [editing ? (_jsx("button", { type: "button", className: "btn btn-ghost", style: { color: 'var(--danger)', marginRight: 'auto' }, disabled: busy, onClick: () => onDelete(editing), children: "Delete" })) : null, _jsx("button", { type: "button", className: "btn btn-ghost", onClick: closeModal, disabled: busy, children: "Cancel" }), _jsx("button", { className: "btn btn-primary modal-submit", type: "submit", disabled: busy, children: editing
                                        ? 'Save changes'
                                        : `Add ${type === 'TOURNAMENT' ? 'Tournament' : 'Scrim'}` })] })] }) }), busy ? _jsx(SesLoader, { label: "Saving event" }) : null, uploadForId ? _jsx(SesLoader, { label: "Running OCR" }) : null] }));
}
