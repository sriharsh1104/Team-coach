import { useCallback, useEffect, useRef, useState } from 'react';
import {
  canUseDesktopLive,
  getDesktopLiveStatus,
  stopDesktopLive,
} from './desktopLive';

function formatElapsed(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** App-wide LIVE chip so the timer stays visible after Go Live starts. */
export function DesktopLiveWidget() {
  const desktop = canUseDesktopLive();
  const [streaming, setStreaming] = useState(false);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [busy, setBusy] = useState(false);
  const startedAt = useRef<number | null>(null);
  const capturing = streaming || recording;

  const refresh = useCallback(async () => {
    if (!desktop) return;
    try {
      const status = await getDesktopLiveStatus();
      setStreaming(status.streaming);
      setRecording(status.recording);
    } catch {
      setStreaming(false);
      setRecording(false);
    }
  }, [desktop]);

  useEffect(() => {
    if (!desktop) return;
    void refresh();
    const onChange = () => {
      void refresh();
    };
    window.addEventListener('sacred-desktop-live', onChange);
    const id = window.setInterval(() => {
      void refresh();
    }, 2000);
    return () => {
      window.removeEventListener('sacred-desktop-live', onChange);
      window.clearInterval(id);
    };
  }, [desktop, refresh]);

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

  if (!desktop || !capturing) return null;

  return (
    <>
      <span className="sr-only" role="status">
        {recording && !streaming ? 'Recording' : 'Live'}
      </span>
      <div className="go-live-widget">
        <span className="go-live-widget-dot" aria-hidden="true" />
        <strong>{recording && !streaming ? 'REC' : 'LIVE'}</strong>
        <time dateTime={`PT${elapsed}S`}>{formatElapsed(elapsed)}</time>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void stopDesktopLive()
              .then(() => {
                window.dispatchEvent(new Event('sacred-desktop-live'));
                return refresh();
              })
              .finally(() => setBusy(false));
          }}
        >
          {busy ? 'Stopping…' : 'End'}
        </button>
      </div>
    </>
  );
}
