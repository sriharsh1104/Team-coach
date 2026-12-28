import { FormEvent, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { GoogleSignInButton } from '../auth/GoogleSignInButton';
import { isDesktopApp } from '../lib/platform';

function parsePort(raw: string | null) {
  if (!raw) return null;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return port;
}

function parseState(raw: string | null) {
  const state = raw?.trim() ?? '';
  if (state.length < 32 || state.length > 128) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(state)) return null;
  return state;
}

/**
 * System-browser bridge for the Tauri desktop app. Google Identity Services
 * can run here because this page is served from an authorized https origin.
 * The ID token is posted to the desktop app's loopback listener — never put
 * in the URL.
 */
export function DesktopGooglePage() {
  const [params] = useSearchParams();
  const port = parsePort(params.get('port'));
  const state = parseState(params.get('state'));
  const formRef = useRef<HTMLFormElement>(null);
  const tokenRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const ready = port !== null && state !== null;
  const action = useMemo(
    () => (port ? `http://127.0.0.1:${port}/google-callback` : ''),
    [port],
  );

  async function onCredential(idToken: string) {
    if (!state || !action) return;
    setBusy(true);
    setError(null);
    try {
      // Loopback is a potentially trustworthy origin, so HTTPS pages may
      // fetch it. Form POST is the fallback if the browser blocks fetch.
      const res = await fetch(action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken, state }),
      });
      if (!res.ok) {
        throw new Error('Could not return to the desktop app');
      }
      setDone(true);
    } catch {
      if (tokenRef.current && formRef.current) {
        tokenRef.current.value = idToken;
        formRef.current.submit();
        return;
      }
      setError(
        'Could not return to the desktop app. Keep Sacred Esports open and try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  function onSubmit(e: FormEvent) {
    if (!ready) e.preventDefault();
  }

  if (isDesktopApp()) {
    return (
      <div className="auth-shell">
        <div className="auth-card">
          <h1 className="brand">
            Sacred <span>Esports</span>
          </h1>
          <h2 className="auth-title">Google sign-in</h2>
          <p className="muted">
            Finish Google sign-in in your system browser, then return to this
            app.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-shell">
      <div className="brand-watermark auth" aria-hidden="true">
        <img src="/sacred-logo-512.png" alt="" />
      </div>
      <div className="auth-card">
        <h1 className="brand">
          Sacred <span>Esports</span>
        </h1>
        <h2 className="auth-title">Google sign-in</h2>
        {done ? (
          <p className="muted" role="status">
            Google sign-in finished. You can close this tab and return to Sacred
            Esports.
          </p>
        ) : ready ? (
          <>
            <p className="landing-section-lead">
              Continue with Google to finish signing in to the desktop app.
            </p>
            <GoogleSignInButton
              disabled={busy}
              onCredential={(idToken) => void onCredential(idToken)}
              onError={setError}
            />
            <form
              ref={formRef}
              method="post"
              action={action}
              onSubmit={onSubmit}
              hidden
            >
              <input type="hidden" name="state" value={state ?? ''} />
              <input ref={tokenRef} type="hidden" name="idToken" defaultValue="" />
            </form>
            {busy ? (
              <p className="muted" role="status">
                Returning to the desktop app…
              </p>
            ) : null}
          </>
        ) : (
          <p className="muted">
            Open Google sign-in from the Sacred Esports desktop app. This page
            only finishes that flow.
          </p>
        )}
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
