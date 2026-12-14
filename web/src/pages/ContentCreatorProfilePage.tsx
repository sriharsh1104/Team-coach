import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { resolveMediaUrl } from '../api/client';
import * as ccApi from '../api/contentCreators';
import type { ContentCreatorProfile } from '../api/contentCreators';
import { CreatorBadge, EditorBadge, ManagerBadge, OwnerBadge, ProBadge } from '../ui/GameBadge';
import { visibleNameBadges } from '../ui/nameBadges';
import { ListSkeleton } from '../ui/ListSkeleton';

function fmtMinutes(mins: number) {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

function fmtDuration(sec: number | null) {
  if (sec == null) return 'Still live';
  return fmtMinutes(Math.round(sec / 60));
}

function fmtDate(iso: string) {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

function platformLabel(id: string) {
  if (id === 'youtube') return 'YouTube';
  if (id === 'twitch') return 'Twitch';
  if (id === 'kick') return 'Kick';
  return id;
}

export function ContentCreatorProfilePage() {
  const { userId = '' } = useParams<{ userId: string }>();
  const [profile, setProfile] = useState<ContentCreatorProfile | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    void ccApi
      .getContentCreatorProfile(userId)
      .then((data) => {
        if (alive) {
          setProfile(data);
          setError(null);
        }
      })
      .catch((err) => {
        if (alive) {
          setError(
            err?.response?.data?.message || 'Could not load creator profile',
          );
        }
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  const stats = ccApi.normalizeCreatorStats(profile?.stats);
  const per = {
    ...ccApi.emptyCreatorStats().perPlatform!,
    ...(stats.perPlatform ?? {}),
  };
  const src = resolveMediaUrl(profile?.avatarUrl ?? null);

  return (
    <>
      <div className="topbar">
        <div>
          <h1>{profile?.name ?? 'Content creator'}</h1>
          <p>
            <Link to="/app/content-creators">← Back to creators</Link>
          </p>
        </div>
      </div>
      <div className="content">
        {error ? <p className="error">{error}</p> : null}
        {!profile && !error ? <ListSkeleton rows={5} /> : null}
        {profile ? (
          <>
            <div className="cc-profile-head">
              <span className="games-avatar games-avatar-lg">
                {src ? (
                  <img src={src} alt="" />
                ) : (
                  <span>{(profile.name[0] ?? '?').toUpperCase()}</span>
                )}
              </span>
              <div>
                <h2 className="cc-row-name name-with-badge">
                  {visibleNameBadges({ ...profile, isContentCreator: true }).creator ? (
                    <CreatorBadge />
                  ) : null}
                  {visibleNameBadges({ ...profile, isContentCreator: true }).pro ? (
                    <ProBadge />
                  ) : null}
                  {visibleNameBadges({ ...profile, isContentCreator: true }).owner ? (
                    <OwnerBadge />
                  ) : null}
                  {visibleNameBadges({ ...profile, isContentCreator: true }).manager ? (
                    <ManagerBadge />
                  ) : null}
                  {visibleNameBadges({ ...profile, isContentCreator: true }).editor ? (
                    <EditorBadge />
                  ) : null}
                  <span>{profile.name}</span>
                </h2>
              </div>
            </div>

            <h3 className="cc-section">Overall live time</h3>
            <div className="cc-stat-cards">
              <div>
                <strong>{stats.totalSessions}</strong>
                <span>Times live</span>
              </div>
              <div>
                <strong>{fmtMinutes(stats.totalMinutes)}</strong>
                <span>Live time</span>
              </div>
              <div>
                <strong>{fmtMinutes(stats.avgMinutesPerDay)}</strong>
                <span>Avg / active day</span>
              </div>
            </div>

            <h3 className="cc-section">Per platform</h3>
            <div className="list">
              {(['youtube', 'twitch', 'kick'] as const).map((id) => (
                <div key={id} className="list-row" style={{ cursor: 'default' }}>
                  <div>
                    <strong>{platformLabel(id)}</strong>
                    <span>
                      {per[id]?.totalSessions ?? 0} live ·{' '}
                      {fmtMinutes(per[id]?.totalMinutes ?? 0)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <h3 className="cc-section">Live history</h3>
            {!profile.history.length ? (
              <p className="muted">No live sessions recorded yet.</p>
            ) : (
              <div className="list">
                {profile.history.map((h) => (
                  <div key={h.id} className="list-row" style={{ cursor: 'default' }}>
                    <div>
                      <strong>{fmtDate(h.startedAt)}</strong>
                      <span>
                        {(h.platforms ?? []).map(platformLabel).join(' · ') ||
                          '—'}
                      </span>
                    </div>
                    <span className="muted">{fmtDuration(h.durationSec)}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : null}
      </div>
    </>
  );
}
