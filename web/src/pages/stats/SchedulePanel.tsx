import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as scrimsApi from '../../api/scrims';
import { uploadMediaFile } from '../../api/media';
import {
  CacheKeys,
  cacheFetch,
  cacheGet,
  cacheInvalidate,
  cacheSet,
  hasFreshEnough,
} from '../../api/queryCache';
import * as statsApi from '../../api/stats';
import { useAuth } from '../../auth/AuthContext';
import {
  ModeHistoryEntry,
  ScrimEvent,
  ScrimEventType,
  ScrimRoundResult,
  StatExtraction,
  StatMode,
} from '../../api/types';
import { AppDialog } from '../../ui/AppDialog';
import { ScheduleDateTimeField } from '../../ui/ScheduleDateTimeField';
import { SesLoader } from '../../ui/SesLoader';
import { ExtractionReviewModal } from './ExtractionReviewModal';
import { IconButton } from '../../ui/IconButton';

type ListView = 'upcoming' | 'past';

function lastRelevantDate(event: ScrimEvent): number {
  const last = event.rounds[event.rounds.length - 1];
  return new Date(last ? last.scheduledAt : event.scheduledAt).getTime();
}

function isHistorical(event: ScrimEvent): boolean {
  const last = event.rounds[event.rounds.length - 1];
  if (last?.result === 'ELIMINATED') return true;
  return lastRelevantDate(event) < Date.now();
}

type RoundDraft = {
  roundNumber: number;
  scheduledAt: string;
  result: ScrimRoundResult;
};

const RESULT_OPTIONS: Array<{ value: ScrimRoundResult; label: string }> = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'QUALIFIED', label: 'Qualified' },
  { value: 'ELIMINATED', label: 'Eliminated' },
];

function pad(n: number) {
  return String(n).padStart(2, '0');
}

/** Local datetime-local value; default evening slot like mobile. */
function defaultEventLocal(): string {
  const d = new Date();
  if (d.getHours() < 12) d.setHours(18, 0, 0, 0);
  else {
    d.setMinutes(0, 0, 0);
  }
  return toLocalInput(d);
}

