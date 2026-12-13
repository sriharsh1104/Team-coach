import { useEffect, useMemo, useState } from 'react';
import { resolveMediaUrl } from '../../api/client';
import {
  getPublicRoster,
  PublicRosterPlayer,
} from '../../api/publicRoster';
import { RosterPageSkeleton } from '../../ui/LandingSkeleton';
import { formatInGameRole } from './teamPlayers';

function displayIgn(p: PublicRosterPlayer) {
  return (p.inGameName?.trim() || p.name).trim();
}

function initials(p: PublicRosterPlayer) {
  const ign = displayIgn(p).replace(/[^A-Za-z0-9]/g, '');
  return (ign.slice(0, 2) || '?').toUpperCase();
}

function roleLabel(p: PublicRosterPlayer) {
  if (p.isOwner) return 'Mentor';
  if (p.role === 'COACH') return 'Coach';
  if (p.role === 'ANALYST') return 'Analyst';
  return 'Player';
}

function PlayerRow({ player }: { player: PublicRosterPlayer }) {
  const ign = displayIgn(player);
  const avatar = resolveMediaUrl(player.avatarUrl);
  const tags = (player.inGameRoles ?? []).map(formatInGameRole);

  return (
    <article className="roster-row">
      {avatar ? (
        <img className="roster-row-avatar" src={avatar} alt="" />
      ) : (
        <span className="roster-row-avatar roster-row-avatar--fallback" aria-hidden="true">
          {initials(player)}
        </span>
      )}
      <div className="roster-row-body">
        <div className="roster-row-top">
          <h3>{ign}</h3>
          <span className="roster-row-role">{roleLabel(player)}</span>
        </div>
        {player.inGameName && player.inGameName.trim() !== player.name.trim() ? (
          <p className="roster-row-name">{player.name}</p>
        ) : null}
        {tags.length > 0 ? (
          <p className="roster-row-tags">{tags.join(' · ')}</p>
        ) : null}
      </div>
    </article>
  );
}

export function TeamPlayersTab() {
  const [players, setPlayers] = useState<PublicRosterPlayer[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void getPublicRoster()
      .then((data) => {
        if (!alive) return;
        setPlayers(data.roster ?? data.players ?? []);
        setError(null);
      })
      .catch(() => {
        if (!alive) return;
        setPlayers([]);
        setError('Could not load the Sacred roster right now.');
      });
    return () => {
      alive = false;
    };
  }, []);

  const { mentors, roster } = useMemo(() => {
    const list = players ?? [];
    const mentors = list.filter((p) => p.isOwner || p.role === 'COACH');
    const roster = list.filter((p) => !p.isOwner && p.role !== 'COACH');
    return { mentors, roster };
  }, [players]);

  if (players === null) {
    return <RosterPageSkeleton />;
  }

  return (
    <section className="landing-section landing-tab-panel roster-section">
      <div className="game-tags" role="tablist" aria-label="Game">
        <button
          type="button"
          className="game-tag active"
          role="tab"
          aria-selected="true"
        >
          Free Fire
        </button>
        <button type="button" className="game-tag" disabled>
          BGMI
          <span className="game-tag-soon">Coming soon</span>
        </button>
      </div>

      {error ? <p className="roster-status">{error}</p> : null}
      {players.length === 0 && !error ? (
        <p className="roster-status">Roster will appear here once the team is set.</p>
      ) : (
        <div className="roster-columns">
          <div className="roster-column">
            <h3 className="roster-heading">Roster</h3>
            <div className="roster-list">
              {roster.map((p) => (
                <PlayerRow key={p.userId} player={p} />
              ))}
            </div>
          </div>
          {mentors.length > 0 ? (
            <aside className="roster-column roster-column--mentor">
              <h3 className="roster-heading">Mentor</h3>
              <div className="roster-list">
                {mentors.map((p) => (
                  <PlayerRow key={p.userId} player={p} />
                ))}
              </div>
            </aside>
          ) : null}
        </div>
      )}
    </section>
  );
}
