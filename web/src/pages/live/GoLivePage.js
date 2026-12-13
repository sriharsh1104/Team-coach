import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useAuth } from '../../auth/AuthContext';
import { canUseDesktopLive, getDesktopLiveStatus, startDesktopLive, stopDesktopLive, } from '../../live/desktopLive';
import { LIVE_PLATFORMS, createBlankPreset, joinIngestEndpoint, defaultLiveBitrate, liveBitrateBounds, liveOutputSize, loadLiveBitrate, loadLiveQuality, loadPresetsForPlatform, loadSelectedPlatforms, saveLiveBitrate, presetHasIngest, saveLiveQuality, saveSelectedPlatforms, setDesktopLiveOwner, upsertPreset, } from '../../live/streamKeys';
import { isDesktopApp } from '../../lib/platform';
import { SesLoader } from '../../ui/SesLoader';
function formatElapsed(sec) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
/**
 * Go Live inside the installed Sacred Esports desktop app (Linux/Windows).
 * Screen + system audio → YouTube / Twitch / Kick (multi-dest) + optional local record.
 */
export function GoLivePage() {
    const { user } = useAuth();
    const [selected, setSelected] = useState(['youtube']);
    const [editPlatform, setEditPlatform] = useState('youtube');
    const [presets, setPresets] = useState([]);
    const [presetId, setPresetId] = useState(null);
    const [label, setLabel] = useState('');
    const [rtmpUrl, setRtmpUrl] = useState('');
    const [streamKey, setStreamKey] = useState('');
    const [title, setTitle] = useState('');
    const [quality, setQuality] = useState('720');
    const [bitrate, setBitrate] = useState(defaultLiveBitrate('720'));
    const [elapsed, setElapsed] = useState(0);
    const startedAt = useRef(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [busy, setBusy] = useState(false);
    const [streaming, setStreaming] = useState(false);
    const [recording, setRecording] = useState(false);
    const [ffmpegOk, setFfmpegOk] = useState(false);
    const [ffmpegHint, setFfmpegHint] = useState(null);
    const [saveMsg, setSaveMsg] = useState(null);
    const [statusMsg, setStatusMsg] = useState(null);
    const [recordPath, setRecordPath] = useState(null);
    const [error, setError] = useState(null);
    const [showSettings, setShowSettings] = useState(true);
    const meta = LIVE_PLATFORMS.find((p) => p.id === editPlatform);
    const capturing = streaming || recording;
    const applyPreset = useCallback((p) => {
        setPresetId(p.id);
        setLabel(p.label);
        setRtmpUrl(p.rtmpUrl);
        setStreamKey(p.streamKey);
        setTitle(p.title);
    }, []);
    useEffect(() => {
        setDesktopLiveOwner(user?.id ?? null);
    }, [user?.id]);
    useEffect(() => {
        let cancelled = false;
        void (async () => {
            setDesktopLiveOwner(user?.id ?? null);
            const [platforms, q, status] = await Promise.all([
                Promise.resolve(loadSelectedPlatforms()),
                Promise.resolve(loadLiveQuality()),
                getDesktopLiveStatus().catch(() => ({
                    streaming: false,
                    recording: false,
                    ffmpegAvailable: false,
                    message: 'Could not reach desktop live bridge',
                })),
            ]);
            if (cancelled)
                return;
            setSelected(platforms);
            setQuality(q);
            setBitrate(loadLiveBitrate(q));
            setEditPlatform(platforms[0] ?? 'youtube');
            setStreaming(status.streaming);
            setRecording(status.recording);
            setFfmpegOk(status.ffmpegAvailable);
            setFfmpegHint(status.ffmpegAvailable ? null : (status.message ?? null));
            setLoading(false);
        })();
        return () => {
            cancelled = true;
        };
    }, [user?.id]);
    useEffect(() => {
        if (loading)
            return;
        const list = loadPresetsForPlatform(editPlatform);
        if (list.length === 0) {
            const blank = createBlankPreset(editPlatform);
            const next = upsertPreset(blank);
            setPresets(next);
            applyPreset(blank);
            return;
        }
        setPresets(list);
        applyPreset(list[0]);
    }, [editPlatform, loading, applyPreset]);
    useEffect(() => {
        if (!capturing)
            return;
        const id = setInterval(() => {
            void getDesktopLiveStatus()
                .then((s) => {
                setStreaming(s.streaming);
                setRecording(s.recording);
                setFfmpegOk(s.ffmpegAvailable);
                if (!s.streaming && !s.recording) {
                    setStatusMsg('Capture ended');
                }
            })
                .catch(() => undefined);
        }, 4000);
        return () => clearInterval(id);
    }, [capturing]);
    useEffect(() => {
        if (!capturing) {
            startedAt.current = null;
            setElapsed(0);
            return;
        }
        if (startedAt.current == null)
            startedAt.current = Date.now();
        const id = window.setInterval(() => {
            const start = startedAt.current ?? Date.now();
            setElapsed(Math.floor((Date.now() - start) / 1000));
        }, 1000);
        return () => window.clearInterval(id);
    }, [capturing]);
    const togglePlatform = (id) => {
        setSelected((prev) => {
            const has = prev.includes(id);
            let next;
            if (has) {
                next = prev.filter((p) => p !== id);
                if (next.length === 0)
                    next = [id];
            }
            else if (prev.length >= 3) {
                return prev;
            }
            else {
                next = [...prev, id];
            }
            saveSelectedPlatforms(next);
            if (!next.includes(editPlatform))
                setEditPlatform(next[0]);
            return next;
        });
    };
    const persistCurrentPreset = () => {
        const preset = {
            id: presetId || `${editPlatform}-${Date.now()}`,
            label: label.trim() || meta.label,
            platform: editPlatform,
            rtmpUrl: rtmpUrl.trim() || meta.defaultUrl,
            streamKey: streamKey.trim(),
            title: title.trim(),
        };
        const next = upsertPreset(preset);
        setPresets(next);
        applyPreset(preset);
        saveLiveQuality(quality);
        saveSelectedPlatforms(selected);
        return preset;
    };
    const onSave = (e) => {
        e.preventDefault();
        setSaving(true);
        setError(null);
        try {
            persistCurrentPreset();
            setSaveMsg('Keys saved on this device');
        }
        finally {
            setSaving(false);
        }
    };
    const destinationsForGoLive = useMemo(() => {
        const outs = [];
        for (const platform of selected) {
            const list = loadPresetsForPlatform(platform);
            const preset = platform === editPlatform && presetId
                ? { rtmpUrl, streamKey }
                : list[0];
            if (!preset || !presetHasIngest(preset))
                continue;
            const joined = joinIngestEndpoint(preset.rtmpUrl, preset.streamKey);
            if (joined)
                outs.push(joined);
        }
        return outs;
    }, [selected, editPlatform, presetId, rtmpUrl, streamKey]);
    const readyPlatforms = useMemo(() => {
        return selected.filter((platform) => {
            const list = loadPresetsForPlatform(platform);
            const preset = platform === editPlatform && presetId
                ? { rtmpUrl, streamKey }
                : list[0];
            return preset && presetHasIngest(preset);
        });
    }, [selected, editPlatform, presetId, rtmpUrl, streamKey]);
    const startCapture = async (opts) => {
        setError(null);
        setSaveMsg(null);
        setBusy(true);
        try {
            persistCurrentPreset();
            const destinations = opts.stream ? destinationsForGoLive : [];
            if (opts.stream && destinations.length === 0) {
                throw new Error('Add a stream URL + key for each selected platform, then try again');
            }
            const status = await startDesktopLive({
                destinations,
                quality,
                bitrateKbps: bitrate,
                record: opts.record,
            });
            setStreaming(status.streaming);
            setRecording(status.recording);
            // The encode grabs the whole desktop. Park this window so the game
            // fills the frame instead of this page sitting in the middle.
            try {
                await getCurrentWindow().minimize();
            }
            catch {
                /* window API unavailable outside the desktop shell */
            }
            if (status.recordPath)
                setRecordPath(status.recordPath);
            const labels = readyPlatforms
                .map((id) => LIVE_PLATFORMS.find((p) => p.id === id)?.label ?? id)
                .join(' + ');
            if (status.streaming && status.recording) {
                setStatusMsg(`Live to ${labels} · recording`);
            }
            else if (status.streaming) {
                setStatusMsg(`Live to ${labels}`);
            }
            else if (status.recording) {
                setStatusMsg(status.recordPath
                    ? `Recording → ${status.recordPath}`
                    : 'Recording');
            }
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusy(false);
        }
    };
    const onEndAll = async () => {
        setBusy(true);
        setError(null);
        try {
            await stopDesktopLive();
            setStreaming(false);
            setRecording(false);
            setStatusMsg('Stopped');
            try {
                const win = getCurrentWindow();
                await win.unminimize();
                await win.setFocus();
            }
            catch {
                /* window API unavailable outside the desktop shell */
            }
        }
        catch (err) {
            setError(err instanceof Error ? err.message : String(err));
        }
        finally {
            setBusy(false);
        }
    };
    if (!isDesktopApp()) {
        return _jsx(Navigate, { to: "/app", replace: true });
    }
    async function recheckFfmpeg() {
        setError(null);
        try {
            const status = await getDesktopLiveStatus();
            setStreaming(status.streaming);
            setRecording(status.recording);
            setFfmpegOk(status.ffmpegAvailable);
            setFfmpegHint(status.ffmpegAvailable ? null : (status.message ?? null));
        }
        catch {
            setFfmpegOk(false);
            setFfmpegHint('Could not reach desktop live bridge');
        }
    }
    if (loading)
        return _jsx(SesLoader, { label: "Loading Go Live" });
    const isWindows = typeof navigator !== 'undefined' &&
        /Win/i.test(navigator.platform || navigator.userAgent);
    const installHint = isWindows
        ? 'PowerShell: winget install --id Gyan.FFmpeg -e   then restart Sacred Esports.'
        : 'Terminal: sudo apt install ffmpeg   then restart Sacred Esports. Prefer an X11 session (or XWayland) for screen capture.';
    const streamDisabled = busy || !ffmpegOk || !canUseDesktopLive() || capturing;
    const recordDisabled = busy || !ffmpegOk || !canUseDesktopLive() || capturing;
    return (_jsxs("div", { className: "page go-live-page", children: [capturing ? (_jsxs("div", { className: "go-live-widget", role: "status", children: [_jsx("span", { className: "go-live-widget-dot", "aria-hidden": "true" }), _jsx("strong", { children: recording && !streaming ? 'REC' : 'LIVE' }), _jsx("time", { dateTime: `PT${elapsed}S`, children: formatElapsed(elapsed) }), _jsxs("span", { children: [quality === '1440' ? '2K' : `${quality}p`, " \u00B7 ", bitrate, " kbps"] }), _jsx("button", { type: "button", onClick: () => void onEndAll(), disabled: busy, children: busy ? 'Stopping…' : 'End' })] })) : null, _jsx("div", { className: "go-live-stage", "aria-hidden": !capturing, children: _jsx("div", { className: "go-live-stage-fill", children: _jsx("p", { children: capturing
                            ? 'Full desktop is on the stream. Switch to the game — this window minimizes so the game covers the frame.'
                            : `Output ${liveOutputSize(quality)} covers the whole frame. Start streaming, then open the game.` }) }) }), _jsxs("header", { className: "go-live-header", children: [_jsx("h1", { children: "Go Live" }), _jsx("p", { role: "status", className: "go-live-status-line", children: statusMsg ||
                            (ffmpegOk
                                ? 'Screen + system audio · pick platforms, then Start Streaming'
                                : 'Install ffmpeg to enable streaming') })] }), !ffmpegOk ? (_jsxs("div", { className: "go-live-setup", role: "alert", children: [_jsx("p", { className: "error", children: ffmpegHint || 'ffmpeg is required before you can go live.' }), _jsx("p", { className: "muted", children: installHint }), _jsx("button", { type: "button", className: "btn btn-ghost", onClick: () => void recheckFfmpeg(), children: "Recheck ffmpeg" })] })) : null, saveMsg ? (_jsx("p", { role: "status", className: "muted go-live-save-msg", children: saveMsg })) : null, error ? _jsx("p", { className: "error", children: error }) : null, recordPath && recording ? (_jsxs("p", { className: "muted", children: ["Saving to ", recordPath] })) : null, _jsxs("div", { className: "go-live-layout", children: [_jsxs("div", { className: "go-live-main", children: [_jsxs("section", { className: "go-live-section", "aria-labelledby": "go-live-destinations", children: [_jsx("h2", { id: "go-live-destinations", children: "Destinations" }), _jsx("p", { className: "muted", children: "Select one or more \u2014 stream goes to every selected platform that has a key." }), _jsx("div", { className: "go-live-platforms", role: "group", "aria-label": "Stream destinations", children: LIVE_PLATFORMS.map((p) => {
                                            const on = selected.includes(p.id);
                                            return (_jsx("button", { type: "button", className: "btn", "aria-pressed": on, onClick: () => togglePlatform(p.id), disabled: capturing, children: p.label }, p.id));
                                        }) })] }), showSettings ? (_jsxs("section", { className: "go-live-section", "aria-labelledby": "go-live-settings", children: [_jsx("h2", { id: "go-live-settings", children: "Stream settings" }), _jsx("div", { className: "go-live-edit-tabs", role: "tablist", "aria-label": "Edit platform", children: selected.map((id) => (_jsx("button", { type: "button", role: "tab", "aria-selected": editPlatform === id, className: "btn", onClick: () => setEditPlatform(id), children: LIVE_PLATFORMS.find((p) => p.id === id)?.label }, id))) }), _jsxs("form", { className: "profile-form-grid go-live-form", onSubmit: onSave, children: [_jsxs("label", { children: ["Preset name", _jsx("input", { value: label, onChange: (e) => setLabel(e.target.value), disabled: capturing })] }), _jsxs("label", { children: [meta.urlHint, _jsx("input", { value: rtmpUrl, onChange: (e) => setRtmpUrl(e.target.value), placeholder: meta.defaultUrl, disabled: capturing, autoComplete: "off" })] }), _jsxs("label", { children: [meta.keyHint, _jsx("input", { value: streamKey, onChange: (e) => setStreamKey(e.target.value), type: "password", disabled: capturing, autoComplete: "off" })] }), _jsxs("label", { children: ["Stream title (local note)", _jsx("input", { value: title, onChange: (e) => setTitle(e.target.value), disabled: capturing })] }), _jsxs("fieldset", { className: "go-live-quality", disabled: capturing, children: [_jsx("legend", { children: "Quality" }), [
                                                        ['720', '720p'],
                                                        ['1080', '1080p'],
                                                        ['1440', '2K'],
                                                    ].map(([id, label]) => (_jsxs("label", { children: [_jsx("input", { type: "radio", name: "live-quality", value: id, checked: quality === id, onChange: () => {
                                                                    setQuality(id);
                                                                    saveLiveQuality(id);
                                                                    setBitrate(loadLiveBitrate(id));
                                                                } }), label] }, id)))] }), _jsxs("label", { className: "go-live-bitrate", htmlFor: "live-bitrate", children: ["Bitrate", _jsxs("output", { htmlFor: "live-bitrate", children: [bitrate, " kbps"] }), _jsx("input", { id: "live-bitrate", name: "bitrate", type: "range", min: liveBitrateBounds(quality).min, max: liveBitrateBounds(quality).max, step: 500, value: bitrate, disabled: capturing, onChange: (e) => {
                                                            const next = saveLiveBitrate(quality, Number(e.target.value));
                                                            setBitrate(next);
                                                        } }), _jsxs("span", { className: "muted", children: [liveOutputSize(quality), " \u00B7 fills the frame, no black bars. Default ", defaultLiveBitrate(quality), " kbps."] })] }), _jsx("div", { className: "profile-actions", children: _jsx("button", { className: "btn btn-ghost", type: "submit", disabled: saving || capturing, children: saving ? 'Saving…' : 'Save keys' }) })] }), presets.length > 1 ? (_jsxs("div", { className: "go-live-presets", children: [_jsxs("p", { className: "muted", children: ["Saved presets for ", meta.label] }), _jsx("div", { className: "go-live-platforms", children: presets.map((p) => (_jsx("button", { type: "button", className: "btn", "aria-pressed": presetId === p.id, onClick: () => applyPreset(p), disabled: capturing, children: p.label }, p.id))) })] })) : null] })) : null] }), _jsxs("aside", { className: "go-live-controls-panel", children: [_jsx("h2", { className: "go-live-controls-title", children: "Controls" }), _jsxs("div", { className: "go-live-controls", role: "group", "aria-label": "Broadcast controls", children: [streaming ? (_jsx("button", { type: "button", className: "btn go-live-control-btn go-live-control-danger", disabled: busy, onClick: () => void onEndAll(), children: busy ? 'Stopping…' : 'Stop Streaming' })) : (_jsx("button", { type: "button", className: "btn btn-primary go-live-control-btn", disabled: streamDisabled, onClick: () => void startCapture({ stream: true, record: false }), children: busy ? 'Starting…' : 'Start Streaming' })), recording ? (_jsx("button", { type: "button", className: "btn go-live-control-btn go-live-control-danger", disabled: busy, onClick: () => void onEndAll(), children: busy ? 'Stopping…' : 'Stop Recording' })) : (_jsx("button", { type: "button", className: "btn go-live-control-btn", disabled: recordDisabled, onClick: () => void startCapture({ stream: false, record: true }), children: "Start Recording" })), !streaming && !recording ? (_jsx("button", { type: "button", className: "btn btn-primary go-live-control-btn", disabled: streamDisabled || destinationsForGoLive.length === 0, onClick: () => void startCapture({ stream: true, record: true }), children: "Stream + Record" })) : null, _jsx("button", { type: "button", className: "btn go-live-control-btn", "aria-disabled": "true", title: "Virtual camera is not available in this app yet", onClick: (e) => e.preventDefault(), children: "Start Virtual Camera" }), _jsx("button", { type: "button", className: "btn go-live-control-btn", "aria-disabled": "true", title: "Studio mode / scenes are not available yet", onClick: (e) => e.preventDefault(), children: "Studio Mode" }), _jsx("button", { type: "button", className: "btn go-live-control-btn", "aria-pressed": showSettings, onClick: () => setShowSettings((v) => !v), children: "Settings" })] }), capturing ? (_jsx("button", { type: "button", className: "btn btn-ghost go-live-end-all", disabled: busy, onClick: () => void onEndAll(), children: "End all" })) : null, _jsx("p", { className: "muted go-live-controls-hint", children: readyPlatforms.length > 0
                                    ? `Ready: ${readyPlatforms
                                        .map((id) => LIVE_PLATFORMS.find((p) => p.id === id)?.label ?? id)
                                        .join(', ')}`
                                    : 'Add stream keys under Settings' })] })] })] }));
}
