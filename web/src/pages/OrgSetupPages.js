import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import * as orgApi from '../api/org';
import { useAuth } from '../auth/AuthContext';
import { extractInviteToken } from '../auth/invitePending';
import { SesLoader } from '../ui/SesLoader';
export function OrgChoicePage() {
    return (_jsx("div", { className: "auth-shell", children: _jsxs("div", { className: "auth-card", children: [_jsx("h1", { className: "brand", children: "Join your org" }), _jsx("p", { className: "auth-sub", children: "Create a new Sacred Esports workspace or join with an org code." }), _jsx(Link, { className: "btn btn-primary", to: "/org/create", style: { textDecoration: 'none' }, children: "Create org" }), _jsx("div", { style: { height: 10 } }), _jsx(Link, { className: "btn btn-ghost", to: "/org/join", style: { width: '100%', justifyContent: 'center' }, children: "Join with code" })] }) }));
}
export function CreateOrgPage() {
    const { setOrg, pendingOrgCreation, setPendingOrgCreation, refreshUser, } = useAuth();
    const navigate = useNavigate();
    const [name, setName] = useState('');
    const [freeFireGuildId, setFreeFireGuildId] = useState('');
    const [logoFile, setLogoFile] = useState(null);
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    async function onSubmit(e) {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
            const result = await orgApi.createOrg(name.trim(), {
                freeFireGuildId: freeFireGuildId.trim() || undefined,
            });
            if (orgApi.isOrgCreationPending(result)) {
                setPendingOrgCreation({
                    id: result.id,
                    name: result.name,
                    game: result.game,
                    freeFireGuildId: result.freeFireGuildId,
                    status: result.status,
                    createdAt: result.createdAt,
                });
                if (logoFile) {
                    try {
                        await orgApi.uploadPendingOrgLogo(logoFile);
                    }
                    catch {
                        /* request still pending without logo */
                    }
                }
                return;
            }
            setOrg({
                id: result.id,
                name: result.name,
                role: result.myRole,
                isOwner: result.isOwner,
            });
            if (logoFile) {
                try {
                    await orgApi.uploadOwnerDefaultLogo(logoFile);
                }
                catch {
                    /* org exists; owner can set photos in chat settings */
                }
            }
            navigate('/guild');
        }
        catch (err) {
            const msg = err
                ?.response?.data?.message;
            setError(Array.isArray(msg) ? msg.join(', ') : msg?.toString() || 'Create failed');
        }
        finally {
            setBusy(false);
        }
    }
    if (pendingOrgCreation) {
        return (_jsx("div", { className: "auth-shell", children: _jsxs("div", { className: "auth-card", children: [_jsx("h1", { className: "brand", children: "Request pending" }), _jsxs("p", { className: "auth-sub", children: ["\u201C", pendingOrgCreation.name, "\u201D was sent to a platform admin. If they approve, your org goes live. If they reject, this account will be banned."] }), _jsx("button", { type: "button", className: "btn btn-primary", disabled: busy, onClick: () => {
                            setBusy(true);
                            void refreshUser().finally(() => setBusy(false));
                        }, children: busy ? 'Checking…' : 'Check status' }), _jsx("p", { className: "auth-footer", children: _jsx(Link, { to: "/org", children: "Back" }) })] }) }));
    }
    return (_jsxs("div", { className: "auth-shell", children: [_jsxs("form", { className: "auth-card", onSubmit: onSubmit, children: [_jsx("h1", { className: "brand", children: "Create org" }), _jsx("p", { className: "auth-sub", children: "Submit for admin approval. Optional logo becomes the default for Team, Guild, and Organization chat \u2014 change each later in chat settings." }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "orgLogo", children: "Logo (optional)" }), _jsx("input", { id: "orgLogo", type: "file", accept: "image/*", onChange: (e) => setLogoFile(e.target.files?.[0] ?? null) })] }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "orgName", children: "Org name" }), _jsx("input", { id: "orgName", value: name, onChange: (e) => setName(e.target.value), required: true })] }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "ffGuildId", children: "Free Fire guild ID (optional)" }), _jsx("input", { id: "ffGuildId", inputMode: "numeric", pattern: "[0-9]*", value: freeFireGuildId, onChange: (e) => setFreeFireGuildId(e.target.value.replace(/\D/g, '')), placeholder: "e.g. 3015174327" })] }), error ? _jsx("p", { className: "error", children: error }) : null, _jsx("button", { className: "btn btn-primary", type: "submit", disabled: busy, children: "Request org" }), _jsx("p", { className: "auth-footer", children: _jsx(Link, { to: "/org", children: "Back" }) })] }), busy ? _jsx(SesLoader, { label: "Submitting request" }) : null] }));
}
export function JoinOrgPage() {
    const { setGuild, setOrg } = useAuth();
    const navigate = useNavigate();
    const [orgCode, setOrgCode] = useState('');
    const [error, setError] = useState(null);
    const [requestedOrgName, setRequestedOrgName] = useState(null);
    const [busy, setBusy] = useState(false);
    async function onSubmit(e) {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
            const trimmed = orgCode.trim();
            const token = extractInviteToken(trimmed);
            const looksLikeOrgCode = trimmed.length === 8 && !/[/:.]/.test(trimmed);
            const rosterSeat = /[?&]seat=roster(?:&|$)/.test(trimmed);
            if (rosterSeat) {
                const joined = await orgApi.joinOrg(looksLikeOrgCode
                    ? { rosterCode: trimmed.toUpperCase() }
                    : { referralToken: token || trimmed });
                setOrg({
                    id: joined.id,
                    name: joined.name,
                    role: joined.myRole,
                    isOwner: joined.isOwner,
                });
                setGuild({ id: joined.id, name: joined.name, role: 'MEMBER' });
                navigate('/app');
            }
            else if (looksLikeOrgCode) {
                try {
                    const joined = await orgApi.joinGuild({
                        orgCode: trimmed.toUpperCase(),
                    });
                    if (joined.status === 'ALREADY_MEMBER') {
                        setGuild({ id: joined.id, name: joined.name, role: joined.role });
                        navigate('/guild');
                    }
                    else {
                        setRequestedOrgName(joined.name);
                    }
                }
                catch (err) {
                    const status = err?.response
                        ?.status;
                    if (status !== 404)
                        throw err;
                    const joined = await orgApi.joinOrg({
                        rosterCode: trimmed.toUpperCase(),
                    });
                    setOrg({
                        id: joined.id,
                        name: joined.name,
                        role: joined.myRole,
                        isOwner: joined.isOwner,
                    });
                    setGuild({ id: joined.id, name: joined.name, role: 'MEMBER' });
                    navigate('/app');
                }
            }
            else {
                const joined = await orgApi.joinGuild({
                    referralToken: token || trimmed,
                });
                if (joined.status === 'ALREADY_MEMBER') {
                    setGuild({ id: joined.id, name: joined.name, role: joined.role });
                    navigate('/guild');
                }
                else {
                    setRequestedOrgName(joined.name);
                }
            }
        }
        catch (err) {
            const msg = err
                ?.response?.data?.message;
            setError(Array.isArray(msg) ? msg.join(', ') : msg?.toString() || 'Join failed');
        }
        finally {
            setBusy(false);
        }
    }
    if (requestedOrgName) {
        return (_jsx("div", { className: "auth-shell", children: _jsxs("div", { className: "auth-card", children: [_jsx("h1", { className: "brand", children: "Request sent" }), _jsxs("p", { children: ["Your request to join ", requestedOrgName, " is waiting on the owner to accept it. You'll be let in as soon as they do."] }), _jsx("p", { className: "auth-footer", children: _jsx(Link, { to: "/org", children: "Back" }) })] }) }));
    }
    return (_jsxs("div", { className: "auth-shell", children: [_jsxs("form", { className: "auth-card", onSubmit: onSubmit, children: [_jsx("h1", { className: "brand", children: "Join" }), _jsxs("div", { className: "field", children: [_jsx("label", { htmlFor: "code", children: "Guild / roster invite link or code" }), _jsx("input", { id: "code", value: orgCode, onChange: (e) => setOrgCode(e.target.value), placeholder: "8-char code or /join/\u2026 link", required: true })] }), error ? _jsx("p", { className: "error", children: error }) : null, _jsx("button", { className: "btn btn-primary", type: "submit", disabled: busy, children: "Join" }), _jsx("p", { className: "auth-footer", children: _jsx(Link, { to: "/org", children: "Back" }) })] }), busy ? _jsx(SesLoader, { label: "Joining" }) : null] }));
}
