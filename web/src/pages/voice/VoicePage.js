import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { TOKEN_STORAGE_KEY, resolveMediaUrl } from '../../api/client';
import * as voiceApi from '../../api/voice';
import { useAuth } from '../../auth/AuthContext';
import { useSelfHostedVoiceChannel } from '../../voice/useSelfHostedVoiceChannel';
import { SesLoader } from '../../ui/SesLoader';
/** Team / guild / direct voice over the self-hosted mediasoup SFU. */
export function VoicePage({ room, peer }) {
    const { org, guild, user } = useAuth();
    const token = useMemo(() => localStorage.getItem(TOKEN_STORAGE_KEY) || '', []);
    const [configError, setConfigError] = useState(null);
    const [modeReady, setModeReady] = useState(false);
    const [occupancy, setOccupancy] = useState(null);
    const musicInputRef = useRef(null);
    const title = room === 'guild'
        ? 'Guild Voice'
        : room === 'direct'
            ? peer?.name
                ? `Call · ${peer.name}`
                : '1-on-1 Voice'
            : 'Team Voice';
    const canUse = room === 'guild'
        ? Boolean(guild || org)
        : room === 'direct'
            ? Boolean(peer?.id && user?.canDirectVoice)
            : Boolean(org);
    const controller = useSelfHostedVoiceChannel(token, room, user?.id, peer?.id);
    useEffect(() => {
        if (!canUse || !token)
            return;
        if (room === 'direct' && !peer?.id)
            return;
        let cancelled = false;
        void (async () => {
            try {
                const cfg = await voiceApi.getVoiceConfig(room, peer?.id);
                if (cancelled)
                    return;
                if (cfg.mode !== 'self') {
                    setConfigError('This server uses hosted LiveKit voice. Desktop/web needs self-hosted mediasoup.');
                    return;
                }
                setModeReady(true);
                const occ = await voiceApi
                    .getVoiceOccupancy(room, peer?.id)
                    .catch(() => null);
                if (!cancelled)
                    setOccupancy(occ);
            }
            catch (err) {
                if (cancelled)
                    return;
                const msg = err?.response
                    ?.data?.message || 'Could not load voice config';
                setConfigError(String(msg));
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [canUse, room, token, peer?.id]);
    // Kick + ban are org-owner only (the server enforces it too); not for 1-on-1.
    const isOwner = Boolean(org?.isOwner) && room !== 'direct';
    const banRoom = room === 'guild' ? 'guild' : 'team';
    const [bans, setBans] = useState([]);
    const [banTarget, setBanTarget] = useState(null);
    const [banBusy, setBanBusy] = useState(false);
    const [banError, setBanError] = useState(null);
    const banDialogRef = useRef(null);
    const refreshBans = useCallback(async () => {
        if (!isOwner)
            return;
        try {
            setBans(await voiceApi.getVoiceBans(banRoom));
        }
        catch {
            // list is a convenience — ban/unban errors surface on their own actions
        }
    }, [isOwner, banRoom]);
    useEffect(() => {
        if (!modeReady)
            return;
        void refreshBans();
    }, [modeReady, refreshBans]);
    // Native modal: the browser handles focus, inert page and Esc.
    useEffect(() => {
        const dialog = banDialogRef.current;
        if (!dialog)
            return;
        if (banTarget) {
            setBanError(null);
            if (!dialog.open)
                dialog.showModal();
        }
        else if (dialog.open) {
            dialog.close();
        }
    }, [banTarget]);
    const confirmBan = async () => {
        if (!banTarget || banBusy)
            return;
        setBanBusy(true);
        setBanError(null);
        try {
            await voiceApi.banVoiceUser(banRoom, banTarget.id);
            setBanTarget(null);
            void refreshBans();
            void voiceApi
                .getVoiceOccupancy(room, peer?.id)
                .then(setOccupancy)
                .catch(() => undefined);
        }
        catch (err) {
            setBanError(err?.response?.data
                ?.message || 'Could not ban this person');
        }
        finally {
            setBanBusy(false);
        }
    };
    const unban = async (userId) => {
        try {
            await voiceApi.unbanVoiceUser(banRoom, userId);
        }
        finally {
            void refreshBans();
        }
    };
    useEffect(() => {
        if (controller.status !== 'idle')
            return;
        if (!modeReady)
            return;
        const id = setInterval(() => {
            void voiceApi
                .getVoiceOccupancy(room, peer?.id)
                .then(setOccupancy)
                .catch(() => undefined);
        }, 8_000);
        return () => clearInterval(id);
    }, [controller.status, modeReady, room, peer?.id]);
    if (!canUse) {
        return (_jsxs("div", { className: "page", children: [_jsx("h1", { children: title }), _jsx("p", { className: "muted", children: room === 'guild'
                        ? 'Join a guild first to use guild voice.'
                        : room === 'direct'
                            ? '1-on-1 voice needs permission and a contact to call.'
                            : 'Join an org roster first to use team voice.' }), _jsx(Link, { to: room === 'guild'
                        ? '/guild'
                        : room === 'direct'
                            ? '/app/voice/direct'
                            : '/org', children: "Go back" })] }));
    }
    if (configError) {
        return (_jsxs("div", { className: "page", children: [_jsx("h1", { children: title }), _jsx("p", { className: "error", children: configError })] }));
    }
    if (!modeReady || !token) {
        return _jsx(SesLoader, { label: "Loading voice" });
    }
    const connected = controller.status === 'connected';
    const connecting = controller.status === 'connecting';
    const activeScreen = controller.screenShare;
    // `remoteCamera` only ever resolves to someone else's feed — even picking
    // "You" from the stage's own picker had no effect, and your own camera was
    // never shown at all once anyone else's was on, so there was no way to see
    // what you were actually sending. `cameraShare` is the symmetric selection
    // (same idea as `screenShare`) that actually honors selecting yourself.
    const activeCamera = controller.cameraShare ?? null;
    const showSelfPreview = controller.isCameraOn && controller.localCamera && !activeCamera?.isLocal;
    return (_jsxs("div", { className: "page voice-page", children: [_jsxs("div", { className: "voice-header", children: [_jsxs("div", { className: "voice-header-text", children: [_jsx("h1", { children: title }), occupancy && controller.status === 'idle' ? (_jsxs("p", { className: "muted", children: [occupancy.count, "/", occupancy.max, " in channel"] })) : null, connected &&
                                controller.roomCount != null &&
                                controller.roomMax != null ? (_jsxs("p", { className: "muted", children: [controller.roomCount, "/", controller.roomMax, " live"] })) : null] }), _jsx("div", { className: "voice-actions", children: connected || connecting ? (_jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => controller.leave(), disabled: connecting, children: "Leave" })) : (_jsx("button", { type: "button", className: "btn btn-primary", onClick: () => void controller.join(), children: "Join" })) })] }), controller.errorMessage ? (_jsx("p", { className: "error", children: controller.errorMessage })) : null, controller.isHostMuted ? (_jsx("p", { className: "muted", children: "A host muted your mic for the room." })) : null, controller.isListenOnly ? (_jsx("p", { className: "muted", children: "Listen-only is on \u2014 only hosts can speak." })) : null, connected ? (_jsxs("div", { className: "voice-controls", children: [_jsx("button", { type: "button", className: `btn ${controller.isMuted ? 'btn-primary' : 'btn-ghost'}`, onClick: () => controller.toggleMute(), children: controller.isMuted ? 'Unmute' : 'Mute' }), _jsx("button", { type: "button", className: `btn ${controller.isDeafened ? 'btn-primary' : 'btn-ghost'}`, onClick: () => controller.toggleDeafen(), children: controller.isDeafened ? 'Undeafen' : 'Deafen' }), _jsx("button", { type: "button", className: `btn ${controller.isLocalHandRaised ? 'btn-primary' : 'btn-ghost'}`, onClick: () => controller.toggleHandRaise(), children: controller.isLocalHandRaised ? 'Lower hand' : 'Raise hand' }), controller.canUseCamera ? (_jsx("button", { type: "button", className: `btn ${controller.isCameraOn ? 'btn-primary' : 'btn-ghost'}`, onClick: () => controller.toggleCamera(), children: controller.isCameraOn ? 'Stop video' : 'Video' })) : null, controller.canShareScreen ? (_jsx("button", { type: "button", className: `btn ${controller.isScreenSharing ? 'btn-primary' : 'btn-ghost'}`, onClick: () => controller.toggleScreenShare(), children: controller.isScreenSharing ? 'Stop share' : 'Share screen' })) : null, controller.canShareMusic ? (controller.musicShare?.isLocal ? (_jsx("button", { type: "button", className: "btn btn-primary", onClick: () => controller.stopMusicShare(), children: "Stop music" })) : (_jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => musicInputRef.current?.click(), children: "Share music" }))) : null, _jsx("input", { ref: musicInputRef, type: "file", accept: "audio/*,.mp3,.m4a,.wav,.aac,.ogg", className: "voice-file-input", "aria-label": "Choose an audio file to share", onChange: (e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (file)
                                controller.startMusicShare(file);
                        } }), controller.canModerate ? (_jsxs(_Fragment, { children: [_jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => controller.muteAll?.(), children: "Mute all" }), _jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => controller.unmuteAll?.(), children: "Unmute all" })] })) : null] })) : null, connecting ? _jsx(SesLoader, { label: "Connecting" }) : null, connected && controller.musicShare ? (_jsx("p", { className: "voice-music-banner", role: "status", children: controller.musicShare.isLocal
                    ? `Playing ${controller.musicShare.title} for the room`
                    : `${controller.musicShare.fromName} is sharing music` })) : null, connected && (activeScreen || activeCamera) ? (_jsxs("section", { className: "voice-media", "aria-label": "Call video", children: [activeScreen ? (_jsx(VideoStage, { label: `${activeScreen.participantName}'s screen`, share: activeScreen, shares: controller.screenShares, onSelect: controller.selectScreenShare })) : null, activeCamera ? (_jsxs("div", { className: "voice-camera-wrap", children: [_jsx(VideoStage, { label: activeCamera.isLocal
                                    ? 'Your camera'
                                    : `${activeCamera.participantName}'s camera`, share: activeCamera, shares: controller.cameraShares, onSelect: controller.selectCamera, mirrored: activeCamera.isLocal, onFlipCamera: activeCamera.isLocal ? controller.switchCamera : undefined }), showSelfPreview ? (_jsx(SelfCameraPreview, { share: controller.localCamera, onFlipCamera: controller.switchCamera })) : null] })) : null] })) : null, _jsxs("section", { className: "voice-roster", children: [_jsx("h2", { children: "In channel" }), controller.status === 'idle' && occupancy ? (_jsx("ul", { className: "voice-list", children: (occupancy.participants ?? []).length === 0 ? (_jsx("li", { className: "muted", children: "Nobody is in voice yet." })) : ((occupancy.participants ?? []).map((m) => (_jsxs("li", { className: "voice-person", children: [_jsx(Avatar, { name: m.name, url: m.avatarUrl }), _jsxs("span", { className: "voice-person-name", children: [m.name, _jsx(PlatformIcon, { platform: m.platform })] }), isOwner && m.id !== user?.id ? (_jsx("span", { className: "voice-host-actions", children: _jsx("button", { type: "button", className: "btn btn-icon voice-mod-btn", onClick: () => setBanTarget({ id: m.id, name: m.name }), title: `Ban ${m.name}`, "aria-label": `Ban ${m.name} from voice`, children: _jsx(BanIcon, {}) }) })) : null] }, m.id)))) })) : null, connected ? (_jsxs("ul", { className: "voice-list", children: [_jsxs("li", { className: "voice-person you", children: [_jsx(Avatar, { name: user?.name || 'You', url: user?.avatarUrl ?? null }), _jsxs("span", { className: "voice-person-name", children: [user?.name || 'You', " (you)", _jsx(PlatformIcon, { platform: voiceApi.voiceClientPlatform() }), controller.isMuted ? ' · muted' : '', controller.isLocalHandRaised ? ' · hand up' : '', controller.isCameraOn ? ' · video' : '', controller.isScreenSharing ? ' · sharing' : '', controller.musicShare?.isLocal ? ' · music' : ''] })] }), controller.participants
                                .filter((p) => p.id !== user?.id)
                                .map((p) => (_jsxs("li", { className: `voice-person${p.isSpeaking ? ' speaking' : ''}`, children: [_jsx(Avatar, { name: p.name, url: p.avatarUrl ?? null }), _jsxs("div", { className: "voice-person-meta", children: [_jsxs("span", { className: "voice-person-name", children: [p.name, _jsx(PlatformIcon, { platform: p.platform }), p.isSpeaking ? ' · speaking' : '', p.isHandRaised ? ' · hand up' : '', p.isHostMuted ? ' · host-muted' : '', p.isModerator ? ' · host' : '', p.isCameraOn ? ' · video' : '', p.isScreenSharing ? ' · sharing' : '', p.isPlayingMusic ? ' · music' : ''] }), controller.canModerate || isOwner ? (_jsxs("span", { className: "voice-host-actions", children: [controller.canModerate ? (_jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => controller.setParticipantHostMuted?.(p.id, !p.isHostMuted), children: p.isHostMuted ? 'Unmute' : 'Mute' })) : null, isOwner ? (_jsxs(_Fragment, { children: [_jsx("button", { type: "button", className: "btn btn-icon voice-mod-btn", onClick: () => controller.kickParticipant?.(p.id), title: `Kick ${p.name}`, "aria-label": `Kick ${p.name} from voice`, children: _jsx(KickIcon, {}) }), _jsx("button", { type: "button", className: "btn btn-icon voice-mod-btn", onClick: () => setBanTarget({ id: p.id, name: p.name }), title: `Ban ${p.name}`, "aria-label": `Ban ${p.name} from voice`, children: _jsx(BanIcon, {}) })] })) : null] })) : null] })] }, p.id)))] })) : null, connected &&
                        controller.participants.filter((p) => p.id !== user?.id).length ===
                            0 ? (_jsx("p", { className: "muted", children: "Waiting for teammates\u2026" })) : null] }), isOwner && bans.length > 0 ? (_jsxs("section", { className: "voice-roster voice-bans", "aria-label": "Banned from voice", children: [_jsx("h2", { children: "Banned from voice" }), _jsx("ul", { className: "voice-list", children: bans.map((b) => (_jsxs("li", { className: "voice-person", children: [_jsx(Avatar, { name: b.name, url: b.avatarUrl }), _jsx("span", { className: "voice-person-name", children: b.name }), _jsx("button", { type: "button", className: "btn btn-ghost voice-unban-btn", onClick: () => void unban(b.userId), "aria-label": `Unban ${b.name}`, children: "Unban" })] }, b.userId))) })] })) : null, _jsxs("dialog", { ref: banDialogRef, className: "voice-confirm-dialog", closedby: "any", "aria-labelledby": "voice-ban-title", onClose: () => setBanTarget(null), children: [_jsxs("h1", { id: "voice-ban-title", className: "voice-confirm-title", children: ["Ban ", banTarget?.name ?? '', "?"] }), _jsxs("p", { className: "muted", children: ["They will be removed from ", title, " right now and can\u2019t join again until you unban them."] }), _jsx("p", { className: "error voice-confirm-error", role: "alert", children: banError ?? '' }), _jsxs("form", { method: "dialog", className: "voice-confirm-actions", children: [_jsx("button", { type: "submit", className: "btn btn-ghost", autoFocus: true, children: "Cancel" }), _jsx("button", { type: "button", className: "btn btn-danger", disabled: banBusy, onClick: () => void confirmBan(), children: banBusy ? 'Banning…' : 'Ban' })] })] })] }));
}
function KickIcon() {
    return (_jsxs("svg", { viewBox: "0 0 24 24", width: "18", height: "18", "aria-hidden": "true", children: [_jsx("circle", { cx: "9", cy: "8", r: "3.5", fill: "none", stroke: "currentColor", strokeWidth: "1.7" }), _jsx("path", { d: "M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6", fill: "none", stroke: "currentColor", strokeWidth: "1.7", strokeLinecap: "round" }), _jsx("path", { d: "M17.5 9.5h4", fill: "none", stroke: "currentColor", strokeWidth: "1.7", strokeLinecap: "round" })] }));
}
function BanIcon() {
    return (_jsxs("svg", { viewBox: "0 0 24 24", width: "18", height: "18", "aria-hidden": "true", children: [_jsx("circle", { cx: "12", cy: "12", r: "8.5", fill: "none", stroke: "currentColor", strokeWidth: "1.7" }), _jsx("path", { d: "M6 6l12 12", fill: "none", stroke: "currentColor", strokeWidth: "1.7", strokeLinecap: "round" })] }));
}
function VideoStage({ label, share, shares, onSelect, mirrored = false, onFlipCamera, }) {
    const videoRef = useRef(null);
    useEffect(() => {
        const el = videoRef.current;
        if (!el)
            return;
        el.srcObject = share.stream;
        if (share.stream) {
            void el.play().catch(() => undefined);
        }
        return () => {
            el.srcObject = null;
        };
    }, [share.stream]);
    return (_jsxs("figure", { className: "voice-stage", children: [_jsx("figcaption", { className: "voice-stage-caption", children: label }), shares.length > 1 ? (_jsx("div", { className: "voice-stage-picker", role: "group", "aria-label": "Pick a feed", children: shares.map((s) => (_jsx("button", { type: "button", className: `btn btn-ghost${s.shareId === share.shareId ? ' is-active' : ''}`, onClick: () => onSelect(s.shareId), children: s.isLocal ? 'You' : s.participantName }, s.shareId))) })) : null, _jsxs("div", { className: "voice-stage-media", children: [share.stream ? (_jsx("video", { ref: videoRef, className: `voice-stage-video${mirrored ? ' mirrored' : ''}`, autoPlay: true, playsInline: true, muted: share.isLocal })) : (_jsx("p", { className: "muted voice-stage-empty", children: share.isLocal
                            ? 'Others can see your share — local preview is hidden for screen share.'
                            : 'Waiting for video…' })), onFlipCamera ? (_jsx("button", { type: "button", className: "voice-camera-flip", onClick: onFlipCamera, "aria-label": "Flip camera (front/back)", children: _jsx(CameraFlipIcon, {}) })) : null] })] }));
}
function CameraFlipIcon() {
    return (_jsxs("svg", { viewBox: "0 0 24 24", width: "16", height: "16", "aria-hidden": "true", children: [_jsx("path", { d: "M9 3h6l1.6 2H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-1M15 21H9l-1.6-2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h1", fill: "none", stroke: "currentColor", strokeWidth: "1.6", strokeLinecap: "round", strokeLinejoin: "round" }), _jsx("path", { d: "M16 7l2.5-2.2M16 7l2.3 2.4M8 17l-2.5 2.2M8 17l-2.3-2.4", fill: "none", stroke: "currentColor", strokeWidth: "1.6", strokeLinecap: "round", strokeLinejoin: "round" }), _jsx("circle", { cx: "12", cy: "12", r: "3.2", fill: "none", stroke: "currentColor", strokeWidth: "1.6" })] }));
}
/**
 * Small always-on self-preview, same idea as WhatsApp/FaceTime — without it,
 * the big view can be showing someone else's camera with no way to tell
 * what your own camera is actually pointed at and sending out. Only rendered
 * while the big view isn't already yours, so you're never shown twice.
 */
