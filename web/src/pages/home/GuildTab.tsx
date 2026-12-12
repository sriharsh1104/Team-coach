import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { resolveMediaUrl } from '../../api/client';
import {
  getPublicRoster,
  PublicGuildAchievement,
  PublicGuildMember,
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

function formatGuildRole(role: string) {
  switch (role) {
    case 'LEADER':
      return 'Leader';
    case 'ACTIVE_LEADER':
      return 'Active Leader';
    case 'ELDER':
      return 'Elder';
    default:
      return 'Member';
  }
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
  const [members, setMembers] = useState<PublicGuildMember[]>([]);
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
        setMembers(data.members ?? []);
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

  const leadership = members
    .filter((m) =>
      ['LEADER', 'ACTIVE_LEADER', 'ELDER'].includes(m.guildRole),
    )
    .sort((a, b) => {
      const rank = (r: string) =>
        r === 'LEADER' ? 0 : r === 'ACTIVE_LEADER' ? 1 : 2;
      return rank(a.guildRole) - rank(b.guildRole);
    });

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

              <h4>Leadership</h4>
              <ul className="guild-people">
                {loading && leadership.length === 0 ? (
                  <li className="guild-person">
                    <span className="guild-person-main">
                      <span className="guild-person-sub">Loading…</span>
                    </span>
                  </li>
                ) : leadership.length === 0 ? (
                  <li className="guild-person">
                    <span className="guild-person-main">
                      <span className="guild-person-sub">No leaders listed yet.</span>
                    </span>
                  </li>
                ) : (
                  leadership.map((person) => (
                    <PersonRow
                      key={person.userId}
                      ign={displayIgn(person.name, person.inGameName)}
                      role={formatGuildRole(person.guildRole)}
                      avatarUrl={person.avatarUrl}
                    />
                  ))
                )}
              </ul>
            </div>
          </article>

          <article className="guild-panel">
            <div className="guild-panel-head">
              <h4>Achievements</h4>
              <p>Grand finals and circuit highlights from the Sacred shelf.</p>
            </div>
            <ul className="guild-people guild-achieve-list">
              {achievements.length === 0 ? (
                <li className="guild-person">
                  <span className="guild-person-main">
                    <span className="guild-person-sub">
                      {loading ? 'Loading…' : 'Achievements will show here.'}
                    </span>
                  </span>
                </li>
              ) : (
                achievements.map((item) => (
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
                ))
              )}
            </ul>
          </article>

          <article className="guild-panel">
            <div className="guild-panel-head">
              <h4>Player roster</h4>
              <p>
                Live Sacred esports seats — full view on{' '}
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

          <article className="guild-panel">
            <div className="guild-panel-head">
              <h4>Guild members</h4>
              <p>Everyone in the Sacred guild community.</p>
            </div>
            <ul className="guild-people">
              {members.length === 0 ? (
                <li className="guild-person">
                  <span className="guild-person-main">
                    <span className="guild-person-sub">
                      {loading ? 'Loading members…' : 'No guild members yet.'}
                    </span>
                  </span>
                </li>
              ) : (
                members.map((member) => (
                  <PersonRow
                    key={member.userId}
                    ign={displayIgn(member.name, member.inGameName)}
                    role={formatGuildRole(member.guildRole)}
                    sub={[
                      member.onRoster ? 'On roster' : null,
                      (member.inGameRoles ?? []).map(formatInGameRole).join(' · ') ||
                        null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    avatarUrl={member.avatarUrl}
                  />
                ))
              )}
            </ul>
          </article>
        </div>

        <GuildLoginTab />
      </div>
    </section>
  );
}
