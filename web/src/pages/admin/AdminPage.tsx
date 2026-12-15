import {
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
import * as adminApi from '../../api/admin';
import { AppDialog } from '../../ui/AppDialog';
import { IconButton } from '../../ui/IconButton';
import { copyText } from '../../lib/copyText';
import {
  AdminDirectVoiceUser,
  AdminHealth,
  AdminMember,
  AdminOrgCreationRequest,
  AdminOrgDetail,
  AdminOrgList,
  AdminOverview,
} from '../../api/admin';
import { ListSkeleton } from '../../ui/ListSkeleton';

const PAGE_SIZE = 25;
/** Health is the one panel worth re-reading on its own; the rest is manual. */
const HEALTH_REFRESH_MS = 30_000;

type Tab = 'overview' | 'creates' | 'guilds' | 'voice' | 'health';
type MemberTab = 'members' | 'requests';

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Dashboard' },
  { id: 'creates', label: 'Org requests' },
  { id: 'guilds', label: 'Guilds' },
  { id: 'voice', label: 'Voice access' },
  { id: 'health', label: 'Health' },
];

export function AdminPage({
  section,
  heading = 'Platform admin',
  lede = 'Guilds, people, and backend health across the whole platform.',
}: {
  /** Locks this page to one panel. The admin sidebar owns the switch. */
  section?: Tab;
  heading?: string;
  lede?: string;
} = {}) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>(section ?? 'overview');

  useEffect(() => {
    if (section) setTab(section);
  }, [section]);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [health, setHealth] = useState<AdminHealth | null>(null);
  const [list, setList] = useState<AdminOrgList | null>(null);
  const [guildsLoading, setGuildsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [skip, setSkip] = useState(0);
  const [selected, setSelected] = useState<AdminOrgDetail | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailFailed, setDetailFailed] = useState(false);
  /** Latest guild open, so a slow response cannot paint under a newer click. */
  const openSeq = useRef(0);
  const [memberTab, setMemberTab] = useState<MemberTab>('members');
  const [voiceUsers, setVoiceUsers] = useState<AdminDirectVoiceUser[] | null>(
    null,
  );
  /** The user id a grant/revoke is in flight for — stops a double-click. */
  const [voiceBusyId, setVoiceBusyId] = useState<string | null>(null);
  const [orgCreates, setOrgCreates] = useState<AdminOrgCreationRequest[] | null>(
    null,
  );
  const [orgCreateTotal, setOrgCreateTotal] = useState(0);
  const [orgCreateSkip, setOrgCreateSkip] = useState(0);
  const [orgCreatesLoading, setOrgCreatesLoading] = useState(true);
  const [createBusyId, setCreateBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadOverview = useCallback(
    () =>
      adminApi
        .getOverview()
        .then(setOverview)
        .catch(() => setError('Could not load platform stats')),
    [],
  );

  const loadHealth = useCallback(
    () =>
      adminApi
        .getHealth()
        .then(setHealth)
        .catch(() => setError('Could not reach the backend health endpoint')),
    [],
  );

  const loadVoiceUsers = useCallback(
    () =>
      adminApi
        .listDirectVoiceUsers()
        .then(setVoiceUsers)
        .catch(() => setError('Could not load who has 1-on-1 voice')),
    [],
  );

  const loadOrgCreates = useCallback(() => {
    setOrgCreatesLoading(true);
    return adminApi
      .listOrgCreationRequests({
        status: 'PENDING',
        skip: orgCreateSkip,
        take: PAGE_SIZE,
      })
      .then((res) => {
        const total = res.total ?? 0;
        const lastPage = Math.max(0, Math.floor(Math.max(total - 1, 0) / PAGE_SIZE) * PAGE_SIZE);
        // Approving the last row on a later page would otherwise leave the
        // table on an empty skip. Step back and let the effect reload.
        if (orgCreateSkip > 0 && orgCreateSkip > lastPage) {
          setOrgCreateSkip(lastPage);
          return;
        }
        setOrgCreates(res.requests ?? []);
        setOrgCreateTotal(total);
      })
      .catch(() => {
        setError('Could not load org creation requests');
        setOrgCreates((current) => current ?? []);
      })
      .finally(() => setOrgCreatesLoading(false));
  }, [orgCreateSkip]);

  // Dashboard stats load once. Org requests reload on their own when the page changes.
  useEffect(() => {
    void loadOverview();
    void loadHealth();
    void loadVoiceUsers();
  }, [loadOverview, loadHealth, loadVoiceUsers]);

  useEffect(() => {
    void loadOrgCreates();
  }, [loadOrgCreates]);

  // Only poll while the health tab is actually on screen — a dashboard left
  // open on another tab has no business hitting the database every 30s.
  useEffect(() => {
    if (tab !== 'health') return;
    const timer = setInterval(() => void loadHealth(), HEALTH_REFRESH_MS);
    return () => clearInterval(timer);
  }, [tab, loadHealth]);

  const loadOrgs = useCallback(() => {
    setGuildsLoading(true);
    adminApi
      .listOrgs({ search: search.trim() || undefined, skip, take: PAGE_SIZE })
      .then(setList)
      .catch(() => {
        setError('Could not load guilds');
        setList(
          (current) =>
            current ?? { total: 0, skip, take: PAGE_SIZE, orgs: [] },
        );
      })
      .finally(() => setGuildsLoading(false));
  }, [search, skip]);

  // Debounced so typing in the search box isn't one request per keystroke.
  useEffect(() => {
    const timer = setTimeout(loadOrgs, 250);
    return () => clearTimeout(timer);
  }, [loadOrgs]);

  const openOrg = (id: string) => {
    if (selectedId === id) {
      openSeq.current += 1;
      setSelectedId(null);
      setSelected(null);
      setDetailFailed(false);
      return;
    }
    const token = ++openSeq.current;
    setSelectedId(id);
    setSelected(null);
    setDetailFailed(false);
    setMemberTab('members');
    setError(null);
    adminApi
      .getOrg(id)
      .then((detail) => {
        if (openSeq.current !== token) return;
        setSelected(detail);
      })
      .catch(() => {
        if (openSeq.current !== token) return;
        setDetailFailed(true);
        setError('Could not load that guild');
      });
  };

  const refreshAll = () => {
    setError(null);
    setNotice(null);
    void loadOverview();
    void loadHealth();
    void loadVoiceUsers();
    void loadOrgCreates();
    loadOrgs();
    if (selectedId) {
      const token = ++openSeq.current;
      const id = selectedId;
      setDetailFailed(false);
      adminApi
        .getOrg(id)
        .then((detail) => {
          if (openSeq.current !== token) return;
          setSelected(detail);
        })
        .catch(() => {
          if (openSeq.current !== token) return;
          setDetailFailed(true);
          setError('Could not load that guild');
        });
    }
  };

  /**
   * Grant or revoke 1-on-1 voice. `who` carries an id when the admin clicked
   * a member row and an email when they typed one into the grant box.
   *
   * On success both the holders list and the open guild are re-read rather
   * than patched locally — the server is the only thing that actually knows
   * whether the write landed, and a stale toggle here would be a lie about a
   * permission.
   */
  const toggleDirectVoice = async (
    who: { userId?: string; email?: string },
    enabled: boolean,
  ) => {
    setError(null);
    setNotice(null);
    setVoiceBusyId(who.userId ?? who.email ?? 'pending');
    try {
      const result = await adminApi.setDirectVoice({ ...who, enabled });
      setNotice(
        `1-on-1 voice ${result.canDirectVoice ? 'granted to' : 'revoked from'} ${
          result.email ?? result.name ?? 'that account'
        }.`,
      );
      await loadVoiceUsers();
      if (selectedId) openOrg(selectedId);
    } catch (err: any) {
      setError(
        err?.response?.data?.message ??
          'Could not change that permission. Check the email and try again.',
      );
    } finally {
      setVoiceBusyId(null);
    }
  };

  /**
   * Delete a guild. The typed name is passed straight through to the server,
   * which checks it again — the field is not a client-side nicety, it is the
   * thing the API demands.
   */
  const deleteGuild = async (id: string, typedName: string) => {
    setError(null);
    setNotice(null);
    try {
      const res = await adminApi.deleteOrg(id, typedName);
      setNotice(
        `Deleted “${res.name}” — ${res.removed.members} member(s) sent back to the join screen.`,
      );
      setSelected(null);
      setSelectedId(null);
      loadOrgs();
      void loadOverview();
    } catch (err: any) {
      setError(
        err?.response?.data?.message ?? 'Could not delete that guild.',
      );
    }
  };

  /**
   * Block / unblock / delete one account.
   *
   * Delete asks for the email rather than a yes/no, because the server asks
   * for it too — and because a member row sits one tap away from the voice
   * toggle, which is not a neighbourhood for an irreversible action.
   */
  const moderate = async (
    member: AdminMember,
    action: 'block' | 'unblock' | 'delete',
  ) => {
    setError(null);
    setNotice(null);
    try {
      if (action === 'delete') {
        const typed = window.prompt(
          `Delete ${member.name} permanently? This removes their account, messages, media and every seat they hold. It cannot be undone.\n\nType their email to confirm:`,
        );
        if (!typed) return;
        await adminApi.deleteUser(member.id, typed.trim());
        setNotice(`Deleted ${member.email}.`);
      } else if (action === 'block') {
        const reason =
          window.prompt(
            `Block ${member.name}? They are signed out on their next action and cannot sign back in.\n\nReason (shown to them, optional):`,
          ) ?? '';
        // An empty string is a deliberate "no reason"; null means cancelled.
        if (reason === null) return;
        await adminApi.blockUser(member.id, reason.trim() || undefined);
        setNotice(`Blocked ${member.email}.`);
      } else {
        await adminApi.unblockUser(member.id);
        setNotice(`Unblocked ${member.email}.`);
      }
      if (selectedId) openOrg(selectedId);
      void loadOverview();
    } catch (err: any) {
      setError(err?.response?.data?.message ?? 'Could not apply that change.');
    }
  };

  const downServices = health?.services.filter((s) => s.status === 'down') ?? [];

  return (
    <>
      <div className="topbar">
        <div>
          <h1>{heading}</h1>
          <p>{lede}</p>
        </div>
        <div className="topbar-actions">
          <IconButton icon="reset" label="Refresh" onClick={refreshAll} />
        </div>
      </div>

      <div className="content">
        {error ? <p className="error">{error}</p> : null}
        {notice ? <p className="admin-notice">{notice}</p> : null}

        {!section ? (
        <div className="pill-switch" role="tablist" aria-label="Admin sections">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`pill-switch-btn${tab === t.id ? ' active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {t.id === 'health' && downServices.length > 0 ? (
                <span className="admin-dot admin-dot-down" aria-label="service down" />
              ) : null}
            </button>
          ))}
        </div>
        ) : null}

        {tab === 'overview' ? (
          <OverviewTab
            overview={overview}
            health={health}
            onOpenHealth={() => {
              if (section) navigate('/organization/health');
              else setTab('health');
            }}
          />
        ) : null}

        {tab === 'creates' ? (
          <OrgCreatesTab
            requests={orgCreates}
            total={orgCreateTotal}
            skip={orgCreateSkip}
            loading={orgCreatesLoading}
            onSkip={setOrgCreateSkip}
            busyId={createBusyId}
            onBlock={(row) => {
              if (
                !window.confirm(
                  `Block ${row.user.email}? They stay on this list and cannot sign in.`,
                )
              ) {
                return;
              }
              setCreateBusyId(row.id);
              setError(null);
              setNotice(null);
              void adminApi
                .blockUser(row.user.id, 'Blocked by admin from org creation inbox')
                .then(() => {
                  setNotice(`Blocked ${row.user.email}`);
                  void loadOrgCreates();
                  void loadOverview();
                })
                .catch(() => setError('Could not block that user'))
                .finally(() => setCreateBusyId(null));
            }}
            onDelete={(row) => {
              const typed = window.prompt(
                `Delete ${row.user.name} permanently? This removes their account and this request.\n\nType their email to confirm:`,
              );
              if (!typed) return;
              setCreateBusyId(row.id);
              setError(null);
              setNotice(null);
              void adminApi
                .deleteUser(row.user.id, typed.trim())
                .then(() => {
                  setNotice(`Deleted ${row.user.email}`);
                  void loadOrgCreates();
                  void loadOverview();
                })
                .catch((err: { response?: { data?: { message?: string } } }) =>
                  setError(
                    err?.response?.data?.message ?? 'Could not delete that account',
                  ),
                )
                .finally(() => setCreateBusyId(null));
            }}
          />
        ) : null}

        {tab === 'guilds' ? (
          <GuildsTab
            list={list}
            loading={guildsLoading}
            search={search}
            skip={skip}
            selected={selected}
            selectedId={selectedId}
            detailFailed={detailFailed}
            memberTab={memberTab}
            onSearch={(value) => {
              setSkip(0);
              setSearch(value);
            }}
            onSkip={setSkip}
            onOpen={openOrg}
            onMemberTab={setMemberTab}
            onClose={() => {
              openSeq.current += 1;
              setSelected(null);
              setSelectedId(null);
              setDetailFailed(false);
            }}
            onDelete={(id, typedName) => void deleteGuild(id, typedName)}
            onModerate={(member, action) => void moderate(member, action)}
          />
        ) : null}

        {tab === 'voice' ? (
          <VoiceAccessTab
            users={voiceUsers}
            busyId={voiceBusyId}
            onGrant={(email) => void toggleDirectVoice({ email }, true)}
            onRevoke={(userId) => void toggleDirectVoice({ userId }, false)}
          />
        ) : null}

        {tab === 'health' ? <HealthTab health={health} /> : null}
      </div>
    </>
  );
}

/* ---------------- Overview ---------------- */

function OverviewTab({
  overview,
  health,
  onOpenHealth,
}: {
  overview: AdminOverview | null;
  health: AdminHealth | null;
  onOpenHealth: () => void;
}) {
  const down = health?.services.filter((s) => s.status === 'down') ?? [];

  return (
    <>
      <p className="sr-only" role="status">
        {!overview ? 'Loading' : ''}
      </p>
      <section className="admin-section">
        <h2>People</h2>
        {overview ? (
          <div className="admin-stats">
            <Stat label="Total users" value={overview.users} />
            <Stat label="Verified" value={overview.verifiedUsers} />
            <Stat label="New (24h)" value={overview.newUsersLast24Hours} />
            <Stat label="New (7d)" value={overview.newUsersLast7Days} />
            <Stat label="Platform admins" value={overview.admins} />
          </div>
        ) : (
          <AdminStatsSkeleton count={5} />
        )}
      </section>

      <section className="admin-section">
        <h2>Active</h2>
        {overview ? (
          <div className="admin-stats">
            <Stat label="Online now" value={overview.onlineNow} accent />
            <Stat label="Active (24h)" value={overview.activeUsers24h} />
            <Stat label="Active (7d)" value={overview.activeUsers7d} />
            <Stat label="Active (30d)" value={overview.activeUsers30d} />
          </div>
        ) : (
          <AdminStatsSkeleton count={4} />
        )}
        <p className="muted admin-note">
          “Online now” is live socket presence and resets when the backend
          restarts. “Active” is last-seen time, which does not.
        </p>
      </section>

      <section className="admin-section">
        <h2>Guilds</h2>
        {overview ? (
          <div className="admin-stats">
            <Stat label="Guilds" value={overview.orgs} />
            <Stat label="Guild members" value={overview.guildMembers} />
            <Stat label="Roster seats" value={overview.rosterMembers} />
            <Stat label="Pending join requests" value={overview.pendingJoinRequests} />
            <Stat
              label="Pending org creates"
              value={overview.pendingOrgCreations}
              accent={overview.pendingOrgCreations > 0}
            />
            <Stat label="Messages" value={overview.messages} />
            <Stat label="Scrims" value={overview.scrims} />
          </div>
        ) : (
          <AdminStatsSkeleton count={7} />
        )}
      </section>

      <section className="admin-section">
        <h2>Backend</h2>
        {health ? (
          <button type="button" className="admin-health-summary" onClick={onOpenHealth}>
            <span className={`admin-dot ${down.length ? 'admin-dot-down' : 'admin-dot-up'}`} />
            <span>
              <strong>
                {down.length
                  ? `${down.length} service${down.length === 1 ? '' : 's'} need attention`
                  : 'All services reporting healthy'}
              </strong>
              <span className="muted">
                {health.process.env} · up {formatUptime(health.process.uptimeSeconds)} ·{' '}
                {health.process.memoryMb} MB
              </span>
            </span>
          </button>
        ) : (
          <div
            className="admin-health-summary admin-health-summary--skeleton"
            aria-busy="true"
            aria-hidden="true"
            inert
          >
            <AdminBone className="admin-skeleton-bone--dot" />
            <span className="admin-skeleton-stack">
              <AdminBone className="admin-skeleton-bone--wide" />
              <AdminBone className="admin-skeleton-bone--mid" />
            </span>
          </div>
        )}
      </section>
    </>
  );
}

/* ---------------- Guilds ---------------- */

const copyTimers = new WeakMap<HTMLButtonElement, number>();
let lastCopyMessage = '';
let copyListenerReady = false;

function reportCopy(button: HTMLButtonElement, ok: boolean) {
  const tip = button.nextElementSibling;
  if (!(tip instanceof HTMLElement)) return;
  window.clearTimeout(copyTimers.get(button));
  button.removeAttribute('data-copied');
  button.removeAttribute('data-failed');
  let message = ok ? 'Copied' : 'Copy failed';
  if (message === lastCopyMessage) message += '\u00A0';
  lastCopyMessage = message;
  tip.textContent = '';
  void button.offsetWidth;
  button.setAttribute(ok ? 'data-copied' : 'data-failed', '');
  requestAnimationFrame(() => {
    tip.textContent = message;
  });
  copyTimers.set(
    button,
    window.setTimeout(() => {
      button.removeAttribute('data-copied');
      button.removeAttribute('data-failed');
      tip.textContent = '';
    }, 2000),
  );
}

async function copyTarget(button: HTMLButtonElement, target: HTMLElement) {
  const text = target.matches('input, textarea')
    ? (target as HTMLInputElement).value
    : target.innerText.trim();
  if (!text) return;
  reportCopy(button, await copyText(text));
}

function ensureCopyListener() {
  if (copyListenerReady || typeof document === 'undefined') return;
  copyListenerReady = true;
  if ('CommandEvent' in window) {
    document.addEventListener(
      'command',
      (event) => {
        const commandEvent = event as Event & {
          command?: string;
          source?: HTMLButtonElement;
        };
        if (!commandEvent.command?.startsWith('--copy')) return;
        const button = commandEvent.source;
        const target = event.target;
        if (
          !(button instanceof HTMLButtonElement) ||
          !(target instanceof HTMLElement)
        ) {
          return;
        }
        void copyTarget(button, target);
      },
      true,
    );
    return;
  }
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented) return;
    const button = (event.target as HTMLElement | null)?.closest(
      'button[command^="--copy"]',
    );
    if (!(button instanceof HTMLButtonElement)) return;
    const id = button.getAttribute('commandfor');
    const target = id ? document.getElementById(id) : null;
    if (!target) return;
    void copyTarget(button, target);
  });
}

function GuildIdLine({ value }: { value: string | null | undefined }) {
  if (!value) {
    return <span className="admin-copy-line muted">Guild ID not set</span>;
  }
  return <CopyChip label="Guild ID" value={value} />;
}

function CopyChip({ value, label }: { value: string; label: string }) {
  const textId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    ensureCopyListener();
    const button = buttonRef.current;
    if (!button) return;
    button.setAttribute('command', '--copy');
    button.setAttribute('commandfor', textId);
  }, [textId]);

  return (
    <span className="admin-copy-line">
      <span className="muted">{label}</span>
      <span id={textId} className="admin-copy-text">
        {value}
      </span>
      <span className="copy">
        <button
          ref={buttonRef}
          type="button"
          className="copy-button"
          aria-label={`Copy ${label}`}
        >
          <svg
            className="icon-copy"
            viewBox="0 0 24 24"
            width="16"
            height="16"
            aria-hidden="true"
          >
            <rect x="9" y="9" width="13" height="13" rx="2" fill="none" stroke="currentColor" strokeWidth="2" />
            <path
              d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            />
          </svg>
          <svg
            className="icon-check"
            viewBox="0 0 24 24"
            width="16"
            height="16"
            aria-hidden="true"
          >
            <path
              d="M20 6 9 17l-5-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <span className="tip" role="status" />
      </span>
    </span>
  );
}

function GuildsTab({
  list,
  loading,
  search,
  skip,
  selected,
  selectedId,
  detailFailed,
  memberTab,
  onSearch,
  onSkip,
  onOpen,
  onMemberTab,
  onClose,
  onDelete,
  onModerate,
}: {
  list: AdminOrgList | null;
  loading: boolean;
  search: string;
  skip: number;
  selected: AdminOrgDetail | null;
  selectedId: string | null;
  detailFailed: boolean;
  memberTab: MemberTab;
  onSearch: (value: string) => void;
  onSkip: (skip: number) => void;
  onOpen: (id: string) => void;
  onMemberTab: (tab: MemberTab) => void;
  onClose: () => void;
  onDelete: (id: string, typedName: string) => void;
  onModerate: (member: AdminMember, action: 'block' | 'unblock' | 'delete') => void;
}) {
  const searchId = useId();
  const captionId = useId();
  const total = list?.total ?? 0;
  const rows = list?.orgs ?? [];
  const detail =
    selected && selected.id === selectedId ? selected : null;

  return (
    <>
      <p className="sr-only" role="status">
        {loading ? 'Loading' : ''}
      </p>
      <search className="admin-search-bar">
        <form onSubmit={(e) => e.preventDefault()}>
          <label htmlFor={searchId}>Search guilds</label>
          <input
            id={searchId}
            className="admin-search"
            type="search"
            name="q"
            placeholder="Guild name, join code, or owner"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="search"
          />
        </form>
      </search>

      <div
        className="admin-table-wrap"
        tabIndex={0}
        role="region"
        aria-labelledby={captionId}
      >
        <table
          className="admin-table admin-table-guilds"
          aria-busy={loading || undefined}
        >
          <caption id={captionId}>Guilds{total ? ` (${total})` : ''}</caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Guild</th>
              <th scope="col">Owner</th>
              <th scope="col">Members</th>
              <th scope="col">Roster</th>
              <th scope="col">Messages</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((org, index) => {
              const open = selectedId === org.id;
              return (
                <tr
                  key={org.id}
                  className={open ? 'is-selected' : undefined}
                  onClick={(event) => {
                    const target = event.target as HTMLElement;
                    if (target.closest('button, a, input, textarea')) return;
                    onOpen(org.id);
                  }}
                >
                  <td className="admin-sno" data-label="#">
                    {skip + index + 1}
                  </td>
                  <th scope="row">
                    <button
                      type="button"
                      className="admin-row-open"
                      aria-haspopup="dialog"
                      aria-expanded={open}
                      onClick={() => onOpen(org.id)}
                    >
                      {org.name}
                    </button>
                    <CopyChip label="Code" value={org.orgCode} />
                    <GuildIdLine value={org.freeFireGuildId} />
                  </th>
                  <td data-label="Owner">
                    {org.owner ? (
                      <>
                        {org.owner.name}
                        <span className="muted">{org.owner.email}</span>
                      </>
                    ) : (
                      'No owner'
                    )}
                  </td>
                  <td data-label="Members">{org.guildCount}</td>
                  <td data-label="Roster">{org.rosterCount}</td>
                  <td data-label="Messages">{org.messageCount}</td>
                </tr>
              );
            })}
            {list && rows.length === 0 ? (
              <tr>
                <td className="admin-empty" colSpan={6}>
                  No guilds match that search.
                </td>
              </tr>
            ) : null}
            {!list ? <AdminTableSkeletonRows columns={6} rows={6} /> : null}
          </tbody>
        </table>
      </div>

      <AdminPager
        skip={skip}
        total={total}
        onSkip={onSkip}
        label="Guild pages"
      />

      <AppDialog
        open={selectedId !== null}
        onClose={onClose}
        title={detail?.name ?? 'Guild'}
        className="admin-guild-dialog"
      >
        <p className="sr-only" role="status">
          {!detail && !detailFailed ? 'Loading' : ''}
        </p>
        {detail ? (
          <GuildDetail
            detail={detail}
            memberTab={memberTab}
            onMemberTab={onMemberTab}
            onDelete={onDelete}
            onModerate={onModerate}
          />
        ) : detailFailed ? (
          <p className="error" role="alert">
            Could not load that guild.
          </p>
        ) : (
          <GuildDetailSkeleton />
        )}
      </AppDialog>
    </>
  );
}

function GuildDetail({
  detail,
  memberTab,
  onMemberTab,
  onDelete,
  onModerate,
}: {
  detail: AdminOrgDetail;
  memberTab: MemberTab;
  onMemberTab: (tab: MemberTab) => void;
  onDelete: (id: string, typedName: string) => void;
  onModerate: (member: AdminMember, action: 'block' | 'unblock' | 'delete') => void;
}) {
  // One list: guild and roster seats were the same people twice over. Each
  // row now says which seats it holds instead.
  const memberRows = detail.members ?? [];
  const requestRows = detail.pendingRequests ?? [];
  const tabs: { id: MemberTab; label: string; count: number }[] = [
    { id: 'members', label: 'Members', count: memberRows.length },
    { id: 'requests', label: 'Requests', count: requestRows.length },
  ];

  return (
    <section className="admin-detail">
      <p className="muted admin-detail-meta">
        {detail.owner
          ? `Owner: ${detail.owner.name} · ${detail.owner.email}`
          : 'No owner'}
        {' · '}Created {formatDate(detail.createdAt)}
      </p>
      <div className="admin-id-row">
        <CopyChip label="Code" value={detail.orgCode} />
        <GuildIdLine value={detail.freeFireGuildId} />
      </div>

      <div className="admin-stats">
        <Stat label="Guild members" value={detail.counts.guildMembers} />
        <Stat label="Active (24h)" value={detail.counts.activeGuildMembers24h} />
        <Stat label="Roster" value={detail.counts.rosterMembers} />
        <Stat label="Messages" value={detail.counts.messages} />
        <Stat label="Scrims" value={detail.counts.scrims} />
        <Stat label="Media" value={detail.counts.mediaPosts} />
        <Stat label="Stats" value={detail.counts.playerStats} />
      </div>

      <div className="pill-switch" role="tablist" aria-label="Members">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={memberTab === t.id}
            className={`pill-switch-btn${memberTab === t.id ? ' active' : ''}`}
            onClick={() => onMemberTab(t.id)}
          >
            {t.label} ({t.count})
          </button>
        ))}
      </div>

      {memberTab === 'requests' ? (
        <AdminDataTable caption="Join requests">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Name</th>
              <th scope="col">Email</th>
              <th scope="col">Asked</th>
            </tr>
          </thead>
          <tbody>
            {requestRows.length === 0 ? (
              <tr>
                <td className="admin-empty" colSpan={4}>
                  No one is waiting to join.
                </td>
              </tr>
            ) : (
              requestRows.map((r, index) => (
                <tr key={r.id}>
                  <td className="admin-sno" data-label="#">
                    {index + 1}
                  </td>
                  <th scope="row">{r.user.name}</th>
                  <td data-label="Email">{r.user.email}</td>
                  <td data-label="Asked">{formatDate(r.requestedAt)}</td>
                </tr>
              ))
            )}
          </tbody>
        </AdminDataTable>
      ) : (
        <MemberList members={memberRows} onModerate={onModerate} />
      )}

      <DangerZone detail={detail} onDelete={onDelete} />
    </section>
  );
}

/**
 * Guild deletion. The name has to be typed back rather than a yes/no box,
 * because this reaches across into an org the admin is not even in and wipes
 * its chat, media, stats and every membership — and the server demands the
 * same thing, so the field here is the API's requirement, not decoration.
 */
function DangerZone({
  detail,
  onDelete,
}: {
  detail: AdminOrgDetail;
  onDelete: (id: string, typedName: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');

  // Reset whenever a different guild is opened, so a name typed for one
  // guild can never be left sitting in the box for another.
  useEffect(() => {
    setOpen(false);
    setTyped('');
  }, [detail.id]);

  if (!open) {
    return (
      <div className="admin-danger">
        <button type="button" className="admin-danger-btn" onClick={() => setOpen(true)}>
          Delete this guild
        </button>
      </div>
    );
  }

  return (
    <form
      className="admin-danger admin-danger-open"
      onSubmit={(e) => {
        e.preventDefault();
        onDelete(detail.id, typed.trim());
      }}
    >
      <p>
        This deletes <strong>{detail.name}</strong> and every message, media
        post, stat, scrim and member seat in it. It cannot be undone.{' '}
        {detail.counts.guildMembers + detail.counts.rosterMembers} member seat
        (s) will be sent back to the join screen.
      </p>
      <label>
        Type <strong>{detail.name}</strong> to confirm
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={detail.name}
          aria-label="Type the guild name to confirm deletion"
        />
      </label>
      <div className="admin-danger-actions">
        <button type="button" onClick={() => setOpen(false)}>
          Cancel
        </button>
        <button
          type="submit"
          className="admin-danger-btn"
          disabled={typed.trim() !== detail.name}
        >
          Delete permanently
        </button>
      </div>
    </form>
  );
}

function MemberList({
  members,
  onModerate,
}: {
  members: AdminMember[];
  onModerate: (member: AdminMember, action: 'block' | 'unblock' | 'delete') => void;
}) {
  if (members.length === 0) return <p className="muted">Nobody here yet.</p>;
  return (
    <AdminDataTable caption="Members">
      <thead>
        <tr>
          <th scope="col">#</th>
          <th scope="col">Member</th>
          <th scope="col">Seat</th>
          <th scope="col">Last seen</th>
          <th scope="col">Account</th>
        </tr>
      </thead>
      <tbody>
        {members.map((m, index) => (
          <tr key={m.id}>
            <td className="admin-sno" data-label="#">
              {index + 1}
            </td>
            <th scope="row">
              <span className={`admin-dot ${m.online ? 'admin-dot-up' : 'admin-dot-idle'}`} />
              {m.name}
              {m.inGameName ? <span className="admin-ign"> · {m.inGameName}</span> : null}
              <span className="muted">
                {m.email}
                {m.emailVerified === false ? ' (unverified)' : ''}
                {m.phone ? ` · ${m.phone}` : ''}
                {m.inGameUid ? ` · UID ${m.inGameUid}` : ''}
              </span>
            </th>
            <td data-label="Seat">
              {seatLabel(m)}
              <span className="muted">Joined {formatDate(m.joinedAt)}</span>
            </td>
            <td data-label="Last seen">
              {m.online ? 'Online' : formatRelative(m.lastSeenAt)}
            </td>
            <td data-label="Account">
              <div className="admin-actions">
                <button
                  type="button"
                  className={`admin-voice-btn${m.blockedAt ? ' on' : ''}`}
                  onClick={() => onModerate(m, m.blockedAt ? 'unblock' : 'block')}
                  title={
                    m.blockedAt
                      ? `Blocked ${formatDate(m.blockedAt)}${m.blockedReason ? ` — ${m.blockedReason}` : ''}`
                      : 'Block this account'
                  }
                >
                  {m.blockedAt ? 'Blocked' : 'Block'}
                </button>
                <button
                  type="button"
                  className="admin-danger-btn admin-row-btn"
                  onClick={() => onModerate(m, 'delete')}
                  title="Delete this account permanently"
                >
                  Delete
                </button>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </AdminDataTable>
  );
}

/* ---------------- Voice access ---------------- */

function OrgCreatesTab({
  requests,
  total,
  skip,
  loading,
  onSkip,
  busyId,
  onBlock,
  onDelete,
}: {
  requests: AdminOrgCreationRequest[] | null;
  total: number;
  skip: number;
  loading: boolean;
  onSkip: (skip: number) => void;
  busyId: string | null;
  onBlock: (row: AdminOrgCreationRequest) => void;
  onDelete: (row: AdminOrgCreationRequest) => void;
}) {
  const rows = requests ?? [];
  const captionId = useId();

  return (
    <section className="admin-section">
      <h2>Pending org creates{total ? ` (${total})` : ''}</h2>
      <p className="muted admin-note">
        This list is for review. Block stops sign-in. Delete removes the account.
      </p>
      <p className="sr-only" role="status">
        {loading ? 'Loading' : ''}
      </p>
      <div
        className="admin-table-wrap"
        tabIndex={0}
        role="region"
        aria-labelledby={captionId}
      >
        <table className="admin-table" aria-busy={loading || undefined}>
          <caption id={captionId}>
            Org requests{total ? ` (${total})` : ''}
          </caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Org name</th>
              <th scope="col">Requester</th>
              <th scope="col">Game</th>
              <th scope="col">Requested</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={row.id}>
                <td className="admin-sno" data-label="#">
                  {skip + index + 1}
                </td>
                <th scope="row">
                  {row.name}
                  {row.freeFireGuildId ? (
                    <span className="muted">FF ID {row.freeFireGuildId}</span>
                  ) : null}
                </th>
                <td data-label="Requester">
                  {row.user?.name ?? 'Unknown'}
                  <span className="muted">{row.user?.email}</span>
                  {row.user?.blockedAt ? (
                    <span className="muted">Banned</span>
                  ) : null}
                </td>
                <td data-label="Game">{row.game}</td>
                <td data-label="Requested">{formatDate(row.createdAt)}</td>
                <td className="admin-actions-cell" data-label="Actions">
                  <div className="admin-actions">
                    <button
                      type="button"
                      className={`admin-req-btn${row.user?.blockedAt ? ' primary' : ''}`}
                      disabled={busyId === row.id || !!row.user?.blockedAt}
                      onClick={() => onBlock(row)}
                    >
                      {row.user?.blockedAt ? 'Blocked' : 'Block'}
                    </button>
                    <button
                      type="button"
                      className="admin-req-btn danger"
                      disabled={busyId === row.id}
                      onClick={() => onDelete(row)}
                    >
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {requests && rows.length === 0 ? (
              <tr>
                <td className="admin-empty" colSpan={6}>
                  No organization requests.
                </td>
              </tr>
            ) : null}
            {!requests ? <AdminTableSkeletonRows columns={6} rows={5} /> : null}
          </tbody>
        </table>
      </div>
      <AdminPager
        skip={skip}
        total={total}
        onSkip={onSkip}
        label="Org request pages"
      />
    </section>
  );
}

function VoiceAccessTab({
  users,
  busyId,
  onGrant,
  onRevoke,
}: {
  users: AdminDirectVoiceUser[] | null;
  busyId: string | null;
  onGrant: (email: string) => void;
  onRevoke: (userId: string) => void;
}) {
  const [email, setEmail] = useState('');
  const groups = groupByGuild(users ?? []);

  return (
    <>
      <section className="admin-section">
        <h2>Grant 1-on-1 voice</h2>
        <form
          className="admin-grant-form"
          onSubmit={(e) => {
            e.preventDefault();
            const value = email.trim();
            if (!value) return;
            onGrant(value);
            setEmail('');
          }}
        >
          <label htmlFor="direct-voice-email">Email</label>
          <input
            id="direct-voice-email"
            className="admin-search"
            type="email"
            name="email"
            placeholder="Email of the owner or member to grant"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="done"
          />
          <button type="submit" disabled={!email.trim() || busyId !== null}>
            Grant
          </button>
        </form>
        <p className="muted admin-note">
          Only the people listed below see the 1-on-1 voice section at all. A
          call needs the permission on <strong>both</strong> sides and both
          people in the <strong>same guild</strong> — so grant it to a pair
          inside one guild. You can also toggle it straight from a member row
          under Guilds.
        </p>
      </section>

      <section className="admin-section">
        <h2>Who has it ({users?.length ?? 0})</h2>
        {!users ? <ListSkeleton rows={5} /> : null}
        {users && users.length === 0 ? (
          <p className="muted">Nobody has 1-on-1 voice yet.</p>
        ) : null}
        {/* Grouped by guild, because that is the unit that can actually talk:
            two holders in different groups below cannot reach each other. */}
        {groups.map((group) => (
          <div key={group.key} className="admin-voice-group">
            <div className="admin-voice-group-head">
              <strong>{group.label}</strong>
              <span className="muted">
                {group.guildless
                  ? 'Granted, but in no guild — they can call nobody until they join one'
                  : group.users.length === 1
                    ? 'Only one person here — a call needs two in the same guild'
                    : `${group.users.length} people can call each other`}
              </span>
            </div>
            <AdminDataTable caption={`${group.label} voice access`}>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Name</th>
                  <th scope="col">Email</th>
                  <th scope="col">Access</th>
                </tr>
              </thead>
              <tbody>
                {group.users.map((u, index) => (
                  <tr key={u.id}>
                    <td className="admin-sno" data-label="#">
                      {index + 1}
                    </td>
                    <th scope="row">
                      {u.name}
                      {u.inGameName ? (
                        <span className="admin-ign"> · {u.inGameName}</span>
                      ) : null}
                    </th>
                    <td data-label="Email">{u.email}</td>
                    <td data-label="Access">
                      <button
                        type="button"
                        className="admin-voice-btn on"
                        disabled={busyId === u.id}
                        onClick={() => onRevoke(u.id)}
                      >
                        {busyId === u.id ? '…' : 'Revoke'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </AdminDataTable>
          </div>
        ))}
      </section>
    </>
  );
}

/**
 * Bucket holders by guild, no-guild last. A holder with no guild cannot call
 * anyone at all, so they are called out rather than quietly listed as if the
 * permission were working for them.
 */
function groupByGuild(users: AdminDirectVoiceUser[]) {
  const NO_GUILD = '__none__';
  const byGuild = new Map<
    string,
    {
      key: string;
      label: string;
      guildless: boolean;
      users: AdminDirectVoiceUser[];
    }
  >();
  for (const user of users) {
    const key = user.guild?.id ?? NO_GUILD;
    let group = byGuild.get(key);
    if (!group) {
      group = {
        key,
        label: user.guild?.name ?? 'No guild',
        guildless: !user.guild,
        users: [],
      };
      byGuild.set(key, group);
    }
    group.users.push(user);
  }
  return [...byGuild.values()].sort((a, b) =>
    a.key === NO_GUILD ? 1 : b.key === NO_GUILD ? -1 : 0,
  );
}

/* ---------------- Health ---------------- */

function HealthTab({ health }: { health: AdminHealth | null }) {
  if (!health) {
    return (
      <>
        <p className="sr-only" role="status">
          Loading
        </p>
        <section className="admin-section">
          <h2>API process</h2>
          <AdminStatsSkeleton count={5} />
        </section>
        <section className="admin-section">
          <h2>Probed now</h2>
          <ListSkeleton rows={4} />
        </section>
        <section className="admin-section">
          <h2>Configuration</h2>
          <ListSkeleton rows={4} />
        </section>
      </>
    );
  }

  const live = health.services.filter((s) => s.kind === 'live');
  const configured = health.services.filter((s) => s.kind === 'config');

  return (
    <>
      <section className="admin-section">
        <h2>API process</h2>
        <div className="admin-stats">
          <Stat label="Environment" text={health.process.env} />
          <Stat label="Uptime" text={formatUptime(health.process.uptimeSeconds)} />
          <Stat label="Memory" text={`${health.process.memoryMb} MB`} />
          <Stat label="Heap" text={`${health.process.heapUsedMb} MB`} />
          <Stat label="Node" text={health.process.nodeVersion} />
        </div>
        <p className="muted admin-note">
          Started {formatDate(health.process.startedAt)} · checked{' '}
          {formatRelative(health.checkedAt)} · re-checks every 30s on this tab.
        </p>
      </section>

      <section className="admin-section">
        <h2>Probed now</h2>
        <div className="list">
          {live.map((s) => (
            <ServiceRow key={s.key} check={s} />
          ))}
        </div>
      </section>

      <section className="admin-section">
        <h2>Configuration</h2>
        <div className="list">
          {configured.map((s) => (
            <ServiceRow key={s.key} check={s} />
          ))}
        </div>
        <p className="muted admin-note">
          These report whether credentials are present on the backend host —
          not that the provider answered. Nothing here calls out to a third
          party, so refreshing this page costs no quota.
        </p>
      </section>
    </>
  );
}

function ServiceRow({ check }: { check: adminApi.AdminServiceCheck }) {
  const dot =
    check.status === 'up'
      ? 'admin-dot-up'
      : check.status === 'down'
        ? 'admin-dot-down'
        : 'admin-dot-idle';
  return (
    <div className="list-row" style={{ cursor: 'default' }}>
      <span className={`admin-dot ${dot}`} />
      <span className="admin-cell">
        <strong>{check.label}</strong>
        <span>{check.detail}</span>
      </span>
      <span className="admin-row-meta">
        {check.status === 'up' ? 'OK' : check.status === 'down' ? 'Needs attention' : 'Off'}
        {typeof check.latencyMs === 'number' ? ` · ${check.latencyMs} ms` : ''}
      </span>
    </div>
  );
}

/* ---------------- Bits ---------------- */

function AdminBone({ className = '' }: { className?: string }) {
  return (
    <span
      className={`admin-skeleton-bone${className ? ` ${className}` : ''}`}
      aria-hidden="true"
    />
  );
}

function AdminStatsSkeleton({ count }: { count: number }) {
  return (
    <div
      className="admin-stats admin-stats--skeleton"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="admin-stat">
          <AdminBone className="admin-skeleton-bone--stat" />
          <AdminBone className="admin-skeleton-bone--label" />
        </div>
      ))}
    </div>
  );
}

function AdminTableSkeletonRows({
  columns,
  rows = 6,
}: {
  columns: number;
  rows?: number;
}) {
  return (
    <>
      {Array.from({ length: rows }, (_, i) => (
        <tr key={i} className="admin-skeleton-row" aria-hidden="true">
          {Array.from({ length: columns }, (_, j) => (
            <td key={j}>
              <AdminBone
                className={
                  j === 0
                    ? 'admin-skeleton-bone--sno'
                    : j === 1
                      ? 'admin-skeleton-bone--wide'
                      : 'admin-skeleton-bone--mid'
                }
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

function GuildDetailSkeleton() {
  return (
    <div
      className="admin-detail admin-detail--skeleton"
      aria-busy="true"
      aria-hidden="true"
      inert
    >
      <AdminBone className="admin-skeleton-bone--meta" />
      <div className="admin-id-row">
        <AdminBone className="admin-skeleton-bone--chip" />
        <AdminBone className="admin-skeleton-bone--chip" />
      </div>
      <AdminStatsSkeleton count={7} />
      <AdminBone className="admin-skeleton-bone--tabs" />
      <ListSkeleton rows={4} />
    </div>
  );
}

function AdminPager({
  skip,
  total,
  onSkip,
  label,
}: {
  skip: number;
  total: number;
  onSkip: (skip: number) => void;
  label: string;
}) {
  if (total <= PAGE_SIZE) return null;
  const pageEnd = Math.min(skip + PAGE_SIZE, total);
  return (
    <nav className="admin-pager" aria-label={label}>
      <button
        type="button"
        disabled={skip === 0}
        onClick={() => onSkip(Math.max(0, skip - PAGE_SIZE))}
      >
        Previous
      </button>
      <span className="muted">
        {skip + 1}–{pageEnd} of {total}
      </span>
      <button
        type="button"
        disabled={pageEnd >= total}
        onClick={() => onSkip(skip + PAGE_SIZE)}
      >
        Next
      </button>
    </nav>
  );
}

function AdminDataTable({
  caption,
  busy,
  children,
}: {
  caption: string;
  busy?: boolean;
  children: ReactNode;
}) {
  const captionId = useId();
  return (
    <div
      className="admin-table-wrap"
      tabIndex={0}
      role="region"
      aria-labelledby={captionId}
    >
      <table className="admin-table" aria-busy={busy || undefined}>
        <caption id={captionId} className="sr-only">
          {caption}
        </caption>
        {children}
      </table>
    </div>
  );
}

function Stat({
  label,
  value,
  text,
  accent,
}: {
  label: string;
  value?: number;
  text?: string;
  accent?: boolean;
}) {
  const display = text ?? (typeof value === 'number' ? value.toLocaleString() : '—');
  return (
    <div className={`admin-stat${accent ? ' admin-stat-accent' : ''}`}>
      <span className="admin-stat-value">{display}</span>
      <span className="admin-stat-label">{label}</span>
    </div>
  );
}

/** Which seats this person holds — the reason the two lists became one. */
function seatLabel(member: AdminMember): string {
  if (member.isOwner) return 'Owner';
  if (!member.inGuild) return `Roster only · ${member.rosterRole ?? 'no role'}`;
  const guild = member.guildRole ?? 'member';
  return member.onRoster ? `${guild} · on roster` : `${guild} · guild only`;
}

function formatUptime(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatRelative(iso: string | null): string {
  if (!iso) return 'never';
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}
