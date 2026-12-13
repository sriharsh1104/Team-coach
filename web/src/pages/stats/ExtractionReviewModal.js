import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from 'react';
import { getMyOrg } from '../../api/org';
import { resolveMediaUrl } from '../../api/client';
import * as statsApi from '../../api/stats';
import { SesLoader } from '../../ui/SesLoader';
const POLL_MS = 3000;
function normalizeIgn(value) {
    return value
        .trim()
        .toLowerCase()
        .replace(/[~·•._\-\s]+/g, '')
        .replace(/[^a-z0-9]/g, '');
}
function matchMemberId(rawName, members) {
    const key = normalizeIgn(rawName);
    if (!key)
        return null;
    const byIgn = members.find((m) => m.inGameName && normalizeIgn(m.inGameName) === key);
    if (byIgn)
        return byIgn.userId;
    const byName = members.find((m) => normalizeIgn(m.name) === key);
    return byName?.userId ?? null;
}
export function ExtractionReviewModal({ extraction: initial, isReviewer, onClose, onDone, }) {
    const [extraction, setExtraction] = useState(initial);
    const [rows, setRows] = useState(initial.rows);
    const [members, setMembers] = useState([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const stillProcessing = extraction.status === 'QUEUED' || extraction.status === 'PROCESSING';
    useEffect(() => {
        if (!stillProcessing)
            return;
        const timer = setInterval(async () => {
            try {
                const latest = await statsApi.getExtraction(extraction.id);
                setExtraction(latest);
                if (latest.status === 'PENDING')
                    setRows(latest.rows);
            }
            catch {
                /* keep polling */
            }
        }, POLL_MS);
        return () => clearInterval(timer);
    }, [stillProcessing, extraction.id]);
    useEffect(() => {
        if (extraction.status !== 'PENDING')
            return;
        getMyOrg().then((org) => {
            setMembers(org.members);
            setRows((prev) => prev.map((row) => row.matchedUserId
                ? row
                : {
                    ...row,
                    matchedUserId: matchMemberId(row.rawName, org.members),
                }));
        });
    }, [extraction.status]);
    const teammateRows = useMemo(() => rows.filter((r) => r.matchedUserId), [rows]);
    const outsiderRows = useMemo(() => rows.filter((r) => !r.matchedUserId), [rows]);
    function updateRow(index, patch) {
        setRows((prev) => prev.map((r, i) => {
            if (i !== index)
                return r;
            const next = { ...r, ...patch };
            if (patch.rawName !== undefined && patch.matchedUserId === undefined) {
                next.matchedUserId = matchMemberId(patch.rawName, members);
            }
            return next;
        }));
    }
    async function onRetry() {
        setBusy(true);
        setError(null);
        try {
            const updated = await statsApi.retryExtraction(extraction.id);
            setExtraction(updated);
            setRows(updated.rows);
        }
        catch (err) {
            const msg = err
                ?.response?.data?.message;
            setError(typeof msg === 'string' ? msg : 'Could not retry OCR');
        }
        finally {
            setBusy(false);
        }
    }
    async function onDiscard() {
        setBusy(true);
        try {
            await statsApi.rejectExtraction(extraction.id);
            onDone();
            onClose();
        }
        catch {
            setError('Could not discard');
            setBusy(false);
        }
    }
    async function onConfirm(e) {
        e.preventDefault();
        if (!isReviewer)
            return;
        if (teammateRows.length === 0) {
            setError('Match at least one teammate IGN (set In-Game Name on Profile).');
            return;
        }
        setBusy(true);
        setError(null);
        try {
            await statsApi.updateExtractionRows(extraction.id, teammateRows);
            await statsApi.confirmExtraction(extraction.id);
            onDone();
            onClose();
        }
        catch (err) {
            const msg = err
                ?.response?.data?.message;
            setError(typeof msg === 'string' ? msg : 'Could not confirm stats');
            setBusy(false);
        }
    }
    const mediaSrc = resolveMediaUrl(extraction.mediaUrl);
    return (_jsxs("div", { className: "modal-backdrop", role: "presentation", onClick: onClose, children: [_jsxs("div", { className: "modal-card modal-card-wide", role: "dialog", "aria-modal": "true", "aria-labelledby": "ocr-review-title", onClick: (e) => e.stopPropagation(), children: [_jsxs("div", { className: "modal-header", children: [_jsx("h2", { id: "ocr-review-title", children: "Scoreboard review" }), _jsx("button", { type: "button", className: "btn btn-ghost modal-close", onClick: onClose, "aria-label": "Close", children: "\u00D7" })] }), _jsxs("form", { className: "modal-body", onSubmit: onConfirm, children: [_jsx("p", { className: "muted", style: { marginTop: 0, fontSize: 13 }, children: "Gemini Flash OCR \u00B7 match teammates, then confirm to update leaderboard" }), mediaSrc ? (_jsx("div", { className: "ocr-media", children: _jsx("img", { src: mediaSrc, alt: "Scoreboard screenshot" }) })) : null, stillProcessing ? (_jsxs("div", { className: "ocr-status", children: [_jsx("span", { className: "ocr-pulse", "aria-hidden": "true" }), "Reading scoreboard with Gemini Flash\u2026"] })) : null, extraction.status === 'FAILED' ? (_jsxs("div", { className: "ocr-status ocr-status-fail", children: ["Couldn't read this screenshot", extraction.failureReason
                                        ? ` — ${extraction.failureReason}`
                                        : ''] })) : null, extraction.status === 'PENDING' ? (_jsxs("div", { className: "ocr-rows", children: [rows.map((row, index) => (_jsxs("div", { className: "ocr-row-card", children: [_jsxs("div", { className: "ocr-row-top", children: [_jsx("input", { className: "ocr-name-input", value: row.rawName, onChange: (e) => updateRow(index, { rawName: e.target.value }), disabled: !isReviewer }), _jsx("span", { className: `ocr-match-pill${row.matchedUserId ? ' matched' : ''}`, children: row.matchedUserId
                                                            ? members.find((m) => m.userId === row.matchedUserId)
                                                                ?.name ?? 'Matched'
                                                            : 'No teammate' })] }), isReviewer && members.length > 0 ? (_jsx("div", { className: "ocr-member-chips", children: members.map((m) => (_jsx("button", { type: "button", className: `ocr-chip${row.matchedUserId === m.userId ? ' active' : ''}`, onClick: () => updateRow(index, {
                                                        matchedUserId: row.matchedUserId === m.userId
                                                            ? null
                                                            : m.userId,
                                                    }), children: m.inGameName || m.name }, m.userId))) })) : null, _jsx("div", { className: "ocr-stat-grid", children: [
                                                    ['kills', 'K'],
                                                    ['deaths', 'D'],
                                                    ['assists', 'A'],
                                                    ['damage', 'DMG'],
                                                ].map(([key, label]) => (_jsxs("label", { className: "ocr-stat", children: [_jsx("span", { children: label }), _jsx("input", { type: "number", min: 0, value: row[key], disabled: !isReviewer, onChange: (e) => updateRow(index, {
                                                                [key]: Math.max(0, Number(e.target.value) || 0),
                                                            }) })] }, key))) })] }, `${row.rawName}-${index}`))), outsiderRows.length > 0 ? (_jsxs("p", { className: "muted", style: { fontSize: 12 }, children: [outsiderRows.length, " non-team name(s) will be ignored on confirm."] })) : null] })) : null, error ? _jsx("p", { className: "error", children: error }) : null, _jsxs("div", { className: "modal-actions", children: [extraction.status === 'FAILED' ? (_jsxs(_Fragment, { children: [_jsx("button", { type: "button", className: "btn btn-ghost", style: { color: 'var(--danger)', marginRight: 'auto' }, disabled: busy, onClick: onDiscard, children: "Discard" }), _jsx("button", { type: "button", className: "btn btn-primary", disabled: busy, onClick: onRetry, children: "Retry OCR" })] })) : null, extraction.status === 'PENDING' && isReviewer ? (_jsxs(_Fragment, { children: [_jsx("button", { type: "button", className: "btn btn-ghost", style: { color: 'var(--danger)', marginRight: 'auto' }, disabled: busy, onClick: onDiscard, children: "Reject" }), _jsx("button", { type: "button", className: "btn btn-ghost", disabled: busy, onClick: onClose, children: "Later" }), _jsx("button", { className: "btn btn-primary modal-submit", type: "submit", disabled: busy, children: `Confirm (${teammateRows.length} teammate${teammateRows.length === 1 ? '' : 's'})` })] })) : null, (stillProcessing ||
                                        (extraction.status === 'PENDING' && !isReviewer)) && (_jsx("button", { type: "button", className: "btn btn-ghost", onClick: onClose, children: "Close" }))] })] })] }), busy ? _jsx(SesLoader, { label: "Saving extraction" }) : null] }));
}
