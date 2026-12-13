import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { resolveMediaUrl } from '../../api/client';
import {
  getPublicRoster,
  PublicGuildAchievement,
  PublicRosterPlayer,
} from '../../api/publicRoster';
import { GuildLoginTab } from './GuildLoginTab';
import { formatInGameRole } from './teamPlayers';
import { TAB_PATHS } from './homeTabs';

const GUILD_FALLBACK = {
  name: 'Sacred Esports',
  id: '3015174327',
  logo: '/sacred-logo-512.png',
};

function initials(ign: string) {
  return ign.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || '?';
}

function PersonRow({
  ign,
  role,
  sub,
  avatarUrl,
}: {
  ign: string;
  role?: string;
  sub?: string;
  avatarUrl?: string | null;
}) {
  const src = resolveMediaUrl(avatarUrl ?? null);
  return (
    <li className="guild-person">
      {src ? (
        <img className="guild-person-avatar guild-person-avatar--img" src={src} alt="" />
      ) : (
        <span className="guild-person-avatar" aria-hidden="true">
          {initials(ign)}
        </span>
      )}
      <span className="guild-person-main">
        <span className="guild-person-ign">{ign}</span>
        {sub ? <span className="guild-person-sub">{sub}</span> : null}
      </span>
      {role ? <span className="guild-person-role">{role}</span> : null}
    </li>
  );
}

function displayIgn(name: string, inGameName: string | null) {
  return (inGameName?.trim() || name).trim();
}

function formatRosterRole(p: PublicRosterPlayer) {
  if (p.isOwner) return 'Mentor';
  if (p.role === 'COACH') return 'Coach';
  if (p.role === 'ANALYST') return 'Analyst';
  return 'Player';
}

function formatAchievementDate(iso: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function GuildTab() {
  const [orgName, setOrgName] = useState(GUILD_FALLBACK.name);
  const [guildId, setGuildId] = useState(GUILD_FALLBACK.id);
  const [roster, setRoster] = useState<PublicRosterPlayer[]>([]);
  const [achievements, setAchievements] = useState<PublicGuildAchievement[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    void getPublicRoster()
      .then((data) => {
        if (!alive) return;
        setOrgName(data.orgName || GUILD_FALLBACK.name);
        setGuildId(data.freeFireGuildId || GUILD_FALLBACK.id);
        setRoster(data.roster ?? data.players ?? []);
        setAchievements(data.achievements ?? []);
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Esports org owners only — guild community list is hidden on this page.
  const owners = roster.filter((p) => p.isOwner);

  return (
    <section className="landing-section landing-tab-panel guild-section">
      <div className="guild-layout">
        <div className="guild-main-col">
          <article className="guild-profile">
            <div className="guild-logo-wrap">
              <img src={GUILD_FALLBACK.logo} alt={`${orgName} guild logo`} />
            </div>

            <div className="guild-profile-body">
              <p className="guild-kicker">Guild profile</p>
              <h3 className="guild-name">{orgName}</h3>
              <p className="guild-id">
                <span>Guild ID</span>
                <strong>{guildId}</strong>
              </p>

              <h4>Owner</h4>
              <ul className="guild-people">
                {loading && owners.length === 0 ? (
                  <li className="guild-person">
                    <span className="guild-person-main">
                      <span className="guild-person-sub">Loading…</span>
                    </span>
                  </li>
                ) : owners.length === 0 ? (
                  <li className="guild-person">
                    <span className="guild-person-main">
                      <span className="guild-person-sub">No owner listed yet.</span>
                    </span>
                  </li>
                ) : (
                  owners.map((person) => (
                    <PersonRow
                      key={person.userId}
                      ign={displayIgn(person.name, person.inGameName)}
                      role="Owner"
                      avatarUrl={person.avatarUrl}
                    />
                  ))
                )}
              </ul>
            </div>
          </article>

          <article className="guild-panel">
            <div className="guild-panel-head">
              <h4>Esports roster</h4>
              <p>
                Sacred esports seats — full view on{' '}
                <Link to={TAB_PATHS.players}>Roster</Link>.
              </p>
            </div>
            <ul className="guild-people">
              {roster.length === 0 ? (
                <li className="guild-person">
                  <span className="guild-person-main">
                    <span className="guild-person-sub">
                      {loading ? 'Loading roster…' : 'No roster seats yet.'}
                    </span>
                  </span>
                </li>
              ) : (
                roster.map((player) => (
                  <PersonRow
                    key={player.userId}
                    ign={displayIgn(player.name, player.inGameName)}
                    role={formatRosterRole(player)}
                    sub={(player.inGameRoles ?? [])
                      .map(formatInGameRole)
                      .join(' · ')}
                    avatarUrl={player.avatarUrl}
                  />
                ))
              )}
            </ul>
          </article>
        </div>

        <div className="guild-side-col">
          <article className="guild-panel guild-achieve-panel">
            <div className="guild-panel-head">
              <h4>Achievements</h4>
              <p>Grand finals and circuit highlights from the Sacred shelf.</p>
            </div>
            {loading && achievements.length === 0 ? (
              <p className="guild-person-sub">Loading…</p>
            ) : achievements.length === 0 ? (
              <div className="guild-achieve-blank" aria-hidden="true" />
            ) : (
              <ul className="guild-people guild-achieve-list">
                {achievements.map((item) => (
                  <li key={item.id} className="guild-person guild-achieve-row">
                    <span className="guild-person-avatar" aria-hidden="true">
                      ★
                    </span>
                    <span className="guild-person-main">
                      <span className="guild-person-ign">{item.name}</span>
                      <span className="guild-person-sub">
                        {formatAchievementDate(item.playedAt)}
                      </span>
                    </span>
                    <span className="guild-person-role">{item.standing}</span>
                  </li>
                ))}
              </ul>
            )}
          </article>

          <GuildLoginTab />
        </div>
      </div>
    </section>
  );
}