function toLocalInput(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromLocalInput(value: string) {
  const d = new Date(value);
  return d;
}

function formatWhen(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function emptyRounds(): RoundDraft[] {
  return [
    {
      roundNumber: 1,
      scheduledAt: defaultEventLocal(),
      result: 'PENDING',
    },
  ];
}

function resultClass(result: ScrimRoundResult) {
  switch (result) {
    case 'QUALIFIED':
      return 'place-champ';
    case 'ELIMINATED':
      return 'place-dnf';
    default:
      return 'place-top';
  }
}

export function SchedulePanel({
  eventType,
  canManage = true,
}: {
  /** Omit to list scrims and tournaments together. */
  eventType?: ScrimEventType;
  /** IGL / coach / owner — everyone else can still view the schedule. */
  canManage?: boolean;
}) {
  const { org } = useAuth();
  const isReviewer = org?.role === 'COACH' || org?.isOwner === true;
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingUploadId = useRef<string | null>(null);
  const [uploadForId, setUploadForId] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<StatExtraction | null>(null);
  const tab = eventType;
  const [items, setItems] = useState<ScrimEvent[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ScrimEvent | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [type, setType] = useState<ScrimEventType>('TOURNAMENT');
  const [title, setTitle] = useState('');
  const [platform, setPlatform] = useState('');
  const [notes, setNotes] = useState('');
  const [remind30, setRemind30] = useState(false);
  const [remind10, setRemind10] = useState(true);
  const [rounds, setRounds] = useState<RoundDraft[]>(emptyRounds);
  const [listView, setListView] = useState<ListView>('upcoming');
  const [resultHistory, setResultHistory] = useState<ModeHistoryEntry[]>([]);
  const [extractions, setExtractions] = useState<StatExtraction[]>([]);

  const cacheKey = CacheKeys.scrimsList(tab ?? 'ALL');
  const historyKey = `${cacheKey}:history`;

  const reload = useCallback(async (opts?: { force?: boolean }) => {
    if (!opts?.force) {
      const cached = cacheGet<{
        events: ScrimEvent[];
        history: ModeHistoryEntry[];
        extractions: StatExtraction[];
      }>(cacheKey);
      if (cached && hasFreshEnough(cacheKey)) {
        setItems(cached.events);
        setResultHistory(cached.history);
        setExtractions(cached.extractions);
        return;
      }
      if (cached) {
        setItems(cached.events);
        setResultHistory(cached.history);
        setExtractions(cached.extractions);
      }
    }

    // Shared across Scrim/Tournament tabs — one /scrims round-trip.
    const allEvents = await cacheFetch(
      CacheKeys.scrimsAll(),
      () => scrimsApi.listScrims(),
      { force: opts?.force },
    );
    const filtered = tab
      ? allEvents.filter((e) => e.type === tab)
      : allEvents;
    const modes: StatMode[] = tab
      ? [tab === 'TOURNAMENT' ? 'TOURNAMENT' : 'SCRIM']
      : ['SCRIM', 'TOURNAMENT'];

    const extractionLists = await Promise.all(
      modes.map((m) =>
        statsApi.listExtractions(m).catch(() => [] as StatExtraction[]),
      ),
    );
    const extractionList = extractionLists.flat();
    let historyEntries =
      cacheGet<ModeHistoryEntry[]>(historyKey) ?? ([] as ModeHistoryEntry[]);
    const histories = await Promise.all(
      modes.map((m) =>
        statsApi
          .getModeHistory(m)
          .catch(() => ({ entries: [] as ModeHistoryEntry[] })),
      ),
    );
    historyEntries = histories.flatMap((h) => h.entries);
    cacheSet(historyKey, historyEntries);

    cacheSet(cacheKey, {
      events: filtered,
      history: historyEntries,
      extractions: extractionList,
    });
    setItems(filtered);
    setResultHistory(historyEntries);
    setExtractions(extractionList);
  }, [cacheKey, historyKey, tab]);

  useEffect(() => {
    reload().catch(() => setListError('Could not load scrims / tournaments'));
  }, [reload]);

  const upcoming = useMemo(
    () =>
      items
        .filter((e) => !isHistorical(e))
        .sort((a, b) => lastRelevantDate(a) - lastRelevantDate(b)),
    [items],
  );
  const past = useMemo(
    () =>
      items
        .filter(isHistorical)
        .sort((a, b) => lastRelevantDate(b) - lastRelevantDate(a)),
    [items],
  );
  const listRows = listView === 'upcoming' ? upcoming : past;
  const resultSummary = useMemo(() => {
    const tally = (mode: StatMode) =>
      resultHistory
        .filter((entry) => entry.mode === mode)
        .reduce(
          (acc, entry) => ({
            kills: acc.kills + entry.kills,
            assists: acc.assists + entry.assists,
            damage: acc.damage + entry.damage,
          }),
          { kills: 0, assists: 0, damage: 0 },
        );
    return {
      tournamentsPlayed: items.filter(
        (event) => event.type === 'TOURNAMENT' && isHistorical(event),
      ).length,
      scrimsPlayed: items.filter(
        (event) => event.type === 'SCRIM' && isHistorical(event),
      ).length,
      tournament: tally('TOURNAMENT'),
      scrim: tally('SCRIM'),
    };
  }, [items, resultHistory]);

  const typeLabel = tab === 'TOURNAMENT' ? 'Tournament' : tab === 'SCRIM' ? 'Scrim' : 'match';

  function openCreate() {
    setEditing(null);
    setType('SCRIM');
    setTitle('');
    setPlatform('');
    setNotes('');
    setRemind30(false);
    setRemind10(true);
    setRounds(emptyRounds());
    setError(null);
    setModalOpen(true);
  }

  function openEdit(event: ScrimEvent) {
    setEditing(event);
    setType(event.type);
    setTitle(event.title);
    setPlatform(event.platform ?? '');
    setNotes(event.notes ?? '');
    setRemind30(event.remind30);
    setRemind10(event.remind10);
    const source =
      event.rounds?.length > 0
        ? event.rounds
        : [
            {
              roundNumber: 1,
              scheduledAt: event.scheduledAt,
              result: 'PENDING' as ScrimRoundResult,
            },
          ];
    setRounds(
      source.map((r) => ({
        roundNumber: r.roundNumber,
        scheduledAt: toLocalInput(new Date(r.scheduledAt)),
        result: r.result,
      })),
    );
    setError(null);
    setModalOpen(true);
  }

  function closeModal() {
    if (busy) return;
    setModalOpen(false);
    setEditing(null);
    setError(null);
  }

  function updateRound(index: number, patch: Partial<RoundDraft>) {
    setRounds((prev) =>
      prev.map((r, i) => (i === index ? { ...r, ...patch } : r)),
    );
  }

  function addRound() {
    setRounds((prev) => {
      const last = prev[prev.length - 1];
      const next = fromLocalInput(last?.scheduledAt ?? defaultEventLocal());
      next.setDate(next.getDate() + 1);
      return [
        ...prev,
        {
          roundNumber: (last?.roundNumber ?? 0) + 1,
          scheduledAt: toLocalInput(next),
          result: 'PENDING',
        },
      ];
    });
  }

  function removeRound(index: number) {
    if (rounds.length <= 1) return;
    setRounds((prev) =>
      prev
        .filter((_, i) => i !== index)
        .map((r, i) => ({ ...r, roundNumber: i + 1 })),
    );
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError('Title is required');
      return;
    }
    const parsed = rounds.map((r) => ({
      roundNumber: r.roundNumber,
      scheduledAt: fromLocalInput(r.scheduledAt),
      result: r.result,
    }));
    if (parsed.some((r) => Number.isNaN(r.scheduledAt.getTime()))) {
      setError('Check every round date / time');
      return;
    }

    const activeRounds =
      type === 'SCRIM'
        ? [{ ...parsed[0], result: 'PENDING' as ScrimRoundResult }]
        : parsed;

    setBusy(true);
    setError(null);
    try {
      const input = {
        type,
        title: title.trim(),
        scheduledAt: activeRounds[0].scheduledAt.toISOString(),
        platform: platform.trim() || undefined,
        notes: notes.trim() || undefined,
        remind30,
        remind10,
        rounds: activeRounds.map((r) => ({
          roundNumber: r.roundNumber,
          scheduledAt: r.scheduledAt.toISOString(),
          result: r.result,
        })),
      };
      if (editing) {
        await scrimsApi.updateScrim(editing.id, input);
      } else {
        await scrimsApi.createScrim(input);
      }
      cacheInvalidate('scrims:');
      await reload({ force: true });
      setModalOpen(false);
      setEditing(null);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string | string[] } } })
          ?.response?.data?.message;
      setError(
        Array.isArray(msg)
          ? msg.join(', ')
          : typeof msg === 'string'
            ? msg
            : 'Could not save. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(event: ScrimEvent) {
    if (!window.confirm(`Remove "${event.title}"?`)) return;
    setBusy(true);
    try {
      await scrimsApi.deleteScrim(event.id);
      cacheInvalidate('scrims:');
      await reload({ force: true });
      if (editing?.id === event.id) {
        setModalOpen(false);
        setEditing(null);
        setError(null);
      }
    } catch {
      setListError('Could not delete entry');
    } finally {
      setBusy(false);
    }
  }

  async function uploadResult(event: ScrimEvent, file: File) {
    setUploadForId(event.id);
    setListError(null);
    try {
      const post = await uploadMediaFile(
        file,
        `${event.type} result: ${event.title}`,
      );
      const mode: StatMode =
        event.type === 'TOURNAMENT' ? 'TOURNAMENT' : 'SCRIM';
      const { created } = await statsApi.requestExtractions({
        mode,
        mediaPostIds: [post.id],
        scrimEventId: event.id,
      });
      cacheInvalidate('scrims:');
      await reload({ force: true });
      if (created[0]) setReviewing(created[0]);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })
        ?.response?.data?.message;
      setListError(
        typeof msg === 'string'
          ? msg
          : 'Could not run OCR — try a clearer scoreboard.',
      );
    } finally {
      setUploadForId(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          const id = pendingUploadId.current;
          pendingUploadId.current = null;
          if (file && id) {
            const event = items.find((x) => x.id === id);
            if (event) void uploadResult(event, file);
          } else {
            setUploadForId(null);
          }
        }}
      />
      {listError ? <p className="error">{listError}</p> : null}
      <div className="panel stats-schedule-panel">
        <div className="records-panel-head">
          <h3 style={{ margin: 0 }}>
            {tab ? `${typeLabel} schedule` : 'Schedule'}
            <span className="muted" style={{ marginLeft: 8, fontWeight: 500 }}>
              ({items.length})
            </span>
          </h3>
          {canManage ? (
            <button
              type="button"
              className="btn btn-primary topbar-add-btn"
              onClick={openCreate}
            >
              + {tab ? `Add ${typeLabel}` : 'Add schedule'}
            </button>
          ) : null}
        </div>

        <p className="muted" style={{ margin: '8px 0 0', fontSize: 13 }}>
          {canManage
            ? tab
              ? `Add ${typeLabel.toLowerCase()} date/time, then upload that match's scoreboard.`
              : 'Pick Scrim or Tournament, add the date, then upload that match’s scoreboard when the result is in.'
            : 'Scrim and tournament schedule is visible to everyone. Only the IGL (or coach/owner) can add entries or upload results.'}
        </p>

        <div className="sched-summary" aria-label="Results">
          <div className="sched-summary-card">
            <span>Tournaments played</span>
            <strong>{resultSummary.tournamentsPlayed}</strong>
          </div>
          <div className="sched-summary-card">
            <span>Scrims played</span>
            <strong>{resultSummary.scrimsPlayed}</strong>
          </div>
          <div className="sched-summary-card">
            <span>Tournament results</span>
            <strong>
              {resultSummary.tournament.kills}
              <small>K</small>
            </strong>
            <em>
              {resultSummary.tournament.assists}A · {resultSummary.tournament.damage} DMG
            </em>
          </div>
          <div className="sched-summary-card">
            <span>Scrim results</span>
            <strong>
              {resultSummary.scrim.kills}
              <small>K</small>
            </strong>
            <em>
              {resultSummary.scrim.assists}A · {resultSummary.scrim.damage} DMG
            </em>
          </div>
        </div>

        <div className="sched-view-row">
          <h4>{listView === 'upcoming' ? 'Upcoming' : 'Past'}</h4>
          <label className="sched-view-label" htmlFor="schedule-view">
            Show
            <select
              id="schedule-view"
              name="scheduleView"
              className="brand-select"
              value={listView}
              onChange={(e) => setListView(e.target.value as ListView)}
            >
              <option value="upcoming">Upcoming</option>
              <option value="past">Past</option>
            </select>
          </label>
        </div>

        <div className="record-table-wrap">
            <table className="record-table">
              <thead>
                <tr>
                  <th className="record-sno">#</th>
                  <th>Title</th>
                  <th>When</th>
                  <th>Status</th>
                  <th>Platform</th>
                  <th>By</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {listRows.map((event, index) => {
                  const lastRound =
                    event.rounds?.[event.rounds.length - 1] ?? null;
                  const when = lastRound?.scheduledAt ?? event.scheduledAt;
                  const status =
                    event.type === 'TOURNAMENT' && lastRound
                      ? lastRound.result
                      : 'PENDING';
                  const linked = extractions.find(
                    (ex) =>
                      ex.scrimEventId === event.id &&
                      (ex.status === 'CONFIRMED' || ex.status === 'PENDING'),
                  );
                  return (
                    <tr key={event.id}>
                      <td className="record-sno">{index + 1}</td>
                      <td>
                        <strong>{event.title}</strong>
                        <span className="record-note">
                          {event.type === 'TOURNAMENT' ? 'Tournament' : 'Scrim'}
                        </span>
                        {event.type === 'TOURNAMENT' && event.rounds?.length ? (
                          <span className="record-note">
                            {event.rounds.length} round
                            {event.rounds.length === 1 ? '' : 's'}
                          </span>
                        ) : null}
                        {linked ? (
                          <span className="record-note">
                            Result saved
                            {linked.status === 'PENDING'
                              ? ' · review pending'
                              : ''}
                          </span>
                        ) : null}
                      </td>
                      <td>{formatWhen(when)}</td>
                      <td>
                        <span className={`place-pill ${resultClass(status)}`}>
                          {status === 'PENDING'
                            ? 'Pending'
                            : status === 'QUALIFIED'
                              ? 'Qualified'
                              : 'Eliminated'}
                        </span>
                      </td>
                      <td>
                        <span className="record-note">
                          {event.platform?.trim() || '—'}
                        </span>
                      </td>
                      <td>
                        <span className="record-note">{event.createdByName}</span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {canManage ? (
                            <IconButton
                              icon="upload"
                              label="Upload result"
                              disabled={uploadForId === event.id}
                              onClick={() => {
                                pendingUploadId.current = event.id;
                                setUploadForId(event.id);
                                fileRef.current?.click();
                              }}
                            />
                          ) : null}
                          <IconButton
                            icon="edit"
                            label="Edit"
                            onClick={() => openEdit(event)}
                          />
                          <IconButton
                            icon="trash"
                            label="Delete"
                            danger
                            onClick={() => onDelete(event)}
                            disabled={busy}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {listRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="muted">
                      {listView === 'upcoming'
                        ? tab
                          ? `No upcoming ${typeLabel.toLowerCase()}s. Tap Add ${typeLabel}.`
                          : 'No upcoming matches. Tap Add schedule.'
                        : tab
                          ? `No past ${typeLabel.toLowerCase()}s yet.`
                          : 'No past matches yet.'}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
      </div>

      {reviewing ? (
        <ExtractionReviewModal
          extraction={reviewing}
          isReviewer={isReviewer}
          onClose={() => setReviewing(null)}
          onDone={() => undefined}
        />
      ) : null}

      <AppDialog
        open={modalOpen}
        onClose={closeModal}
        title={editing ? 'Edit entry' : 'Add Scrim / Tournament'}
        wide
      >
            <form className="sched-form" onSubmit={onSubmit}>
              <div className="field">
                <label htmlFor="scrim-type">Type</label>
                <select
                  id="scrim-type"
                  name="type"
                  className="brand-select"
                  value={type}
                  onChange={(e) => {
                    const next = e.target.value as ScrimEventType;
                    setType(next);
                    if (next === 'SCRIM') {
                      setRounds((prev) => [{ ...prev[0], result: 'PENDING' }]);
                    }
                  }}
                >
                  <option value="SCRIM">Scrim</option>
                  <option value="TOURNAMENT">Tournament</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="scrim-title">Title</label>
                <input
                  id="scrim-title"
                  name="title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={
                    type === 'TOURNAMENT'
                      ? 'e.g. FFWS Qualifier Day 1'
                      : 'e.g. Practice vs Team Beta'
                  }
                  required
                  autoFocus
                />
              </div>

              <fieldset className="sched-fieldset">
                <legend>Team reminders</legend>
                <label className="sched-check">
                  <input
                    type="checkbox"
                    name="remind30"
                    checked={remind30}
                    onChange={(e) => setRemind30(e.target.checked)}
                  />
                  30 minutes before (optional)
                </label>
                <label className="sched-check">
                  <input
                    type="checkbox"
                    name="remind10"
                    checked={remind10}
                    onChange={(e) => setRemind10(e.target.checked)}
                  />
                  15 minutes before (default)
                </label>
              </fieldset>

              {type === 'SCRIM' ? (
                <ScheduleDateTimeField
                  id="scrim-when"
                  label="Match date & time"
                  value={rounds[0]?.scheduledAt ?? defaultEventLocal()}
                  onChange={(scheduledAt) => updateRound(0, { scheduledAt })}
                />
              ) : (
                <div className="field">
                  <span className="field-label">Rounds</span>
                  <p className="muted" style={{ margin: '0 0 10px', fontSize: 13 }}>
                    Add rounds as you qualify. Set the next round date after
                    each qualify.
                  </p>
                  <div className="scrim-rounds">
                    {rounds.map((round, index) => (
                      <div
                        key={`round-${round.roundNumber}-${index}`}
                        className="scrim-round-card"
                      >
                        <div className="scrim-round-head">
                          <strong>Round {round.roundNumber}</strong>
                          {rounds.length > 1 ? (
                            <IconButton
                              icon="trash"
                              label="Remove"
                              danger
                              onClick={() => removeRound(index)}
                            />
                          ) : null}
                        </div>
                        <ScheduleDateTimeField
                          id={`round-when-${index}`}
                          label={`Round ${round.roundNumber} date & time`}
                          value={round.scheduledAt}
                          onChange={(scheduledAt) =>
                            updateRound(index, { scheduledAt })
                          }
                        />
                        <div
                          className="sched-segment"
                          role="group"
                          aria-label={`Round ${round.roundNumber} result`}
                        >
                          {RESULT_OPTIONS.map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              className={round.result === opt.value ? 'is-active' : undefined}
                              aria-pressed={round.result === opt.value}
                              onClick={() => {
                                updateRound(index, { result: opt.value });
                                if (
                                  opt.value === 'QUALIFIED' &&
                                  index === rounds.length - 1
                                ) {
                                  addRound();
                                }
                              }}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                  {rounds[rounds.length - 1]?.result === 'QUALIFIED' ? (
                    <IconButton
                      icon="plus"
                      label="Add round"
                      className="icon-btn-inline"
                      onClick={addRound}
                    />
                  ) : null}
                </div>
              )}

              <div className="field">
                <label htmlFor="scrim-platform">Platform / link</label>
                <input
                  id="scrim-platform"
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value)}
                  placeholder="Discord invite, lobby ID…"
                />
              </div>
              <div className="field">
                <label htmlFor="scrim-notes">Notes</label>
                <textarea
                  id="scrim-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                  placeholder="Drop plan, roster, custom room…"
                />
              </div>

              {error ? <p className="error">{error}</p> : null}

              <div className="modal-actions">
                {editing ? (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ color: 'var(--danger)', marginRight: 'auto' }}
                    disabled={busy}
                    onClick={() => onDelete(editing)}
                  >
                    Delete
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={closeModal}
                  disabled={busy}
                >
                  Cancel
                </button>
                <button
                  className="btn btn-primary modal-submit"
                  type="submit"
                  disabled={busy}
                >
                  {editing
                    ? 'Save changes'
                    : `Add ${type === 'TOURNAMENT' ? 'Tournament' : 'Scrim'}`}
                </button>
              </div>
            </form>
      </AppDialog>
      {busy ? <SesLoader label="Saving event" /> : null}
      {uploadForId ? <SesLoader label="Running OCR" /> : null}
    </>
  );
}
