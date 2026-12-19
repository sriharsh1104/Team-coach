import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import {
  listTryouts,
  markTryoutReviewed,
  type TryoutApplication,
} from '../api/tryouts';
import { roleLabel } from '../api/roles';
import { useAuth } from '../auth/AuthContext';
import { ListSkeleton } from '../ui/ListSkeleton';

function errorMessage(err: unknown, fallback: string) {
  const msg = (err as { response?: { data?: { message?: string | string[] } } })
    ?.response?.data?.message;
  return Array.isArray(msg) ? msg.join(', ') : msg?.toString() || fallback;
}

function formatWhen(iso: string) {
  return new Date(iso).toLocaleString();
}

/** Org owner inbox for public tryout applications. */
export function TryoutsPage() {
  const { org } = useAuth();
  const [rows, setRows] = useState<TryoutApplication[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await listTryouts());
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Could not load tryout requests'));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!org?.isOwner) return <Navigate to="/app" replace />;

  const pending = rows?.filter((r) => r.status === 'PENDING').length ?? 0;

  return (
    <>
      <div className="topbar">
        <div>
          <h1>Tryout requests</h1>
          <p>
            Applications from the public Apply for tryouts form
            {rows ? ` · ${pending} pending` : ''}.
          </p>
        </div>
      </div>
      <div className="content">
        {error ? <p className="error">{error}</p> : null}
        {rows === null && !error ? <ListSkeleton rows={5} /> : null}
        {rows?.length === 0 ? (
          <p className="muted">No tryout requests yet.</p>
        ) : null}
        <div className="tryout-inbox">
          {rows?.map((row) => (
            <article
              key={row.id}
              className={`tryout-card${row.status === 'REVIEWED' ? ' reviewed' : ''}`}
            >
              <header>
                <div>
                  <h2>{row.ign}</h2>
                  <p className="muted">{row.realName}</p>
                </div>
                <span className="tryout-status">
                  {row.status === 'PENDING' ? 'Pending' : 'Reviewed'}
                </span>
              </header>
              <dl>
                <div>
                  <dt>Email</dt>
                  <dd>
                    <a href={`mailto:${row.email}`}>{row.email}</a>
                  </dd>
                </div>
                <div>
                  <dt>Contact</dt>
                  <dd>
                    <a href={`tel:${row.contact}`}>{row.contact}</a>
                  </dd>
                </div>
                <div>
                  <dt>UID</dt>
                  <dd>{row.uid}</dd>
                </div>
                <div>
                  <dt>Role</dt>
                  <dd>{roleLabel(row.role)}</dd>
                </div>
                <div>
                  <dt>Gameplay clips</dt>
                  <dd>
                    <a href={row.clipsUrl} target="_blank" rel="noopener noreferrer">
                      {row.clipsUrl}
                    </a>
                  </dd>
                </div>
                <div>
                  <dt>Applied</dt>
                  <dd>{formatWhen(row.createdAt)}</dd>
                </div>
              </dl>
              {row.status === 'PENDING' ? (
                <button
                  type="button"
                  className="btn"
                  disabled={busyId === row.id}
                  onClick={async () => {
                    setBusyId(row.id);
                    try {
                      const next = await markTryoutReviewed(row.id);
                      setRows((prev) =>
                        prev?.map((item) => (item.id === next.id ? next : item)) ??
                        prev,
                      );
                    } catch (err) {
                      setError(errorMessage(err, 'Could not update that request'));
                    } finally {
                      setBusyId(null);
                    }
                  }}
                >
                  Mark reviewed
                </button>
              ) : null}
            </article>
          ))}
        </div>
      </div>
    </>
  );
}
