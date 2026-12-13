import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { resolveMediaUrl } from '../../api/client';
import { useGameVoice } from '../../games/useGameVoice';
/**
 * Compact voice strip for a live Games room — players and spectators alike.
 * Only mounts the SFU session while `status === 'playing'`; unmount leaves.
 */
export function GameVoiceBar({ roomId, status }) {
    if (status !== 'playing')
        return null;
    return _jsx(GameVoiceBarLive, { roomId: roomId });
}
function GameVoiceBarLive({ roomId }) {
    const { status, participants, isMuted, toggleMute, autoJoin, setAutoJoinValue, join, leave, } = useGameVoice(roomId);
    const idle = status === 'idle' || status === 'error';
    if (idle) {
        return (_jsxs("div", { className: "game-voice-bar", role: "group", "aria-label": "Game voice", children: [_jsx("button", { type: "button", className: "game-voice-bar-join", onClick: () => void join(), children: "Join game voice" }), _jsxs("label", { className: "game-voice-bar-auto", children: [_jsx("span", { children: "Auto-join" }), _jsx("input", { type: "checkbox", ...{ switch: true }, checked: autoJoin, onChange: (e) => setAutoJoinValue(e.target.checked), "aria-label": "Auto-join game voice when a match starts" })] })] }));
    }
    const speaking = new Set(participants.filter((p) => p.isSpeaking).map((p) => p.id));
    return (_jsxs("div", { className: "game-voice-bar", role: "group", "aria-label": "Game voice", children: [_jsxs("div", { className: "game-voice-bar-participants", children: [participants.slice(0, 5).map((p, i) => {
                        const src = resolveMediaUrl(p.avatarUrl);
                        return (_jsx("span", { className: `game-voice-bar-avatar${speaking.has(p.id) ? ' is-speaking' : ''}`, style: { zIndex: 5 - i }, title: p.name, children: src ? (_jsx("img", { src: src, alt: "" })) : (_jsx("span", { "aria-hidden": "true", children: (p.name[0] ?? '?').toUpperCase() })) }, p.id));
                    }), _jsx("span", { className: "game-voice-bar-status", children: status === 'connecting'
                            ? 'Connecting…'
                            : `${participants.length} in voice` })] }), _jsxs("div", { className: "game-voice-bar-actions", children: [_jsx("button", { type: "button", className: `game-voice-bar-icon${isMuted ? ' is-danger' : ''}`, onClick: toggleMute, "aria-label": "Mute microphone", "aria-pressed": isMuted, title: "Mute", children: "Mute" }), _jsx("button", { type: "button", className: "game-voice-bar-icon is-danger", onClick: leave, "aria-label": "Leave game voice", title: "Leave", children: "Leave" })] })] }));
}
