import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { resolveMediaUrl } from '../../api/client';
import * as voiceApi from '../../api/voice';
import { useAuth } from '../../auth/AuthContext';
import { ListSkeleton } from '../../ui/ListSkeleton';
import { VoicePage } from './VoicePage';
/**
 * 1-on-1 voice — same SFU as Team/Guild. Peer list comes from
 * admin-granted canDirectVoice holders in the caller's guild.
 */
export function DirectVoicePage() {
    const { user } = useAuth();
    const navigate = useNavigate();
    const { peerId: routePeerId } = useParams();
    const [peers, setPeers] = useState(null);
    const [enabled, setEnabled] = useState(!!user?.canDirectVoice);
    const [needsGuild, setNeedsGuild] = useState(false);
    const [error, setError] = useState(null);
    const [active, setActive] = useState(null);
    const load = useCallback(async () => {
        setError(null);
        try {
            const res = await voiceApi.getDirectVoicePeers();
            setEnabled(res.enabled);
            setNeedsGuild(res.needsGuild);
            setPeers(res.peers);
            if (routePeerId) {
                const match = res.peers.find((p) => p.id === routePeerId);
                setActive(match ?? {
                    id: routePeerId,
                    name: 'Call',
                    avatarUrl: null,
                });
            }
            else {
                setActive(null);
            }
        }
        catch (err) {
            setPeers([]);
            const msg = err?.response?.data
                ?.message || 'Could not load contacts';
            setError(String(msg));
        }
    }, [routePeerId]);
    useEffect(() => {
        void load();
    }, [load]);
    if (routePeerId && active) {
        return (_jsxs(_Fragment, { children: [_jsx("div", { className: "voice-direct-bar page", children: _jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => navigate('/app/voice/direct'), children: "Back to contacts" }) }), _jsx(VoicePage, { room: "direct", peer: { id: active.id, name: active.name } })] }));
    }
    return (_jsxs("div", { className: "page", children: [_jsx("h1", { children: "1-on-1 Voice" }), _jsx("p", { className: "muted", children: "Pick someone in your guild who also has 1-on-1 voice." }), error ? _jsx("p", { className: "error", children: error }) : null, !peers ? (_jsx(ListSkeleton, { rows: 5 })) : !enabled ? (_jsx("p", { className: "muted", children: "1-on-1 voice is not enabled on your account. Ask a platform admin." })) : needsGuild ? (_jsxs("p", { className: "muted", children: ["Join a guild first \u2014 1-on-1 only works inside the same guild.", ' ', _jsx(Link, { to: "/guild", children: "Open guild" })] })) : peers.length === 0 ? (_jsx("p", { className: "muted", children: "Nobody else in your guild has 1-on-1 voice yet." })) : (_jsx("ul", { className: "voice-list", children: peers.map((p) => {
                    const src = resolveMediaUrl(p.avatarUrl);
                    return (_jsxs("li", { className: "voice-person", children: [src ? (_jsx("img", { className: "voice-avatar", src: src, alt: "" })) : (_jsx("span", { className: "voice-avatar voice-avatar-fallback", "aria-hidden": "true", children: (p.name.trim()[0] || '?').toUpperCase() })), _jsxs("div", { className: "voice-person-meta", children: [_jsx("span", { children: p.name }), _jsx("button", { type: "button", className: "btn btn-primary", onClick: () => navigate(`/app/voice/direct/${p.id}`), children: "Call" })] })] }, p.id));
                }) }))] }));
}
