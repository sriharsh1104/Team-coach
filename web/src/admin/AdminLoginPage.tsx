import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { GoogleSignInButton } from '../auth/GoogleSignInButton';
import { PasswordField } from '../auth/PasswordField';
import { useAuth } from '../auth/AuthContext';
import { SesLoader } from '../ui/SesLoader';
import { ADMIN_DENIED_KEY, ADMIN_DENIED_MESSAGE } from './adminHost';

function errorMessage(err: unknown, fallback: string) {
  const msg = (err as { response?: { data?: { message?: string | string[] } } })
    ?.response?.data?.message;
  return Array.isArray(msg) ? msg.join(', ') : msg?.toString() || fallback;
}

/** Admin host sign-in. No signup. The API refuses every non-admin account. */
export function AdminLoginPage() {
  const { login, loginWithGoogle } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(() => {
    if (sessionStorage.getItem(ADMIN_DENIED_KEY) !== '1') return null;
    sessionStorage.removeItem(ADMIN_DENIED_KEY);
    return ADMIN_DENIED_MESSAGE;
  });
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const challenge = await login(email.trim(), password, {
        adminPortal: true,
      });
      if ('requiresEmailVerification' in challenge) {
        navigate('/verify-email', {
          state: { challengeToken: challenge.challengeToken, email },
        });
        return;
      }
      if ('requiresTwoFactor' in challenge) {
        navigate('/2fa', {
          state: {
            challengeToken: challenge.challengeToken,
            next: '/organization/dashboard',
          },
        });
        return;
      }
      navigate('/organization/dashboard');
    } catch (err: unknown) {
      setError(errorMessage(err, 'Login failed'));
    } finally {
      setBusy(false);
    }
  }

  async function onGoogle(idToken: string) {
    setError(null);
    setBusy(true);
    try {
      const challenge = await loginWithGoogle(idToken, { adminPortal: true });
      if ('requiresTwoFactor' in challenge) {
        navigate('/2fa', {
          state: {
            challengeToken: challenge.challengeToken,
            next: '/organization/dashboard',
          },
        });
        return;
      }
      navigate('/organization/dashboard');
    } catch (err: unknown) {
      setError(errorMessage(err, 'Google sign-in failed'));
    } finally {
      setBusy(false);
    }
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
        <h2 className="auth-title">Admin</h2>

        <form className="team-login-form" onSubmit={onSubmit}>
          <div className="field">
            <label htmlFor="admin-email">Email</label>
            <input
              id="admin-email"
              name="email"
              type="email"
              autoComplete="username"
              spellCheck={false}
              enterKeyHint="next"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <PasswordField
            id="admin-password"
            name="password"
            label="Password"
            autoComplete="current-password"
            enterKeyHint="done"
            value={password}
            onChange={setPassword}
            required
          />
          <p className="auth-footer team-login-forgot">
            <Link to="/forgot-password">Forgot password?</Link>
          </p>
          {error ? <p className="error">{error}</p> : null}
          <button className="landing-cta" type="submit" disabled={busy}>
            Sign in
          </button>
        </form>

        <p className="team-auth-or">or</p>
        <GoogleSignInButton
          disabled={busy}
          onCredential={onGoogle}
          onError={setError}
        />
        {busy ? <SesLoader label="Signing in" /> : null}
      </div>
    </div>
  );
}
