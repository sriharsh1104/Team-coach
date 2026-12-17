import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useAuth } from '../../auth/AuthContext';
import {
  canUseDesktopLive,
  getDesktopLiveStatus,
  startDesktopLive,
  stopDesktopLive,
} from '../../live/desktopLive';
import {
  LIVE_PLATFORMS,
  LiveEncodeQuality,
  LivePlatform,
  StreamPreset,
  createBlankPreset,
  joinIngestEndpoint,
  defaultLiveBitrate,
  liveBitrateBounds,
  liveOutputSize,
  loadLiveBitrate,
  loadLiveQuality,
  loadPresetsForPlatform,
  loadSelectedPlatforms,
  saveLiveBitrate,
  presetHasIngest,
  saveLiveQuality,
  saveSelectedPlatforms,
  setDesktopLiveOwner,
  upsertPreset,
} from '../../live/streamKeys';
import { isDesktopApp } from '../../lib/platform';
import { SesLoader } from '../../ui/SesLoader';

const RELEASES_LATEST =
  'https://github.com/sriharsh1104/Team-coach/releases/latest/download';
const LINUX_URL =
  import.meta.env.VITE_DESKTOP_LINUX_URL?.trim() ||
  `${RELEASES_LATEST}/sacred-esports-linux-x64.deb`;
const WINDOWS_URL =
  import.meta.env.VITE_DESKTOP_WINDOWS_URL?.trim() ||
  `${RELEASES_LATEST}/sacred-esports-windows-x64-setup.exe`;
const APK_URL =
  import.meta.env.VITE_APK_URL?.trim() ||
  'https://github.com/sriharsh1104/Team-coach/releases/download/mobile-latest/SacredTeamCoach.apk';

