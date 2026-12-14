import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { resolveMediaUrl } from '../api/client';
import * as ccApi from '../api/contentCreators';
import type { ContentCreatorRow } from '../api/contentCreators';
import * as orgApi from '../api/org';
import { GameId } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { CreatorBadge, EditorBadge, GameBadgeRow, ManagerBadge, OwnerBadge, ProBadge } from '../ui/GameBadge';
import { visibleNameBadges } from '../ui/nameBadges';
import { IconButton } from '../ui/IconButton';
import { ListSkeleton } from '../ui/ListSkeleton';
import { AppDialog } from '../ui/AppDialog';

const GAME_FILTERS: Array<{ id: 'all' | GameId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'FREE_FIRE', label: 'Free Fire' },
  { id: 'BGMI', label: 'BGMI' },
  { id: 'MOBILE_LEGENDS', label: 'Mobile Legends' },
  { id: 'LOL', label: 'League of Legends' },
];

function fmtMinutes(mins: number) {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

function initials(name: string) {
  return (name.trim()[0] ?? '?').toUpperCase();
}

/**
 * Org content-creator roster — everyone can browse; owner can add/remove.
 * Mirrors the mobile Content Creators screen for the web shell.
 */
export function ContentCreatorsPage() {
  const { org } = useAuth();
  const isOwner = !!org?.isOwner;
  const [filter, setFilter] = useState<'all' | GameId>('all');
  const [rows, setRows] = useState<ContentCreatorRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showAdd, setShowAdd] = useState(false);

  const load = useCallback(async (next: 'all' | GameId) => {
    try {
      const list = await ccApi.listContentCreators(
        next === 'all' ? undefined : next,
      );
      setRows(list);
      setError(null);
    } catch (err) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data
          ?.message || 'Could not load content creators',
      );
    }
  }, []);

  useEffect(() => {
    void load(filter);
  }, [filter, load]);

  const onRemove = async (row: ContentCreatorRow) => {
    if (!window.confirm(`Remove ${row.name} from content creators?`)) return;
    setBusy(true);
    try {
      await ccApi.removeContentCreator(row.userId);
      setRows((prev) => prev?.filter((r) => r.userId !== row.userId) ?? prev);
    } catch (err) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data
          ?.message || 'Could not remove',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="topbar">
        <div>
          <h1>Content Creators</h1>
          <p>Who goes live for the org — sessions and live time from Go Live.</p>
        </div>
        {isOwner ? (
          <IconButton
            icon="plus"
            label="Add creator"
            onClick={() => setShowAdd(true)}
          />
        ) : null}
      </div>

      <div className="content">
        <div className="cc-filters" role="tablist" aria-label="Filter by game">
          {GAME_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={filter === f.id}
              className={`cc-filter${filter === f.id ? ' active' : ''}`}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        {error ? <p className="error">{error}</p> : null}

        {rows === null ? (
          <ListSkeleton rows={6} />
        ) : rows.length === 0 ? (
          <p className="muted">
            {isOwner
              ? 'No content creators yet — add one from your roster or guild.'
              : 'No content creators here yet.'}
          </p>
        ) : (
          <div className="list">
            {rows.map((row) => {
              const src = resolveMediaUrl(row.avatarUrl);
              const stats = row.stats ?? ccApi.emptyCreatorStats();
              return (
                <div key={row.id} className="list-row cc-row">
                  <Link
                    to={`/app/content-creators/${row.userId}`}
                    className="cc-row-main"
                  >
                    <span className="games-avatar">
                      {src ? (
                        <img src={src} alt="" />
                      ) : (
                        <span>{initials(row.name)}</span>
                      )}
                    </span>
                    <div className="cc-row-copy">
                      <strong className="cc-row-name">
                        {row.name}
                        {visibleNameBadges({ ...row, isContentCreator: true }).creator ? (
                          <CreatorBadge />
                        ) : null}
                        {visibleNameBadges({ ...row, isContentCreator: true }).pro ? (
                          <ProBadge />
                        ) : null}
                        {visibleNameBadges({ ...row, isContentCreator: true }).owner ? (
                          <OwnerBadge />
                        ) : null}
                        {visibleNameBadges({ ...row, isContentCreator: true }).manager ? (
                          <ManagerBadge />
                        ) : null}
                        {visibleNameBadges({ ...row, isContentCreator: true }).editor ? (
                          <EditorBadge />
                        ) : null}
                      </strong>
                      <span className="muted">
                        {stats.totalSessions ?? 0} lives ·{' '}
                        {fmtMinutes(stats.totalMinutes ?? 0)} live
                      </span>
                    </div>
                    <div className="cc-stats">
                      <span>
                        <strong>{stats.totalSessions ?? 0}</strong>
                        <small>Lives</small>
                      </span>
                      <span>
                        <strong>{fmtMinutes(stats.totalMinutes ?? 0)}</strong>
                        <small>Live</small>
                      </span>
                    </div>
                  </Link>
                  {isOwner ? (
                    <IconButton
                      icon="person-remove"
                      label={`Remove ${row.name}`}
                      danger
                      disabled={busy}
                      onClick={() => void onRemove(row)}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {showAdd && isOwner ? (
        <AddCreatorDialog
          existingUserIds={rows?.map((r) => r.userId) ?? []}
          onClose={() => setShowAdd(false)}
          onAdded={(row) => {
            setShowAdd(false);
            setRows((prev) => {
              const safe = {
                ...row,
                stats: ccApi.normalizeCreatorStats(row.stats),
              };
              if (!prev) return [safe];
              if (prev.some((r) => r.userId === safe.userId)) {
                return prev.map((r) => (r.userId === safe.userId ? safe : r));
              }
              return [...prev, safe];
            });
          }}
        />
      ) : null}
    </>
  );
}

function AddCreatorDialog({
  existingUserIds,
  onClose,
  onAdded,
}: {
  existingUserIds: string[];
  onClose: () => void;
  onAdded: (row: ContentCreatorRow) => void;
}) {
  const [members, setMembers] = useState<
    Array<{ userId: string; name: string; avatarUrl: string | null }>
  >([]);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [games, setGames] = useState<GameId[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const found = new Map<
      string,
      { userId: string; name: string; avatarUrl: string | null }
    >();
    void Promise.all([
      orgApi
        .getMyOrg()
        .then((detail) =>
          detail.members?.forEach((m) =>
            found.set(m.userId, {
              userId: m.userId,
              name: m.name,
              avatarUrl: m.avatarUrl ?? null,
            }),
          ),
        )
        .catch(() => undefined),
      orgApi
        .getMyGuild()
        .then((detail) =>
          detail.members?.forEach((m) =>
            found.set(m.userId, {
              userId: m.userId,
              name: m.name,
              avatarUrl:
                (m as { avatarUrl?: string | null }).avatarUrl ?? null,
            }),
          ),
        )
        .catch(() => undefined),
    ]).then(() => {
      setMembers(
        [...found.values()].filter((m) => !existingUserIds.includes(m.userId)),
      );
    });
  }, [existingUserIds]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) => m.name.toLowerCase().includes(q));
  }, [members, query]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!picked) return;
    setSaving(true);
    setError(null);
    try {
      const row = await ccApi.addContentCreator(picked, games);
      onAdded(row);
    } catch (err) {
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data
          ?.message || 'Could not add content creator',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppDialog open title="Add content creator" onClose={onClose}>
      <form
        className="cc-modal-form"
        onSubmit={(e) => void onSubmit(e)}
      >
        <input
          type="search"
          className="cc-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search roster / guild…"
          aria-label="Search members"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
        />
        <div className="cc-member-list" role="listbox">
          {filtered.map((m) => {
            const src = resolveMediaUrl(m.avatarUrl);
            const on = picked === m.userId;
            return (
              <button
                key={m.userId}
                type="button"
                role="option"
                aria-selected={on}
                className={`cc-member${on ? ' active' : ''}`}
                onClick={() => setPicked(m.userId)}
              >
                <span className="games-avatar">
                  {src ? <img src={src} alt="" /> : <span>{initials(m.name)}</span>}
                </span>
                {m.name}
              </button>
            );
          })}
          {filtered.length === 0 ? (
            <p className="muted">No matching members left to add.</p>
          ) : null}
        </div>
        <p className="muted">Games (optional — blank means all)</p>
        <div className="cc-filters">
          {GAME_FILTERS.filter((g) => g.id !== 'all').map((g) => {
            const on = games.includes(g.id as GameId);
            return (
              <button
                key={g.id}
                type="button"
                className={`cc-filter${on ? ' active' : ''}`}
                aria-pressed={on}
                onClick={() =>
                  setGames((prev) =>
                    on
                      ? prev.filter((x) => x !== g.id)
                      : [...prev, g.id as GameId],
                  )
                }
              >
                <GameBadgeRow games={[g.id]} />
                {g.label}
              </button>
            );
          })}
        </div>
        {error ? <p className="error">{error}</p> : null}
        <div className="cc-modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={!picked || saving}
          >
            {saving ? 'Adding…' : 'Add'}
          </button>
        </div>
      </form>
    </AppDialog>
  );
}
