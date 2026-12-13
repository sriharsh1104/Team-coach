import { FormEvent, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { GoogleSignInButton } from '../../auth/GoogleSignInButton';
import { PasswordField } from '../../auth/PasswordField';
import { useAuth } from '../../auth/AuthContext';
import { extractInviteToken, savePendingInvite } from '../../auth/invitePending';
import { postAuthPath } from '../../auth/postAuthPath';
import { SesLoader } from '../../ui/SesLoader';

const GUILD_HOME = '/guild';

function errorMessage(err: unknown, fallback: string) {
  const msg = (err as { response?: { data?: { message?: string | string[] } } })
    ?.response?.data?.message;
  return Array.isArray(msg) ? msg.join(', ') : msg?.toString() || fallback;
}

/** Public sign-in card — login only (no signup). Used on Home + Guild tabs. */
export function GuildLoginTab() {
  const { login, loginWithGoogle, user, org } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const resetSuccess = Boolean(
    (location.state as { passwordResetSuccess?: boolean } | null)
      ?.passwordResetSuccess,
  );

  useEffect(() => {
    // Invite deep-links still stash the token so join runs after sign-in.
    const invite = extractInviteToken(searchParams.get('invite') || '');
    const ref = searchParams.get('ref')?.trim() || undefined;
    const seat =
      searchParams.get('seat') === 'roster' ? ('roster' as const) : undefined;
    if (invite) savePendingInvite(invite, ref, seat);
  }, [searchParams]);

  if (user) {
    return (
      <div className="guild-login-card">
        <p className="landing-section-lead">
          You&apos;re signed in as {user.name}. Guild membership stays separate
          from the esports roster.
        </p>
        <button
          type="button"
          className="landing-cta"
          onClick={() => navigate(org && !org.isOwner ? '/app' : GUILD_HOME)}
        >
          {org && !org.isOwner ? 'Open team' : 'Open guild'}
        </button>
      </div>
    );
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const challenge = await login(email.trim(), password);
      if ('requiresEmailVerification' in challenge) {
        navigate('/verify-email', {
          state: {
            challengeToken: challenge.challengeToken,
            email,
            next: GUILD_HOME,
          },
        });
        return;
      }
      if ('requiresTwoFactor' in challenge) {
        navigate('/2fa', {
          state: { challengeToken: challenge.challengeToken, next: GUILD_HOME },
        });
        return;
      }
      navigate(postAuthPath(challenge.user, challenge.org));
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
      const challenge = await loginWithGoogle(idToken);
      if ('requiresTwoFactor' in challenge) {
        navigate('/2fa', {
          state: { challengeToken: challenge.challengeToken, next: GUILD_HOME },
        });
        return;
      }
      navigate(postAuthPath(challenge.user, challenge.org));
    } catch (err: unknown) {
      setError(errorMessage(err, 'Google sign-in failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="guild-login-card">
      <div className="auth-mode-copy">
        <h2>Welcome back</h2>
        <p className="landing-section-lead">
          Sign in to your guild. This does not add you to the esports roster.
        </p>
      </div>

      <form className="team-login-form" onSubmit={onSubmit}>
        <div className="field">
          <label htmlFor="guild-email">Email</label>
          <input
            id="guild-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>
        <PasswordField
          id="guild-password"
          label="Password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          required
        />
        <p className="auth-footer team-login-forgot">
          <Link to="/forgot-password">Forgot password?</Link>
        </p>
        {resetSuccess ? (
          <p className="muted">Password reset — sign in with your new password.</p>
        ) : null}
        {error ? <p className="error">{error}</p> : null}
        <button className="landing-cta" type="submit" disabled={busy}>
          Sign in
        </button>

        <p className="team-auth-or">or</p>
        <GoogleSignInButton
          disabled={busy}
          onCredential={onGoogle}
          onError={setError}
        />
      </form>
      {busy ? <SesLoader label="Signing in" /> : null}
    </div>
  );
}
