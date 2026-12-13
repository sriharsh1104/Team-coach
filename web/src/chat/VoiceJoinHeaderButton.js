import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { resolveMediaUrl } from '../api/client';
import * as voiceApi from '../api/voice';
function voiceLabel(room, count) {
    if (room === 'direct') {
        return count > 0
            ? `1-on-1 voice call, ${count} already in`
            : '1-on-1 voice call';
    }
    if (room === 'guild') {
        return count > 0
            ? `Join guild voice, ${count} already in`
            : 'Join guild voice';
    }
    return count > 0
        ? `Join team voice, ${count} already in`
        : 'Join team voice';
}
/**
 * Headset + live occupancy — same control as mobile chat header.
 */
export function VoiceJoinHeaderButton({ room, peerId, peerName }) {
    const navigate = useNavigate();
    const [occupancy, setOccupancy] = useState(null);
    useEffect(() => {
        if (room === 'direct' && !peerId) {
            setOccupancy(null);
            return;
        }
        let cancelled = false;
        const load = () => {
            void voiceApi
                .getVoiceOccupancy(room, peerId)
                .then((occ) => {
                if (!cancelled)
                    setOccupancy(occ);
            })
                .catch(() => {
                if (!cancelled)
                    setOccupancy(null);
            });
        };
        load();
        const id = window.setInterval(load, 10_000);
        return () => {
            cancelled = true;
            window.clearInterval(id);
        };
    }, [room, peerId]);
    const count = occupancy?.count ?? 0;
    const people = occupancy?.participants ?? [];
    function go() {
        void voiceApi.logVoiceJoin(room, 'click');
        if (room === 'guild') {
            navigate('/guild/voice');
            return;
        }
        if (room === 'direct' && peerId) {
            navigate(`/app/voice/direct/${peerId}`, {
                state: peerName ? { peerName } : undefined,
            });
            return;
        }
        navigate('/app/voice');
    }
    return (_jsxs("div", { className: "voice-join-header", children: [count > 0 ? (_jsx("div", { className: "voice-join-avatars", "aria-hidden": "true", children: people.slice(0, 3).map((p, i) => {
                    const src = resolveMediaUrl(p.avatarUrl);
                    const initial = (p.name[0] ?? '?').toUpperCase();
                    return (_jsx("span", { className: "voice-join-avatar", style: { marginLeft: i === 0 ? 0 : -8, zIndex: 3 - i }, children: src ? (_jsx("img", { src: src, alt: "" })) : (_jsx("span", { className: "voice-join-avatar-fallback", children: initial })) }, p.id));
                }) })) : null, _jsxs("button", { type: "button", className: `voice-join-btn${count > 0 ? ' is-live' : ''}`, onClick: go, "aria-label": voiceLabel(room, count), children: [_jsx(HeadsetIcon, { live: count > 0 }), count > 0 ? (_jsx("span", { className: "voice-join-badge", children: count > 9 ? '9+' : count })) : null] })] }));
}
function HeadsetIcon({ live }) {
    const stroke = live ? 'var(--link)' : 'currentColor';
    return (_jsxs("svg", { viewBox: "0 0 24 24", width: "22", height: "22", "aria-hidden": "true", fill: "none", stroke: stroke, strokeWidth: "1.8", strokeLinecap: "round", strokeLinejoin: "round", children: [_jsx("path", { d: "M4 14v-2a8 8 0 0 1 16 0v2" }), _jsx("path", { d: "M4 14v3a2 2 0 0 0 2 2h1v-7H6a2 2 0 0 0-2 2z" }), _jsx("path", { d: "M20 14v3a2 2 0 0 1-2 2h-1v-7h1a2 2 0 0 1 2 2z" })] }));
}