function formatElapsed(sec: number) {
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
  const [selected, setSelected] = useState<LivePlatform[]>(['youtube']);
  const [editPlatform, setEditPlatform] = useState<LivePlatform>('youtube');
  const [presets, setPresets] = useState<StreamPreset[]>([]);
  const [presetId, setPresetId] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [rtmpUrl, setRtmpUrl] = useState('');
  const [streamKey, setStreamKey] = useState('');
  const [title, setTitle] = useState('');
  const [quality, setQuality] = useState<LiveEncodeQuality>('720');
  const [bitrate, setBitrate] = useState(defaultLiveBitrate('720'));
  const [elapsed, setElapsed] = useState(0);
  const startedAt = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [recording, setRecording] = useState(false);
  const [ffmpegOk, setFfmpegOk] = useState(false);
  const [ffmpegHint, setFfmpegHint] = useState<string | null>(null);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [recordPath, setRecordPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(true);

  const meta = LIVE_PLATFORMS.find((p) => p.id === editPlatform)!;
  const capturing = streaming || recording;

  const applyPreset = useCallback((p: StreamPreset) => {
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
      if (cancelled) return;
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
    if (loading) return;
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
    if (!capturing) return;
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
    if (startedAt.current == null) startedAt.current = Date.now();
    const id = window.setInterval(() => {
      const start = startedAt.current ?? Date.now();
      setElapsed(Math.floor((Date.now() - start) / 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [capturing]);

  const togglePlatform = (id: LivePlatform) => {
    setSelected((prev) => {
      const has = prev.includes(id);
      let next: LivePlatform[];
      if (has) {
        next = prev.filter((p) => p !== id);
        if (next.length === 0) next = [id];
      } else if (prev.length >= 3) {
        return prev;
      } else {
        next = [...prev, id];
      }
      saveSelectedPlatforms(next);
      if (!next.includes(editPlatform)) setEditPlatform(next[0]);
      return next;
    });
  };

  const persistCurrentPreset = () => {
    const preset: StreamPreset = {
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

  const onSave = (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      persistCurrentPreset();
      setSaveMsg('Keys saved on this device');
    } finally {
      setSaving(false);
    }
  };

  const destinationsForGoLive = useMemo(() => {
    const outs: string[] = [];
    for (const platform of selected) {
      const list = loadPresetsForPlatform(platform);
      const preset =
        platform === editPlatform && presetId
          ? { rtmpUrl, streamKey }
          : list[0];
      if (!preset || !presetHasIngest(preset)) continue;
      const joined = joinIngestEndpoint(preset.rtmpUrl, preset.streamKey);
      if (joined) outs.push(joined);
    }
    return outs;
  }, [selected, editPlatform, presetId, rtmpUrl, streamKey]);

  const readyPlatforms = useMemo(() => {
    return selected.filter((platform) => {
      const list = loadPresetsForPlatform(platform);
      const preset =
        platform === editPlatform && presetId
          ? { rtmpUrl, streamKey }
          : list[0];
      return preset && presetHasIngest(preset);
    });
  }, [selected, editPlatform, presetId, rtmpUrl, streamKey]);

  const startCapture = async (opts: { stream: boolean; record: boolean }) => {
    setError(null);
    setSaveMsg(null);
    setBusy(true);
    try {
      persistCurrentPreset();
      const destinations = opts.stream ? destinationsForGoLive : [];
      if (opts.stream && destinations.length === 0) {
        throw new Error(
          'Add a stream URL + key for each selected platform, then try again',
        );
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
      } catch {
        /* window API unavailable outside the desktop shell */
      }
      if (status.recordPath) setRecordPath(status.recordPath);
      const labels = readyPlatforms
        .map((id) => LIVE_PLATFORMS.find((p) => p.id === id)?.label ?? id)
        .join(' + ');
      if (status.streaming && status.recording) {
        setStatusMsg(`Live to ${labels} · recording`);
      } else if (status.streaming) {
        setStatusMsg(`Live to ${labels}`);
      } else if (status.recording) {
        setStatusMsg(
          status.recordPath
            ? `Recording → ${status.recordPath}`
            : 'Recording',
        );
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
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
      } catch {
        /* window API unavailable outside the desktop shell */
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (!isDesktopApp()) {
    return (
      <div className="page go-live-page">
        <header className="go-live-header">
          <h1>Go Live</h1>
          <p className="go-live-status-line" role="status">
            Streaming runs in the Sacred Esports desktop app or Android app —
            the browser build cannot start a stream.
          </p>
        </header>
        <div className="go-live-browser-only" role="status">
          <p>
            Install the desktop app to get <strong>Start Streaming</strong>{' '}
            (screen + system audio → YouTube / Twitch / Kick), or use the
            Android APK for mobile Go Live.
          </p>
          <div className="go-live-download-row">
            <a className="btn btn-primary" href={WINDOWS_URL} rel="noreferrer">
              Download for Windows
            </a>
            <a className="btn btn-primary" href={LINUX_URL} rel="noreferrer">
              Download for Linux
            </a>
            <a className="btn" href={APK_URL} rel="noreferrer">
              Download Android APK
            </a>
          </div>
        </div>
      </div>
    );
  }

  async function recheckFfmpeg() {
    setError(null);
    try {
      const status = await getDesktopLiveStatus();
      setStreaming(status.streaming);
      setRecording(status.recording);
      setFfmpegOk(status.ffmpegAvailable);
      setFfmpegHint(status.ffmpegAvailable ? null : (status.message ?? null));
    } catch {
      setFfmpegOk(false);
      setFfmpegHint('Could not reach desktop live bridge');
    }
  }

  if (loading) return <SesLoader label="Loading Go Live" />;

  const installHint =
    'This desktop build is missing its bundled ffmpeg. Reinstall Sacred Esports from the latest release — ffmpeg ships inside the app (no winget/apt). On Linux, prefer an X11 session (or XWayland) for screen capture.';

  const streamDisabled =
    busy || !ffmpegOk || !canUseDesktopLive() || capturing;
  const recordDisabled =
    busy || !ffmpegOk || !canUseDesktopLive() || capturing;

  return (
    <div className="page go-live-page">
      {capturing ? (
        <div className="go-live-widget" role="status">
          <span className="go-live-widget-dot" aria-hidden="true" />
          <strong>{recording && !streaming ? 'REC' : 'LIVE'}</strong>
          <time dateTime={`PT${elapsed}S`}>{formatElapsed(elapsed)}</time>
          <span>
            {quality === '1440' ? '2K' : `${quality}p`} · {bitrate} kbps
          </span>
          <button type="button" onClick={() => void onEndAll()} disabled={busy}>
            {busy ? 'Stopping…' : 'End'}
          </button>
        </div>
      ) : null}
      <div className="go-live-stage" aria-hidden={!capturing}>
        <div className="go-live-stage-fill">
          <p>
            {capturing
              ? 'Full desktop is on the stream. Switch to the game — this window minimizes so the game covers the frame.'
              : `Output ${liveOutputSize(quality)} covers the whole frame. Start streaming, then open the game.`}
          </p>
        </div>
      </div>
      <header className="go-live-header">
        <h1>Go Live</h1>
        <p role="status" className="go-live-status-line">
          {statusMsg ||
            (ffmpegOk
              ? 'Screen + system audio · pick platforms, then Start Streaming'
              : 'Install ffmpeg to enable streaming')}
        </p>
      </header>

      {!ffmpegOk ? (
        <div className="go-live-setup" role="alert">
          <p className="error">
            {ffmpegHint || 'ffmpeg is required before you can go live.'}
          </p>
          <p className="muted">{installHint}</p>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => void recheckFfmpeg()}
          >
            Recheck ffmpeg
          </button>
        </div>
      ) : null}

      {saveMsg ? (
        <p role="status" className="muted go-live-save-msg">
          {saveMsg}
        </p>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
      {recordPath && recording ? (
        <p className="muted">Saving to {recordPath}</p>
      ) : null}

      <div className="go-live-layout">
        <div className="go-live-main">
          <section className="go-live-section" aria-labelledby="go-live-destinations">
            <h2 id="go-live-destinations">Destinations</h2>
            <p className="muted">
              Select one or more — stream goes to every selected platform that
              has a key.
            </p>
            <div
              className="go-live-platforms"
              role="group"
              aria-label="Stream destinations"
            >
              {LIVE_PLATFORMS.map((p) => {
                const on = selected.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    className="btn"
                    aria-pressed={on}
                    onClick={() => togglePlatform(p.id)}
                    disabled={capturing}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </section>

          {showSettings ? (
            <section className="go-live-section" aria-labelledby="go-live-settings">
              <h2 id="go-live-settings">Stream settings</h2>
              <div className="go-live-edit-tabs" role="tablist" aria-label="Edit platform">
                {selected.map((id) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={editPlatform === id}
                    className="btn"
                    onClick={() => setEditPlatform(id)}
                  >
                    {LIVE_PLATFORMS.find((p) => p.id === id)?.label}
                  </button>
                ))}
              </div>

              <form
                className="profile-form-grid go-live-form"
                onSubmit={onSave}
                aria-labelledby="go-live-settings"
              >
                <div className="field">
                  <label htmlFor="live-preset-name">Preset name</label>
                  <input
                    id="live-preset-name"
                    name="presetName"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    disabled={capturing}
                    autoComplete="off"
                    enterKeyHint="next"
                  />
                </div>
                <div className="field">
                  <label htmlFor="live-rtmp-url">{meta.urlHint}</label>
                  <input
                    id="live-rtmp-url"
                    name="rtmpUrl"
                    value={rtmpUrl}
                    onChange={(e) => setRtmpUrl(e.target.value)}
                    placeholder={meta.defaultUrl}
                    disabled={capturing}
                    autoComplete="off"
                    spellCheck={false}
                    enterKeyHint="next"
                  />
                </div>
                <div className="field">
                  <label htmlFor="live-stream-key">{meta.keyHint}</label>
                  <input
                    id="live-stream-key"
                    name="streamKey"
                    value={streamKey}
                    onChange={(e) => setStreamKey(e.target.value)}
                    type="password"
                    disabled={capturing}
                    autoComplete="off"
                    spellCheck={false}
                    enterKeyHint="next"
                  />
                </div>
                <div className="field">
                  <label htmlFor="live-stream-title">
                    Stream title (local note)
                  </label>
                  <input
                    id="live-stream-title"
                    name="streamTitle"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    disabled={capturing}
                    autoComplete="off"
                    enterKeyHint="done"
                  />
                </div>
                <fieldset className="go-live-quality field" disabled={capturing}>
                  <legend>Quality</legend>
                  {(
                    [
                      ['720', '720p'],
                      ['1080', '1080p'],
                      ['1440', '2K'],
                    ] as const
                  ).map(([id, qLabel]) => (
                    <label key={id} htmlFor={`live-quality-${id}`}>
                      <input
                        id={`live-quality-${id}`}
                        type="radio"
                        name="live-quality"
                        value={id}
                        checked={quality === id}
                        onChange={() => {
                          setQuality(id);
                          saveLiveQuality(id);
                          setBitrate(loadLiveBitrate(id));
                        }}
                      />
                      {qLabel}
                    </label>
                  ))}
                </fieldset>
                <div className="field go-live-bitrate">
                  <label htmlFor="live-bitrate">
                    Bitrate{' '}
                    <output htmlFor="live-bitrate">{bitrate} kbps</output>
                  </label>
                  <input
                    id="live-bitrate"
                    name="bitrate"
                    type="range"
                    min={liveBitrateBounds(quality).min}
                    max={liveBitrateBounds(quality).max}
                    step={500}
                    value={bitrate}
                    disabled={capturing}
                    onChange={(e) => {
                      const next = saveLiveBitrate(
                        quality,
                        Number(e.target.value),
                      );
                      setBitrate(next);
                    }}
                  />
                  <span className="muted" id="live-bitrate-hint">
                    {liveOutputSize(quality)} · fills the frame, no black bars.
                    Default {defaultLiveBitrate(quality)} kbps.
                  </span>
                </div>
                <div className="profile-actions">
                  <button
                    className="btn btn-ghost"
                    type="submit"
                    disabled={saving || capturing}
                  >
                    {saving ? 'Saving…' : 'Save keys'}
                  </button>
                </div>
              </form>

              {presets.length > 1 ? (
                <div className="go-live-presets">
                  <p className="muted">Saved presets for {meta.label}</p>
                  <div className="go-live-platforms">
                    {presets.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="btn"
                        aria-pressed={presetId === p.id}
                        onClick={() => applyPreset(p)}
                        disabled={capturing}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}
        </div>

        <aside className="go-live-controls-panel">
          <h2 className="go-live-controls-title">Controls</h2>
          <div
            className="go-live-controls"
            role="group"
            aria-label="Broadcast controls"
          >
            {streaming ? (
              <button
                type="button"
                className="btn go-live-control-btn go-live-control-danger"
                disabled={busy}
                onClick={() => void onEndAll()}
              >
                {busy ? 'Stopping…' : 'Stop Streaming'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-primary go-live-control-btn"
                  disabled={streamDisabled}
                  title={
                    !ffmpegOk
                      ? 'Install ffmpeg, then Recheck ffmpeg above'
                      : undefined
                  }
                  onClick={() =>
                    void startCapture({ stream: true, record: false })
                  }
                >
                  {busy ? 'Starting…' : 'Start Streaming'}
                </button>
                {!ffmpegOk ? (
                  <p className="muted go-live-controls-hint" role="status">
                    Start Streaming stays off until ffmpeg is installed — use
                    Recheck ffmpeg after installing.
                  </p>
                ) : null}
              </>
            )}

            {recording ? (
              <button
                type="button"
                className="btn go-live-control-btn go-live-control-danger"
                disabled={busy}
                onClick={() => void onEndAll()}
              >
                {busy ? 'Stopping…' : 'Stop Recording'}
              </button>
            ) : (
              <button
                type="button"
                className="btn go-live-control-btn"
                disabled={recordDisabled}
                onClick={() => void startCapture({ stream: false, record: true })}
              >
                Start Recording
              </button>
            )}

            {!streaming && !recording ? (
              <button
                type="button"
                className="btn btn-primary go-live-control-btn"
                disabled={streamDisabled || destinationsForGoLive.length === 0}
                onClick={() =>
                  void startCapture({ stream: true, record: true })
                }
              >
                Stream + Record
              </button>
            ) : null}

            <button
              type="button"
              className="btn go-live-control-btn"
              aria-disabled="true"
              title="Virtual camera is not available in this app yet"
              onClick={(e) => e.preventDefault()}
            >
              Start Virtual Camera
            </button>

            <button
              type="button"
              className="btn go-live-control-btn"
              aria-disabled="true"
              title="Studio mode / scenes are not available yet"
              onClick={(e) => e.preventDefault()}
            >
              Studio Mode
            </button>

            <button
              type="button"
              className="btn go-live-control-btn"
              aria-pressed={showSettings}
              onClick={() => setShowSettings((v) => !v)}
            >
              Settings
            </button>
          </div>

          {capturing ? (
            <button
              type="button"
              className="btn btn-ghost go-live-end-all"
              disabled={busy}
              onClick={() => void onEndAll()}
            >
              End all
            </button>
          ) : null}

          <p className="muted go-live-controls-hint">
            {readyPlatforms.length > 0
              ? `Ready: ${readyPlatforms
                  .map(
                    (id) =>
                      LIVE_PLATFORMS.find((p) => p.id === id)?.label ?? id,
                  )
                  .join(', ')}`
              : 'Add stream keys under Settings'}
          </p>
        </aside>
      </div>
    </div>
  );
}
