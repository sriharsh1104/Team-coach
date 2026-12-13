import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useRef, useState, } from 'react';
import { Link } from 'react-router-dom';
import * as orgApi from '../api/org';
import { useAuth } from '../auth/AuthContext';
function errorMessage(err, fallback) {
    const msg = err
        ?.response?.data?.message;
    return Array.isArray(msg) ? msg.join(', ') : msg?.toString() || fallback;
}
/** Owner-only org settings — mirrors mobile OrgSettingsScreen. */
export function OrgSettingsPage() {
    const { org, refreshOrg } = useAuth();
    const [detail, setDetail] = useState(null);
    const [ffDraft, setFfDraft] = useState('');
    const [ffSaving, setFfSaving] = useState(false);
    const [historyBusy, setHistoryBusy] = useState(false);
    const [error, setError] = useState(null);
    const [notice, setNotice] = useState(null);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [ownerSearch, setOwnerSearch] = useState('');
    const [transferBusy, setTransferBusy] = useState(false);
    const transferDialogRef = useRef(null);
    const load = useCallback(async () => {
        try {
            const next = await orgApi.getMyOrg();
            setDetail(next);
            setFfDraft(next.freeFireGuildId ?? '');
            setError(null);
        }
        catch (err) {
            setError(errorMessage(err, 'Could not load org settings'));
        }
    }, []);
    useEffect(() => {
        void load();
    }, [load]);
    useEffect(() => {
        const dialog = transferDialogRef.current;
        if (!dialog)
            return;
        if (pickerOpen) {
            if (!dialog.open)
                dialog.showModal();
        }
        else if (dialog.open) {
            dialog.close();
        }
    }, [pickerOpen]);
    const transferCandidates = useMemo(() => (detail?.members ?? []).filter((m) => !m.isOwner), [detail]);
    const filteredCandidates = useMemo(() => {
        const q = ownerSearch.trim().toLowerCase();
        if (!q)
            return transferCandidates;
        return transferCandidates.filter((m) => m.name.toLowerCase().includes(q) ||
            (m.inGameName ?? '').toLowerCase().includes(q));
    }, [transferCandidates, ownerSearch]);
    if (org && !org.isOwner) {
        return (_jsxs("div", { className: "content org-settings-page", children: [_jsx("h1", { children: "Org Settings" }), _jsx("p", { className: "muted", children: "Only the org owner can change these settings." })] }));
    }
    async function onSaveFf(e) {
        e.preventDefault();
        setFfSaving(true);
        setError(null);
        setNotice(null);
        try {
            const res = await orgApi.setFreeFireGuildId(ffDraft.trim() || null);
            setDetail((prev) => prev ? { ...prev, freeFireGuildId: res.freeFireGuildId } : prev);
            setFfDraft(res.freeFireGuildId ?? '');
            setNotice(res.freeFireGuildId
                ? 'Free Fire guild ID saved'
                : 'Free Fire guild ID cleared');
        }
        catch (err) {
            setError(errorMessage(err, 'Could not save Free Fire guild ID'));
        }
        finally {
            setFfSaving(false);
        }
    }
    async function onToggleHistory(next) {
        if (!detail || historyBusy)
            return;
        setHistoryBusy(true);
        setError(null);
        setDetail((prev) => prev ? { ...prev, historyVisibleToNewMembers: next } : prev);
        try {
            const res = await orgApi.updateOrgSettings(next);
            setDetail((prev) => prev
                ? {
                    ...prev,
                    historyVisibleToNewMembers: res.historyVisibleToNewMembers,
                }
                : prev);
            setNotice(res.historyVisibleToNewMembers
                ? 'New members can now see full chat history'
                : 'New members only see chat from when they join');
        }
        catch (err) {
            setDetail((prev) => prev ? { ...prev, historyVisibleToNewMembers: !next } : prev);
            setError(errorMessage(err, 'Could not update chat history setting'));
        }
        finally {
            setHistoryBusy(false);
        }
    }
    async function onPickOwner(member) {
        if (!window.confirm(`Transfer ownership to ${member.name}? You will no longer be the owner.`)) {
            return;
        }
        setTransferBusy(true);
        setError(null);
        setNotice(null);
        try {
            await orgApi.transferOwnership(member.userId);
            setPickerOpen(false);
            setOwnerSearch('');
            setNotice(`${member.name} is now the owner`);
            await refreshOrg();
            await load();
        }
        catch (err) {
            setError(errorMessage(err, 'Could not transfer ownership'));
        }
        finally {
            setTransferBusy(false);
        }
    }
    return (_jsxs("div", { className: "content org-settings-page", children: [_jsx("h1", { children: "Org Settings" }), _jsx("p", { className: "muted", children: "Owner controls for your org \u2014 chat history, Free Fire guild ID, links, and ownership transfer." }), error ? _jsx("p", { className: "error", children: error }) : null, notice ? _jsx("p", { className: "muted", children: notice }) : null, _jsxs("div", { className: "org-settings-grid", children: [detail ? (_jsxs("section", { className: "card org-settings-card", children: [_jsx("h2", { children: "Chat History For New Members" }), _jsx("p", { className: "muted", children: "Let a new member see Team Chat messages from before they joined." }), _jsxs("label", { className: "org-settings-switch", children: [_jsx("input", { type: "checkbox", role: "switch", checked: detail.historyVisibleToNewMembers, disabled: historyBusy, "aria-label": "Chat history for new members", onChange: (e) => void onToggleHistory(e.target.checked) }), _jsx("span", { children: detail.historyVisibleToNewMembers
                                            ? 'On — full history visible'
                                            : 'Off — only messages after they join' })] })] })) : null, _jsxs("section", { className: "card org-settings-card", children: [_jsx("h2", { children: "Org Links" }), _jsx("p", { className: "muted", children: "Public contact links for this org. Members can view them; only you can edit." }), _jsx(Link, { className: "btn btn-primary", to: "/social", children: "Manage Org Links" })] }), detail ? (_jsxs("form", { onSubmit: onSaveFf, className: "card org-settings-card", children: [_jsx("h2", { children: "Free Fire Guild ID" }), _jsx("p", { className: "muted", children: "In-game guild number teammates can search in Free Fire. Shown with a copy button on the Guild page." }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "ff-guild", children: "Guild ID" }), _jsx("input", { id: "ff-guild", inputMode: "numeric", pattern: "[0-9]*", value: ffDraft, onChange: (e) => setFfDraft(e.target.value.replace(/\D/g, '')), placeholder: "e.g. 3015174327", autoCorrect: "off", autoCapitalize: "none", spellCheck: false })] }), _jsx("button", { className: "btn btn-primary", type: "submit", disabled: ffSaving || ffDraft === (detail.freeFireGuildId ?? ''), children: ffSaving ? 'Saving…' : 'Save Guild ID' })] })) : null, _jsxs("section", { className: "card org-settings-card", children: [_jsx("h2", { children: "Transfer Ownership" }), _jsx("p", { className: "muted", children: "Pass ownership to another roster member. You will lose owner controls." }), _jsx("button", { type: "button", className: "btn btn-primary", disabled: transferCandidates.length === 0 || transferBusy, onClick: () => {
                                    setOwnerSearch('');
                                    setPickerOpen(true);
                                }, children: "Choose New Owner" }), transferCandidates.length === 0 ? (_jsx("p", { className: "muted", style: { marginTop: 10 }, children: "No other roster members yet \u2014 add someone before transferring." })) : null] })] }), _jsxs("dialog", { ref: transferDialogRef, className: "org-transfer-dialog", closedby: "any", "aria-labelledby": "org-transfer-title", onClose: () => {
                    setPickerOpen(false);
                    setOwnerSearch('');
                }, children: [_jsx("h1", { id: "org-transfer-title", children: "Choose New Owner" }), _jsx("input", { type: "search", className: "org-transfer-search", value: ownerSearch, onChange: (e) => setOwnerSearch(e.target.value), placeholder: "Search roster\u2026", "aria-label": "Search roster members", autoCorrect: "off", autoCapitalize: "none", spellCheck: false }), _jsxs("div", { className: "org-transfer-list", role: "listbox", children: [filteredCandidates.map((m) => (_jsxs("button", { type: "button", role: "option", className: "org-transfer-row", disabled: transferBusy, onClick: () => void onPickOwner(m), children: [_jsx("strong", { children: m.name }), _jsx("span", { children: m.inGameName ? `@${m.inGameName}` : m.role ?? 'Roster member' })] }, m.userId))), filteredCandidates.length === 0 ? (_jsx("p", { className: "muted", children: "No matching members." })) : null] }), _jsx("form", { method: "dialog", children: _jsx("button", { type: "submit", className: "btn btn-ghost", children: "Cancel" }) })] })] }));
}
