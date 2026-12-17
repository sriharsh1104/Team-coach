import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link } from 'react-router-dom';
import * as orgApi from '../api/org';
import { OrgDetail, OrgMember } from '../api/types';
import { useAuth } from '../auth/AuthContext';

function errorMessage(err: unknown, fallback: string) {
  const msg = (err as { response?: { data?: { message?: string | string[] } } })
    ?.response?.data?.message;
  return Array.isArray(msg) ? msg.join(', ') : msg?.toString() || fallback;
}

/** Owner-only org settings — mirrors mobile OrgSettingsScreen. */
export function OrgSettingsPage() {
  const { org, refreshOrg } = useAuth();
  const [detail, setDetail] = useState<OrgDetail | null>(null);
  const [ffDraft, setFfDraft] = useState('');
  const [ffSaving, setFfSaving] = useState(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [ownerSearch, setOwnerSearch] = useState('');
  const [transferBusy, setTransferBusy] = useState(false);
  const transferDialogRef = useRef<HTMLDialogElement | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await orgApi.getMyOrg();
      setDetail(next);
      setFfDraft(next.freeFireGuildId ?? '');
      setError(null);
    } catch (err: unknown) {
      setError(errorMessage(err, 'Could not load org settings'));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const dialog = transferDialogRef.current;
    if (!dialog) return;
    if (pickerOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [pickerOpen]);

  const transferCandidates = useMemo(
    () => (detail?.members ?? []).filter((m) => !m.isOwner),
    [detail],
  );

  const filteredCandidates = useMemo(() => {
    const q = ownerSearch.trim().toLowerCase();
    if (!q) return transferCandidates;
    return transferCandidates.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        (m.inGameName ?? '').toLowerCase().includes(q),
    );
  }, [transferCandidates, ownerSearch]);

  if (org && !org.isOwner) {
    return (
      <div className="content org-settings-page">
        <h1>Org Settings</h1>
        <p className="muted">Only the org owner can change these settings.</p>
      </div>
    );
  }

  async function onSaveFf(e: FormEvent) {
    e.preventDefault();
    setFfSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await orgApi.setFreeFireGuildId(ffDraft.trim() || null);
      setDetail((prev) =>
        prev ? { ...prev, freeFireGuildId: res.freeFireGuildId } : prev,
      );
      setFfDraft(res.freeFireGuildId ?? '');
      setNotice(
        res.freeFireGuildId
          ? 'Free Fire guild ID saved'
          : 'Free Fire guild ID cleared',
      );
    } catch (err: unknown) {
      setError(errorMessage(err, 'Could not save Free Fire guild ID'));
    } finally {
      setFfSaving(false);
    }
  }

  async function onToggleHistory(next: boolean) {
    if (!detail || historyBusy) return;
    setHistoryBusy(true);
    setError(null);
    setDetail((prev) =>
      prev ? { ...prev, historyVisibleToNewMembers: next } : prev,
    );
    try {
      const res = await orgApi.updateOrgSettings(next);
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              historyVisibleToNewMembers: res.historyVisibleToNewMembers,
            }
          : prev,
      );
      setNotice(
        res.historyVisibleToNewMembers
          ? 'New members can now see full chat history'
          : 'New members only see chat from when they join',
      );
    } catch (err: unknown) {
      setDetail((prev) =>
        prev ? { ...prev, historyVisibleToNewMembers: !next } : prev,
      );
      setError(errorMessage(err, 'Could not update chat history setting'));
    } finally {
      setHistoryBusy(false);
    }
  }

  async function onPickOwner(member: OrgMember) {
    if (
      !window.confirm(
        `Transfer ownership to ${member.name}? You will no longer be the owner.`,
      )
    ) {
      return;
    }
    setTransferBusy(true);
    setError(null);
    setNotice(null);
    try {
      await orgApi.transferOwnership(member.userId);
      setPickerOpen(false);
      setOwnerSearch('');
      setNotice(`${member.name} is now the owner`);
      await refreshOrg();
      await load();
    } catch (err: unknown) {
      setError(errorMessage(err, 'Could not transfer ownership'));
    } finally {
      setTransferBusy(false);
    }
  }

  return (
    <div className="content org-settings-page">
      <h1>Org Settings</h1>
      <p className="muted">
        Owner controls for your org — chat history, Free Fire guild ID, links,
        and ownership transfer.
      </p>
      {error ? <p className="error">{error}</p> : null}
      {notice ? <p className="muted">{notice}</p> : null}

      <div className="org-settings-grid">
        {detail ? (
          <section className="card org-settings-card">
            <h2>Chat History For New Members</h2>
            <p className="muted">
              Let a new member see Team Chat messages from before they joined.
            </p>
            <label className="org-settings-switch">
              <input
                type="checkbox"
                role="switch"
                checked={detail.historyVisibleToNewMembers}
                disabled={historyBusy}
                aria-label="Chat history for new members"
                onChange={(e) => void onToggleHistory(e.target.checked)}
              />
              <span>
                {detail.historyVisibleToNewMembers
                  ? 'On — full history visible'
                  : 'Off — only messages after they join'}
              </span>
            </label>
          </section>
        ) : null}

        <section className="card org-settings-card">
          <h2>Org Links</h2>
          <p className="muted">
            Public contact links for this org. Members can view them; only you
            can edit.
          </p>
          <Link className="btn btn-primary" to="/social">
            Manage Org Links
          </Link>
        </section>

        {detail ? (
          <form onSubmit={onSaveFf} className="card org-settings-card">
            <h2>Free Fire Guild ID</h2>
            <p className="muted">
              In-game guild number teammates can search in Free Fire. Shown
              beside Org Code with a copy button in the app header.
            </p>
            <div className="field">
              <label htmlFor="ff-guild">Guild ID</label>
              <input
                id="ff-guild"
                inputMode="numeric"
                pattern="[0-9]*"
                value={ffDraft}
                onChange={(e) =>
                  setFfDraft(e.target.value.replace(/\D/g, ''))
                }
                placeholder="e.g. 3015174327"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
              />
            </div>
            <button
              className="btn btn-primary"
              type="submit"
              disabled={
                ffSaving || ffDraft === (detail.freeFireGuildId ?? '')
              }
            >
              {ffSaving ? 'Saving…' : 'Save Guild ID'}
            </button>
          </form>
        ) : null}

        <section className="card org-settings-card">
          <h2>Transfer Ownership</h2>
          <p className="muted">
            Pass ownership to another roster member. You will lose owner
            controls.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            disabled={transferCandidates.length === 0 || transferBusy}
            onClick={() => {
              setOwnerSearch('');
              setPickerOpen(true);
            }}
          >
            Choose New Owner
          </button>
          {transferCandidates.length === 0 ? (
            <p className="muted" style={{ marginTop: 10 }}>
              No other roster members yet — add someone before transferring.
            </p>
          ) : null}
        </section>
      </div>

      <dialog
        ref={transferDialogRef}
        className="org-transfer-dialog"
        closedby="any"
        aria-labelledby="org-transfer-title"
        onClose={() => {
          setPickerOpen(false);
          setOwnerSearch('');
        }}
      >
        <h1 id="org-transfer-title">Choose New Owner</h1>
        <input
          type="search"
          className="org-transfer-search"
          value={ownerSearch}
          onChange={(e) => setOwnerSearch(e.target.value)}
          placeholder="Search roster…"
          aria-label="Search roster members"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
        />
        <div className="org-transfer-list" role="listbox">
          {filteredCandidates.map((m) => (
            <button
              key={m.userId}
              type="button"
              role="option"
              className="org-transfer-row"
              disabled={transferBusy}
              onClick={() => void onPickOwner(m)}
            >
              <strong>{m.name}</strong>
              <span>
                {m.inGameName ? `@${m.inGameName}` : m.role ?? 'Roster member'}
              </span>
            </button>
          ))}
          {filteredCandidates.length === 0 ? (
            <p className="muted">No matching members.</p>
          ) : null}
        </div>
        <form method="dialog">
          <button type="submit" className="btn btn-ghost">
            Cancel
          </button>
        </form>
      </dialog>
    </div>
  );
}
