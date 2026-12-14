import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { resolveMediaUrl } from '../api/client';
import * as orgApi from '../api/org';
import * as staffApi from '../api/staff';
import type { StaffRole, StaffRow } from '../api/staff';
import { useAuth } from '../auth/AuthContext';
import { EditorBadge, ManagerBadge } from '../ui/GameBadge';
import { visibleNameBadges } from '../ui/nameBadges';
import { AppDialog } from '../ui/AppDialog';
import { ListSkeleton } from '../ui/ListSkeleton';

type Pickable = { userId: string; name: string };

function initials(name: string) {
  return (name.trim()[0] ?? '?').toUpperCase();
}

function apiMessage(err: unknown, fallback: string) {
  return (
    (err as { response?: { data?: { message?: string } } })?.response?.data
      ?.message || fallback
  );
}

/**
 * Org employees — everyone can see Managers and Editors.
 * Only the owner assigns or removes a role.
 */
export function EmployeesPage() {
  const { org } = useAuth();
  const isOwner = !!org?.isOwner;
  const [rows, setRows] = useState<StaffRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showAdd, setShowAdd] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await staffApi.listStaff());
      setError(null);
    } catch (err) {
      setError(apiMessage(err, 'Could not load employees'));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onRemove = async (row: StaffRow) => {
    const label = row.role === 'MANAGER' ? 'manager' : 'editor';
    if (!window.confirm(`Remove ${row.name} as ${label}?`)) return;
    setBusy(true);
    try {
      await staffApi.removeStaff(row.userId);
      setRows((prev) => prev?.filter((r) => r.userId !== row.userId) ?? prev);
    } catch (err) {
      setError(apiMessage(err, 'Could not remove role'));
    } finally {
      setBusy(false);
    }
  };

  const managers = rows?.filter((r) => r.role === 'MANAGER') ?? [];
  const editors = rows?.filter((r) => r.role === 'EDITOR') ?? [];

  return (
    <>
      <div className="topbar">
        <div>
          <h1>Employees</h1>
          <p>Managers and editors for this org.</p>
        </div>
        {isOwner ? (
          <button type="button" className="btn" onClick={() => setShowAdd(true)}>
            Assign Role
          </button>
        ) : null}
      </div>
      <div className="content">
        {error ? <p className="error">{error}</p> : null}
        {rows === null && !error ? <ListSkeleton rows={6} /> : null}
        {rows ? (
          <>
            <StaffBlock
              title="Managers"
              rows={managers}
              isOwner={isOwner}
              busy={busy}
              onRemove={onRemove}
            />
            <StaffBlock
              title="Editors"
              rows={editors}
              isOwner={isOwner}
              busy={busy}
              onRemove={onRemove}
            />
            {rows.length === 0 ? (
              <p className="muted">
                {isOwner
                  ? 'No employees yet. Assign a manager or editor.'
                  : 'No employees yet.'}
              </p>
            ) : null}
          </>
        ) : null}
      </div>
      {isOwner && showAdd ? (
        <AssignDialog
          onClose={() => setShowAdd(false)}
          onAssigned={(row) => {
            setShowAdd(false);
            setRows((prev) => {
              const rest = (prev ?? []).filter((r) => r.userId !== row.userId);
              return [...rest, row];
            });
          }}
        />
      ) : null}
    </>
  );
}

function StaffBlock({
  title,
  rows,
  isOwner,
  busy,
  onRemove,
}: {
  title: string;
  rows: StaffRow[];
  isOwner: boolean;
  busy: boolean;
  onRemove: (row: StaffRow) => void;
}) {
  if (rows.length === 0) return null;
  return (
    <section className="panel" aria-label={title}>
      <h2 className="profile-section-title">{title}</h2>
      <div className="list">
        {rows.map((row) => {
          const badges = visibleNameBadges({
            staffRole: row.role,
            showManagerBadge: row.showManagerBadge,
            showEditorBadge: row.showEditorBadge,
          });
          const photo = resolveMediaUrl(row.avatarUrl);
          return (
            <div key={row.userId} className="list-row">
              {photo ? (
                <img src={photo} alt="" className="avatar" width={40} height={40} />
              ) : (
                <span className="avatar" aria-hidden="true">
                  {initials(row.name)}
                </span>
              )}
              <div>
                <strong className="name-with-badge">
                  {badges.manager ? <ManagerBadge /> : null}
                  {badges.editor ? <EditorBadge /> : null}
                  <span>{row.name}</span>
                </strong>
                <span className="muted">
                  {row.role === 'MANAGER' ? 'Manager' : 'Editor'}
                </span>
              </div>
              {isOwner ? (
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={busy}
                  onClick={() => void onRemove(row)}
                >
                  Remove
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function AssignDialog({
  onClose,
  onAssigned,
}: {
  onClose: () => void;
  onAssigned: (row: StaffRow) => void;
}) {
  const [members, setMembers] = useState<Pickable[] | null>(null);
  const [userId, setUserId] = useState('');
  const [role, setRole] = useState<StaffRole>('MANAGER');
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const found = new Map<string, Pickable>();
    void Promise.all([
      orgApi
        .getMyOrg()
        .then((detail) =>
          detail.members?.forEach((m) =>
            found.set(m.userId, { userId: m.userId, name: m.name }),
          ),
        )
        .catch(() => {}),
      orgApi
        .getMyGuild()
        .then((detail) =>
          detail.members?.forEach((m) =>
            found.set(m.userId, { userId: m.userId, name: m.name }),
          ),
        )
        .catch(() => {}),
    ]).then(() => setMembers([...found.values()]));
  }, []);

  const filtered = useMemo(() => {
    if (!members) return [];
    const q = query.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) => m.name.toLowerCase().includes(q));
  }, [members, query]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!userId) return;
    setSaving(true);
    setError(null);
    try {
      const row = await staffApi.assignStaff(userId, role);
      onAssigned(row);
    } catch (err) {
      setError(apiMessage(err, 'Could not assign role'));
      setSaving(false);
    }
  }

  return (
    <AppDialog open onClose={onClose} title="Assign Role">
      <form onSubmit={(e) => void onSubmit(e)}>
        <p className="muted">Pick a member, then choose Manager or Editor.</p>
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : null}
        <search>
          <label htmlFor="staff-search">Search</label>
          <input
            id="staff-search"
            name="q"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search members"
            autoFocus
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
          />
        </search>
        <label htmlFor="staff-member">Member</label>
        <select
          id="staff-member"
          name="userId"
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
          required
          aria-invalid={error ? true : undefined}
        >
          <option value="">Choose someone</option>
          {filtered.map((m) => (
            <option key={m.userId} value={m.userId}>
              {m.name}
            </option>
          ))}
        </select>
        <fieldset>
          <legend>Role</legend>
          <input
            id="staff-role-manager"
            type="radio"
            name="staff-role"
            value="MANAGER"
            checked={role === 'MANAGER'}
            onChange={() => setRole('MANAGER')}
          />
          <label htmlFor="staff-role-manager">Manager</label>
          <input
            id="staff-role-editor"
            type="radio"
            name="staff-role"
            value="EDITOR"
            checked={role === 'EDITOR'}
            onChange={() => setRole('EDITOR')}
          />
          <label htmlFor="staff-role-editor">Editor</label>
        </fieldset>
        <div className="dialog-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn" disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </AppDialog>
  );
}
