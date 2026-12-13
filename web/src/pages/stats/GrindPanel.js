import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { uploadMediaFile } from '../../api/media';
import { CacheKeys, cacheFetch, cacheGet, cacheInvalidate, hasFreshEnough, } from '../../api/queryCache';
import * as statsApi from '../../api/stats';
import { SesLoader } from '../../ui/SesLoader';
import { ExtractionReviewModal } from './ExtractionReviewModal';
import { IconButton } from '../../ui/IconButton';
function pendingLabel(status, isReviewer) {
    if (status === 'QUEUED' || status === 'PROCESSING')
        return 'Processing…';
    if (status === 'PENDING' && !isReviewer)
        return 'Pending coach review';
    return 'Review';
}
export function GrindPanel({ mode, isReviewer, canUpload = true, }) {
    const inputRef = useRef(null);
    const cacheKey = CacheKeys.statsBundle(mode);
    const cached = cacheGet(cacheKey);
    const [leaderboard, setLeaderboard] = useState(() => cached?.board ?? []);
    const [history, setHistory] = useState(() => cached?.history ?? []);
    const [pending, setPending] = useState(() => cached?.pending ?? []);
    const [viewTab, setViewTab] = useState('board');
    const [uploading, setUploading] = useState(false);
    const [error, setError] = useState(null);
    const [notice, setNotice] = useState(null);
    const [reviewing, setReviewing] = useState(null);
    const [dragOver, setDragOver] = useState(false);
    const applyBundle = useCallback((bundle) => {
        setLeaderboard(bundle.board);
        setPending(bundle.pending);
        setHistory(bundle.history);
    }, []);
    const load = useCallback(async (opts) => {
        if (!opts?.force) {
            const hit = cacheGet(cacheKey);
            if (hit && hasFreshEnough(cacheKey)) {
                applyBundle(hit);
                return;
            }
            if (hit)
                applyBundle(hit);
        }
        const bundle = await cacheFetch(cacheKey, async () => {
            const data = await statsApi.getStatsBundle(mode);
            return {
                board: data.leaderboard,
                pending: data.extractions.filter((e) => ['QUEUED', 'PROCESSING', 'PENDING', 'FAILED'].includes(e.status)),
                history: data.history.entries,
            };
        }, { force: opts?.force });
        applyBundle(bundle);
    }, [applyBundle, cacheKey, mode]);
    useEffect(() => {
        setError(null);
        setNotice(null);
        load().catch(() => setError('Could not load stats'));
    }, [load]);
    // Soft-poll while OCR jobs are running
    useEffect(() => {
        const active = pending.some((e) => e.status === 'QUEUED' || e.status === 'PROCESSING');
        if (!active)
            return;
        const t = setInterval(() => {
            load({ force: true }).catch(() => undefined);
        }, 4000);
        return () => clearInterval(t);
    }, [pending, load]);
    async function processFiles(files) {
        const images = Array.from(files).filter((f) => f.type.startsWith('image/'));
        if (!images.length) {
            setError('Pick Free Fire scoreboard screenshots (images only)');
            return;
        }
        setUploading(true);
        setError(null);
        setNotice(null);
        try {
            const mediaPostIds = [];
            for (const file of images.slice(0, 10)) {
                const post = await uploadMediaFile(file, `${mode} grind scoreboard`);
                mediaPostIds.push(post.id);
            }
            const { created, skipped } = await statsApi.requestExtractions({
                mode: mode,
                mediaPostIds,
            });
            cacheInvalidate(cacheKey);
            await load({ force: true });
            const skippedNote = skipped.length > 0
                ? ` (${skipped.length} already had an extraction)`
                : '';
            setNotice(`${created.length} screenshot(s) queued for Gemini Flash OCR${skippedNote}.`);
            if (created[0])
                setReviewing(created[0]);
        }
        catch (err) {
            const msg = err
                ?.response?.data?.message;
            setError(typeof msg === 'string'
                ? msg
                : 'Could not queue OCR — try a clearer scoreboard shot.');
        }
        finally {
            setUploading(false);
            if (inputRef.current)
                inputRef.current.value = '';
        }
    }
    async function onRetry(id) {
        try {
            await statsApi.retryExtraction(id);
            await load();
        }
        catch {
            setError('Could not retry');
        }
    }
    async function onDiscard(id) {
        try {
            await statsApi.rejectExtraction(id);
            await load();
        }
        catch {
            setError('Could not discard');
        }
    }
    const label = mode === 'BR' ? 'Battle Royale' : 'Clash Squad';
    return (_jsxs("div", { className: "stats-grind", children: [canUpload ? (_jsxs("div", { className: `stats-dropzone${dragOver ? ' drag' : ''}${uploading ? ' busy' : ''}`, onDragOver: (e) => {
                    e.preventDefault();
                    setDragOver(true);
                }, onDragLeave: () => setDragOver(false), onDrop: (e) => {
                    e.preventDefault();
                    setDragOver(false);
                    if (e.dataTransfer.files?.length)
                        processFiles(e.dataTransfer.files);
                }, children: [_jsxs("div", { children: [_jsxs("strong", { children: ["Upload ", label, " scoreboard"] }), _jsx("p", { children: "Drop screenshots or browse \u2014 Gemini Flash reads K / A / DMG and queues teammate review" })] }), _jsxs("div", { className: "stats-dropzone-actions", children: [_jsx("input", { ref: inputRef, type: "file", accept: "image/*", multiple: true, hidden: true, onChange: (e) => {
                                    if (e.target.files?.length)
                                        processFiles(e.target.files);
                                } }), _jsx("button", { type: "button", className: "btn btn-primary", disabled: uploading, onClick: () => inputRef.current?.click(), children: "Choose screenshots" })] })] })) : null, uploading ? _jsx(SesLoader, { label: "Uploading screenshots" }) : null, error ? _jsx("p", { className: "error", children: error }) : null, notice ? _jsx("p", { className: "stats-notice", children: notice }) : null, pending.length > 0 ? (_jsxs("section", { className: "stats-section", children: [_jsx("h3", { children: "Pending review" }), _jsx("div", { className: "stats-pending-list", children: pending.map((extraction) => (_jsxs("div", { className: "stats-pending-row", children: [_jsxs("div", { children: [_jsx("strong", { children: extraction.status === 'FAILED'
                                                ? "Couldn't read screenshot"
                                                : `${(extraction.rows ?? []).length || '…'} player(s)` }), _jsxs("span", { className: "record-note", children: [new Date(extraction.createdAt).toLocaleString(), " \u00B7", ' ', extraction.status] })] }), _jsx("div", { className: "stats-pending-actions", children: extraction.status === 'FAILED' ? (_jsxs(_Fragment, { children: [_jsx(IconButton, { icon: "retry", label: "Retry", onClick: () => onRetry(extraction.id) }), _jsx(IconButton, { icon: "trash", label: "Discard", danger: true, onClick: () => onDiscard(extraction.id) })] })) : (_jsx("button", { type: "button", className: "btn btn-ghost", disabled: extraction.status !== 'PENDING' || !isReviewer, onClick: () => setReviewing(extraction), children: pendingLabel(extraction.status, isReviewer) })) })] }, extraction.id))) })] })) : null, _jsx("nav", { className: "stats-subtabs", "aria-label": "Grind view", role: "tablist", children: [
                    ['board', 'Leaderboard'],
                    ['days', 'Recent'],
                ].map(([id, text]) => (_jsx("button", { type: "button", role: "tab", "aria-selected": viewTab === id, className: `stats-subtab${viewTab === id ? ' active' : ''}`, onClick: () => setViewTab(id), children: text }, id))) }), viewTab === 'board' ? (_jsx("div", { className: "record-table-wrap", children: _jsxs("table", { className: "record-table points-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { className: "record-sno", children: "#" }), _jsx("th", { children: "Player" }), _jsx("th", { className: "points-col", children: "K" }), _jsx("th", { className: "points-col", children: "D" }), _jsx("th", { className: "points-col", children: "A" }), _jsx("th", { className: "points-col", children: "DMG" }), _jsx("th", { className: "points-col", children: "Matches" })] }) }), _jsxs("tbody", { children: [leaderboard.map((row, i) => (_jsxs("tr", { className: i < 3 ? `points-row-${i + 1}` : undefined, children: [_jsx("td", { className: "record-sno", children: i + 1 }), _jsx("td", { children: _jsx(Link, { to: `/app/stats/players/${row.userId}?mode=${mode}`, className: "member-name-link", children: _jsx("strong", { children: row.name }) }) }), _jsx("td", { className: "points-col", children: row.kills }), _jsx("td", { className: "points-col", children: row.deaths }), _jsx("td", { className: "points-col", children: row.assists }), _jsx("td", { className: "points-col", children: row.damage }), _jsx("td", { className: "points-col", children: row.matches })] }, row.userId))), leaderboard.length === 0 ? (_jsx("tr", { children: _jsxs("td", { colSpan: 7, className: "muted", children: ["No ", label, " stats yet \u2014 upload a scoreboard to start."] }) })) : null] })] }) })) : (_jsx("div", { className: "record-table-wrap", children: _jsxs("table", { className: "record-table", children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "When" }), _jsx("th", { children: "Player" }), _jsx("th", { className: "points-col", children: "K" }), _jsx("th", { className: "points-col", children: "D" }), _jsx("th", { className: "points-col", children: "A" }), _jsx("th", { className: "points-col", children: "DMG" })] }) }), _jsxs("tbody", { children: [history.map((entry) => (_jsxs("tr", { children: [_jsx("td", { children: new Date(entry.recordedAt).toLocaleString(undefined, {
                                                day: 'numeric',
                                                month: 'short',
                                                hour: '2-digit',
                                                minute: '2-digit',
                                            }) }), _jsx("td", { children: _jsx("strong", { children: entry.name }) }), _jsx("td", { className: "points-col", children: entry.kills }), _jsx("td", { className: "points-col", children: entry.deaths }), _jsx("td", { className: "points-col", children: entry.assists }), _jsx("td", { className: "points-col", children: entry.damage })] }, entry.id))), history.length === 0 ? (_jsx("tr", { children: _jsx("td", { colSpan: 6, className: "muted", children: "No recent entries." }) })) : null] })] }) })), reviewing ? (_jsx(ExtractionReviewModal, { extraction: reviewing, isReviewer: isReviewer, onClose: () => setReviewing(null), onDone: () => {
                    load().catch(() => undefined);
                } })) : null] }));
}