function SelfCameraPreview({ share, onFlipCamera, }) {
    const videoRef = useRef(null);
    useEffect(() => {
        const el = videoRef.current;
        if (!el)
            return;
        el.srcObject = share.stream;
        if (share.stream) {
            void el.play().catch(() => undefined);
        }
        return () => {
            el.srcObject = null;
        };
    }, [share.stream]);
    return (_jsxs("div", { className: "voice-self-preview-wrap", children: [_jsx("video", { ref: videoRef, className: "voice-self-preview", autoPlay: true, playsInline: true, muted: true }), onFlipCamera ? (_jsx("button", { type: "button", className: "voice-camera-flip voice-camera-flip-self", onClick: onFlipCamera, "aria-label": "Flip camera (front/back)", children: _jsx(CameraFlipIcon, {}) })) : null] }));
}
function PlatformIcon({ platform, }) {
    if (!platform)
        return null;
    const label = platform === 'desktop'
        ? 'Desktop'
        : platform === 'mobile'
            ? 'Mobile'
            : 'Web';
    return (_jsx("span", { className: `voice-platform voice-platform-${platform}`, title: label, "aria-label": label, children: platform === 'desktop' ? (_jsxs("svg", { viewBox: "0 0 16 16", width: "14", height: "14", "aria-hidden": "true", children: [_jsx("rect", { x: "1.5", y: "2", width: "13", height: "9", rx: "1.2", fill: "currentColor" }), _jsx("rect", { x: "5", y: "12", width: "6", height: "1.5", fill: "currentColor" }), _jsx("rect", { x: "3.5", y: "13.5", width: "9", height: "1", fill: "currentColor" })] })) : platform === 'mobile' ? (_jsxs("svg", { viewBox: "0 0 16 16", width: "12", height: "14", "aria-hidden": "true", children: [_jsx("rect", { x: "4", y: "1", width: "8", height: "14", rx: "1.5", fill: "currentColor" }), _jsx("rect", { x: "6.5", y: "12.2", width: "3", height: "1.2", rx: "0.4", fill: "#0a0a0c" })] })) : (_jsxs("svg", { viewBox: "0 0 16 16", width: "14", height: "14", "aria-hidden": "true", children: [_jsx("circle", { cx: "8", cy: "8", r: "6.2", fill: "none", stroke: "currentColor", strokeWidth: "1.4" }), _jsx("ellipse", { cx: "8", cy: "8", rx: "2.6", ry: "6.2", fill: "none", stroke: "currentColor", strokeWidth: "1.2" }), _jsx("path", { d: "M2 8h12M3.2 5h9.6M3.2 11h9.6", fill: "none", stroke: "currentColor", strokeWidth: "1.1" })] })) }));
}
function Avatar({ name, url }) {
    const src = resolveMediaUrl(url);
    if (src) {
        return _jsx("img", { className: "voice-avatar", src: src, alt: "" });
    }
    return (_jsx("span", { className: "voice-avatar voice-avatar-fallback", "aria-hidden": "true", children: (name.trim()[0] || '?').toUpperCase() }));
}
export function TeamVoicePage() {
    return _jsx(VoicePage, { room: "team" });
}
export function GuildVoicePage() {
    return _jsx(VoicePage, { room: "guild" });
}
