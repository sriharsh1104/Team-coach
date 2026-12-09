import { FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import * as orgApi from '../api/org';
import { useAuth } from '../auth/AuthContext';
import { extractInviteToken } from '../auth/invitePending';
import { SesLoader } from '../ui/SesLoader';

export function OrgChoicePage() {
  return (
    <div className="auth-shell">
      <div className="auth-card">
        <h1 className="brand">Join your org</h1>
        <p className="auth-sub">
          Create a new Sacred Esports workspace or join with an org code.
        </p>
        <Link className="btn btn-primary" to="/org/create" style={{ textDecoration: 'none' }}>
          Create org
        </Link>
        <div style={{ height: 10 }} />
        <Link className="btn btn-ghost" to="/org/join" style={{ width: '100%', justifyContent: 'center' }}>
          Join with code
        </Link>
      </div>
    </div>
  );
}

export function CreateOrgPage() {
  const {
    setOrg,
    pendingOrgCreation,
    setPendingOrgCreation,
    refreshUser,
  } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [freeFireGuildId, setFreeFireGuildId] = useState('');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await orgApi.createOrg(name.trim(), {
        freeFireGuildId: freeFireGuildId.trim() || undefined,
      });
      if (orgApi.isOrgCreationPending(result)) {
        setPendingOrgCreation({
          id: result.id,
          name: result.name,
          game: result.game,
          freeFireGuildId: result.freeFireGuildId,
          status: result.status,
          createdAt: result.createdAt,
        });
        if (logoFile) {
          try {
            await orgApi.uploadPendingOrgLogo(logoFile);
          } catch {
            /* request still pending without logo */
          }
        }
        return;
      }
      setOrg({
        id: result.id,
        name: result.name,
        role: result.myRole,
        isOwner: result.isOwner,
      });
      if (logoFile) {
        try {
          await orgApi.uploadOwnerDefaultLogo(logoFile);
        } catch {
          /* org exists; owner can set photos in chat settings */
        }
      }
      navigate('/guild');
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string | string[] } } })
          ?.response?.data?.message;
      setError(
        Array.isArray(msg) ? msg.join(', ') : msg?.toString() || 'Create failed',
      );
    } finally {
      setBusy(false);
    }
  }

  if (pendingOrgCreation) {
    return (
      <div className="auth-shell">
        <div className="auth-card">
          <h1 className="brand">Request pending</h1>
          <p className="auth-sub">
            “{pendingOrgCreation.name}” was sent to a platform admin. If they
            approve, your org goes live. If they reject, this account will be
            banned.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void refreshUser().finally(() => setBusy(false));
            }}
          >
            {busy ? 'Checking…' : 'Check status'}
          </button>
          <p className="auth-footer">
            <Link to="/org">Back</Link>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-shell">
      <form className="auth-card" onSubmit={onSubmit}>
        <h1 className="brand">Create org</h1>
        <p className="auth-sub">
          Submit for admin approval. Optional logo becomes the default for
          Team, Guild, and Organization chat — change each later in chat
          settings.
        </p>
        <div className="field">
          <label htmlFor="orgLogo">Logo (optional)</label>
          <input
            id="orgLogo"
            type="file"
            accept="image/*"
            onChange={(e) => setLogoFile(e.target.files?.[0] ?? null)}
          />
        </div>
        <div className="field">
          <label htmlFor="orgName">Org name</label>
          <input
            id="orgName"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="ffGuildId">Free Fire guild ID (optional)</label>
          <input
            id="ffGuildId"
            inputMode="numeric"
            pattern="[0-9]*"
            value={freeFireGuildId}
            onChange={(e) =>
              setFreeFireGuildId(e.target.value.replace(/\D/g, ''))
            }
            placeholder="e.g. 3015174327"
          />
        </div>
        {error ? <p className="error">{error}</p> : null}
        <button className="btn btn-primary" type="submit" disabled={busy}>
          Request org
        </button>
        <p className="auth-footer">
          <Link to="/org">Back</Link>
        </p>
      </form>
      {busy ? <SesLoader label="Submitting request" /> : null}
    </div>
  );
}

export function JoinOrgPage() {
  const { setGuild, setOrg } = useAuth();
  const navigate = useNavigate();
  const [orgCode, setOrgCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [requestedOrgName, setRequestedOrgName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const trimmed = orgCode.trim();
      const token = extractInviteToken(trimmed);
      const looksLikeOrgCode =
        trimmed.length === 8 && !/[/:.]/.test(trimmed);
      const rosterSeat = /[?&]seat=roster(?:&|$)/.test(trimmed);

      if (rosterSeat) {
        const joined = await orgApi.joinOrg(
          looksLikeOrgCode
            ? { rosterCode: trimmed.toUpperCase() }
            : { referralToken: token || trimmed },
        );
        setOrg({
          id: joined.id,
          name: joined.name,
          role: joined.myRole,
          isOwner: joined.isOwner,
        });
        setGuild({ id: joined.id, name: joined.name, role: 'MEMBER' });
        navigate('/app');
      } else if (looksLikeOrgCode) {
        try {
          const joined = await orgApi.joinGuild({
            orgCode: trimmed.toUpperCase(),
          });
          if (joined.status === 'ALREADY_MEMBER') {
            setGuild({ id: joined.id, name: joined.name, role: joined.role });
            navigate('/guild');
          } else {
            setRequestedOrgName(joined.name);
          }
        } catch (err: unknown) {
          const status = (err as { response?: { status?: number } })?.response
            ?.status;
          if (status !== 404) throw err;
          const joined = await orgApi.joinOrg({
            rosterCode: trimmed.toUpperCase(),
          });
          setOrg({
            id: joined.id,
            name: joined.name,
            role: joined.myRole,
            isOwner: joined.isOwner,
          });
          setGuild({ id: joined.id, name: joined.name, role: 'MEMBER' });
          navigate('/app');
        }
      } else {
        const joined = await orgApi.joinGuild({
          referralToken: token || trimmed,
        });
        if (joined.status === 'ALREADY_MEMBER') {
          setGuild({ id: joined.id, name: joined.name, role: joined.role });
          navigate('/guild');
        } else {
          setRequestedOrgName(joined.name);
        }
      }
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string | string[] } } })
          ?.response?.data?.message;
      setError(
        Array.isArray(msg) ? msg.join(', ') : msg?.toString() || 'Join failed',
      );
    } finally {
      setBusy(false);
    }
  }

  if (requestedOrgName) {
    return (
      <div className="auth-shell">
        <div className="auth-card">
          <h1 className="brand">Request sent</h1>
          <p>
            Your request to join {requestedOrgName} is waiting on the owner to
            accept it. You&apos;ll be let in as soon as they do.
          </p>
          <p className="auth-footer">
            <Link to="/org">Back</Link>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-shell">
      <form className="auth-card" onSubmit={onSubmit}>
        <h1 className="brand">Join</h1>
        <div className="field">
          <label htmlFor="code">Guild / roster invite link or code</label>
          <input
            id="code"
            value={orgCode}
            onChange={(e) => setOrgCode(e.target.value)}
            placeholder="8-char code or /join/… link"
            required
          />
        </div>
        {error ? <p className="error">{error}</p> : null}
        <button className="btn btn-primary" type="submit" disabled={busy}>
          Join
        </button>
        <p className="auth-footer">
          <Link to="/org">Back</Link>
        </p>
      </form>
      {busy ? <SesLoader label="Joining" /> : null}
    </div>
  );
}
