import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { openUrl } from '@tauri-apps/plugin-opener';

const STATE_BYTES = 24;
const PUBLIC_SITE = 'https://www.sacredesports.com';

function randomState() {
  const bytes = new Uint8Array(STATE_BYTES);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Bridge page origin: Vite during `tauri dev`, otherwise the live website. */
export function desktopGoogleBridgeOrigin() {
  if (import.meta.env.DEV) {
    return window.location.origin;
  }
  return PUBLIC_SITE;
}

export function desktopGoogleBridgeUrl(port: number, state: string) {
  const url = new URL('/desktop-google', desktopGoogleBridgeOrigin());
  url.searchParams.set('port', String(port));
  url.searchParams.set('state', state);
  return url.toString();
}

/**
 * Opens Google sign-in in the system browser (where GIS allows the website
 * origin) and waits for the ID token on a local loopback callback.
 */
export async function requestDesktopGoogleIdToken(): Promise<string> {
  const state = randomState();
  const started = await invoke<{ port: number }>('google_auth_start', { state });
  const wait = invoke<string>('google_auth_wait');
  try {
    await openUrl(desktopGoogleBridgeUrl(started.port, state));
    const idToken = await wait;
    try {
      const win = getCurrentWindow();
      await win.unminimize();
      await win.setFocus();
    } catch {
      // Focus is best-effort; login can still complete.
    }
    return idToken;
  } catch (err) {
    await invoke('google_auth_cancel').catch(() => undefined);
    throw err;
  }
}

export function desktopGoogleErrorMessage(err: unknown) {
  if (typeof err === 'string' && err.trim()) return err;
  if (err instanceof Error && err.message.trim()) return err.message;
  return 'Google sign-in failed';
}
