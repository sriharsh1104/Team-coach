import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

type PermKey = 'microphone' | 'camera' | 'notifications';

const PERMS: Array<{
  key: PermKey;
  title: string;
  why: string;
  queryName: PermissionName | 'notifications';
}> = [
  {
    key: 'microphone',
    title: 'Microphone',
    why: 'Needed for Team Voice, Guild Voice, and Direct Voice.',
    queryName: 'microphone',
  },
  {
    key: 'camera',
    title: 'Camera',
    why: 'Optional video in voice channels.',
    queryName: 'camera',
  },
  {
    key: 'notifications',
    title: 'Notifications',
    why: 'Browser alerts for messages and calls when the tab is in the background.',
    queryName: 'notifications',
  },
];

type State = 'granted' | 'denied' | 'prompt' | 'unknown';

async function readState(queryName: PermissionName | 'notifications'): Promise<State> {
  if (queryName === 'notifications') {
    if (!('Notification' in window)) return 'unknown';
    const n = Notification.permission;
    if (n === 'granted') return 'granted';
    if (n === 'denied') return 'denied';
    return 'prompt';
  }
  if (!navigator.permissions?.query) return 'unknown';
  try {
    const status = await navigator.permissions.query({
      name: queryName as PermissionName,
    });
    if (status.state === 'granted') return 'granted';
    if (status.state === 'denied') return 'denied';
    return 'prompt';
  } catch {
    return 'unknown';
  }
}

export function PermissionsPage() {
  const [states, setStates] = useState<Record<PermKey, State>>({
    microphone: 'unknown',
    camera: 'unknown',
    notifications: 'unknown',
  });
  const [busy, setBusy] = useState<PermKey | null>(null);
  const [hint, setHint] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const next: Record<PermKey, State> = {
      microphone: 'unknown',
      camera: 'unknown',
      notifications: 'unknown',
    };
    for (const p of PERMS) {
      next[p.key] = await readState(p.queryName);
    }
    setStates(next);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function onAllow(key: PermKey) {
    setBusy(key);
    setHint(null);
    try {
      if (key === 'notifications') {
        if (!('Notification' in window)) {
          setHint('Notifications are not supported in this browser.');
          return;
        }
        const result = await Notification.requestPermission();
        if (result !== 'granted') {
          setHint(
            'Notifications blocked — enable them in your browser site settings.',
          );
        }
      } else {
        const constraints =
          key === 'microphone'
            ? { audio: true, video: false }
            : { audio: false, video: true };
        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        stream.getTracks().forEach((t) => t.stop());
      }
    } catch {
      setHint(
        `Could not enable ${key}. Check the lock icon in the address bar or browser site settings.`,
      );
    } finally {
      setBusy(null);
      await refresh();
    }
  }

  return (
    <>
      <div className="topbar">
        <div>
          <h1>Permissions</h1>
          <p>Browser mic, camera, and notifications</p>
        </div>
      </div>
      <div className="content settings-page">
        <p className="auth-footer" style={{ marginTop: 0 }}>
          <Link to="/settings">← Settings</Link>
        </p>
        <p className="muted">
          Asked when you use voice or notifications. Allow here, or open
          browser site settings to turn something off.
        </p>
        {hint ? <p className="error">{hint}</p> : null}
        <div className="settings-group">
          {PERMS.map((p, index) => {
            const granted = states[p.key] === 'granted';
            return (
              <div
                key={p.key}
                className={`settings-perm-row${
                  index === PERMS.length - 1 ? ' last' : ''
                }`}
              >
                <span
                  className={`settings-perm-dot${granted ? ' on' : ''}`}
                  aria-hidden
                />
                <div className="settings-row-body">
                  <span className="settings-row-label">{p.title}</span>
                  <span className="settings-row-sub">{p.why}</span>
                </div>
                {granted ? (
                  <span className="settings-row-value">On</span>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={busy === p.key}
                    onClick={() => void onAllow(p.key)}
                  >
                    {busy === p.key ? '…' : 'Allow'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
