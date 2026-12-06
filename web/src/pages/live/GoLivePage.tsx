import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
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
  loadLiveQuality,
  loadPresetsForPlatform,
  loadSelectedPlatforms,
  presetHasIngest,
  saveLiveQuality,
  saveSelectedPlatforms,
  setDesktopLiveOwner,
  upsertPreset,
} from '../../live/streamKeys';
import { isDesktopApp } from '../../lib/platform';
import { SesLoader } from '../../ui/SesLoader';

/**
 * Go Live inside the installed Sacred Esports desktop app (Linux/Windows).
 * Not available in a normal browser tab — uses a local ffmpeg process for
 * screen + audio → YouTube / Twitch / Kick RTMPS.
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
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [starting, setStarting] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [ffmpegOk, setFfmpegOk] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const meta = LIVE_PLATFORMS.find((p) => p.id === editPlatform)!;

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
          ffmpegAvailable: false,
          message: 'Could not reach desktop live bridge',
        })),
      ]);
      if (cancelled) return;
      setSelected(platforms);
      setQuality(q);
      setEditPlatform(platforms[0] ?? 'youtube');
      setStreaming(status.streaming);
      setFfmpegOk(status.ffmpegAvailable);
      setStatusMsg(status.message ?? null);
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
    if (!streaming) return;
    const id = setInterval(() => {
      void getDesktopLiveStatus()
        .then((s) => {
          setStreaming(s.streaming);
          setFfmpegOk(s.ffmpegAvailable);
          if (!s.streaming) setStatusMsg('Stream ended');
        })
        .catch(() => undefined);
    }, 4000);
    return () => clearInterval(id);
  }, [streaming]);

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

  const onSave = (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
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
      setStatusMsg('Saved on this device');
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
          ? {
              rtmpUrl,
              streamKey,
            }
          : list[0];
      if (!preset || !presetHasIngest(preset)) continue;
      const joined = joinIngestEndpoint(preset.rtmpUrl, preset.streamKey);
      if (joined) outs.push(joined);
    }
    return outs;
  }, [selected, editPlatform, presetId, rtmpUrl, streamKey]);

  const onGoLive = async () => {
    setError(null);
    setStarting(true);
    try {
      // Persist current editor fields first.
      upsertPreset({
        id: presetId || `${editPlatform}-${Date.now()}`,
        label: label.trim() || meta.label,
        platform: editPlatform,
        rtmpUrl: rtmpUrl.trim() || meta.defaultUrl,
        streamKey: streamKey.trim(),
        title: title.trim(),
      });
      saveLiveQuality(quality);
      saveSelectedPlatforms(selected);

      const destinations = destinationsForGoLive;
      if (destinations.length === 0) {
        throw new Error('Add a stream URL + key for at least one selected platform');
      }
      await startDesktopLive({ destinations, quality });
      setStreaming(true);
      setStatusMsg(
        destinations.length > 1
          ? `Live to ${selected[0]} (v1 streams the first selected platform; multi-dest coming next)`
          : `Live — screen is going to ${selected[0]}`,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  };

  const onEnd = async () => {
    setStarting(true);
    setError(null);
    try {
      await stopDesktopLive();
      setStreaming(false);
      setStatusMsg('Stream ended');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  };

  if (!isDesktopApp()) {
    return <Navigate to="/app" replace />;
  }

  async function recheckFfmpeg() {
    setError(null);
    try {
      const status = await getDesktopLiveStatus();
      setStreaming(status.streaming);
      setFfmpegOk(status.ffmpegAvailable);
      setStatusMsg(status.message ?? null);
    } catch {
      setFfmpegOk(false);
      setStatusMsg('Could not reach desktop live bridge');
    }
  }

  if (loading) return <SesLoader label="Loading Go Live" />;

  const isWindows =
    typeof navigator !== 'undefined' &&
    /Win/i.test(navigator.platform || navigator.userAgent);
  const ffmpegHint = isWindows
    ? 'PowerShell: winget install --id Gyan.FFmpeg -e   then restart Sacred Esports.'
    : 'Terminal: sudo apt install ffmpeg   then restart Sacred Esports. Prefer an X11 session (or XWayland) for screen capture.';

  return (
    <div className="page go-live-page">
      <h1>Go Live</h1>
      <p className="muted">
        Stream this laptop&apos;s screen + system audio to YouTube, Twitch, or
        Kick (RTMPS). Available in the Windows / Linux desktop app only — not
        in a browser tab.
      </p>

      {!ffmpegOk ? (
        <div className="go-live-setup error-box">
          <p className="error">
            {statusMsg || 'ffmpeg is required before you can go live.'}
          </p>
          <p className="muted">{ffmpegHint}</p>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => void recheckFfmpeg()}
          >
            Recheck ffmpeg
          </button>
        </div>
      ) : null}
      {statusMsg && ffmpegOk ? <p className="muted">{statusMsg}</p> : null}
      {error ? <p className="error">{error}</p> : null}

      <div className="go-live-platforms">
        {LIVE_PLATFORMS.map((p) => {
          const on = selected.includes(p.id);
          return (
            <button
              key={p.id}
              type="button"
              className={`btn ${on ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => togglePlatform(p.id)}
              disabled={streaming}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      <div className="go-live-edit-tabs">
        {selected.map((id) => (
          <button
            key={id}
            type="button"
            className={`btn ${editPlatform === id ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setEditPlatform(id)}
          >
            Edit {LIVE_PLATFORMS.find((p) => p.id === id)?.label}
          </button>
        ))}
      </div>

      <form className="profile-form-grid" onSubmit={onSave}>
        <label>
          Preset name
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            disabled={streaming}
          />
        </label>
        <label>
          {meta.urlHint}
          <input
            value={rtmpUrl}
            onChange={(e) => setRtmpUrl(e.target.value)}
            placeholder={meta.defaultUrl}
            disabled={streaming}
            autoComplete="off"
          />
        </label>
        <label>
          {meta.keyHint}
          <input
            value={streamKey}
            onChange={(e) => setStreamKey(e.target.value)}
            type="password"
            disabled={streaming}
            autoComplete="off"
          />
        </label>
        <label>
          Stream title (saved locally)
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            disabled={streaming}
          />
        </label>
        <div className="go-live-quality">
          <span className="muted">Quality</span>
          <button
            type="button"
            className={`btn ${quality === '720' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => {
              setQuality('720');
              saveLiveQuality('720');
            }}
            disabled={streaming}
          >
            720p
          </button>
          <button
            type="button"
            className={`btn ${quality === '1080' ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => {
              setQuality('1080');
              saveLiveQuality('1080');
            }}
            disabled={streaming}
          >
            1080p
          </button>
        </div>
        <div className="profile-actions">
          <button className="btn btn-ghost" type="submit" disabled={saving || streaming}>
            {saving ? 'Saving…' : 'Save keys'}
          </button>
          {streaming ? (
            <button
              className="btn btn-primary"
              type="button"
              disabled={starting}
              onClick={() => void onEnd()}
            >
              {starting ? 'Stopping…' : 'End stream'}
            </button>
          ) : (
            <button
              className="btn btn-primary"
              type="button"
              disabled={starting || !ffmpegOk || !canUseDesktopLive()}
              onClick={() => void onGoLive()}
            >
              {starting ? 'Starting…' : 'Go Live'}
            </button>
          )}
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
                className={`btn ${presetId === p.id ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => applyPreset(p)}
                disabled={streaming}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
