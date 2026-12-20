import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { resolveMediaUrl } from '../api/client';
import * as statusApi from '../api/status';
import type {
  StatusBundle,
  StatusContact,
  StatusFeed,
  StatusItem,
  StatusPrivacy,
} from '../api/status';
import { useAuth } from '../auth/AuthContext';
import { AppDialog } from '../ui/AppDialog';
import { ListSkeleton } from '../ui/ListSkeleton';

const BACKGROUNDS = ['#1f2a44', '#0f766e', '#9f1239', '#7c3aed', '#b45309'];
const IMAGE_MS = 5000;

const STATUS_TTL_MS = 24 * 60 * 60 * 1000;

function parseTimestamp(value: unknown): number | null {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const direct = new Date(value).getTime();
  if (Number.isFinite(direct)) return direct;
  const normalized = new Date(value.trim().replace(' ', 'T')).getTime();
  return Number.isFinite(normalized) ? normalized : null;
}

function statusExpiryMs(expiresAt: unknown, createdAt?: unknown): number | null {
  const expiry = parseTimestamp(expiresAt);
  if (expiry != null) return expiry;
  const created = parseTimestamp(createdAt);
  return created == null ? null : created + STATUS_TTL_MS;
}

function statusIsExpired(
  expiresAt: unknown,
  createdAt: unknown,
  now: number,
) {
  const expiry = statusExpiryMs(expiresAt, createdAt);
  return expiry != null && expiry <= now;
}

function timeLeft(expiresAt: unknown, createdAt: unknown, now: number) {
  const expiry = statusExpiryMs(expiresAt, createdAt);
  if (expiry == null) return '';
  const ms = expiry - now;
  if (ms <= 0) return 'Expired';
  const totalMin = Math.max(1, Math.ceil(ms / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h <= 0 ? `${m}m left` : `${h}h ${m}m left`;
}

function statusAge(createdAt: string) {
  const created = new Date(createdAt).getTime();
  if (!Number.isFinite(created)) return '';
  const min = Math.max(0, Math.round((Date.now() - created) / 60000));
  if (min < 1) return 'Just now';
  if (min < 60) return `${min}m`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

function thumb(bundle: StatusBundle) {
  const last = bundle.items[bundle.items.length - 1];
  if (!last) return null;
  if (last.gifUrl) return last.gifUrl;
  return resolveMediaUrl(last.mediaUrl);
}

export function StatusPage() {
  const { user, org } = useAuth();
  const navigate = useNavigate();
  const [feed, setFeed] = useState<StatusFeed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const reload = useCallback(async () => {
    try {
      const next = await statusApi.listOrgStatuses();
      setFeed(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load status');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => void reload(), 20000);
    return () => window.clearInterval(timer);
  }, [reload]);

  const liveBundle = (bundle: StatusBundle | null | undefined): StatusBundle | null => {
    if (!bundle) return null;
    const items = bundle.items.filter(
      (item) => !statusIsExpired(item.expiresAt, item.createdAt, now),
    );
    if (!items.length) return null;
    return {
      ...bundle,
      items,
      allViewed: items.every((item) => item.viewed),
      latestAt: items[items.length - 1]?.createdAt ?? bundle.latestAt,
    };
  };
  const liveRows = (rows: StatusBundle[] | undefined) =>
    (rows ?? [])
      .map((row) => liveBundle(row))
      .filter((row): row is StatusBundle => row != null);

  const uniqueItems = (bundle: StatusBundle): StatusBundle => {
    const seen = new Set<string>();
    const items = bundle.items.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
    return items.length === bundle.items.length ? bundle : { ...bundle, items };
  };
  const takenUsers = new Set<string>();
  const withoutDuplicates = (rows: StatusBundle[]) => {
    const out: StatusBundle[] = [];
    for (const row of rows) {
      if (takenUsers.has(row.userId)) continue;
      takenUsers.add(row.userId);
      out.push(uniqueItems(row));
    }
    return out;
  };

  const mineLive = liveBundle(feed?.mine);
  const mine = mineLive ? uniqueItems(mineLive) : null;
  if (mine) takenUsers.add(mine.userId);
  if (user?.id) takenUsers.add(user.id);
  const recent = withoutDuplicates(liveRows(feed?.recent));
  const viewed = withoutDuplicates(liveRows(feed?.viewed));
  const muted = withoutDuplicates(liveRows(feed?.muted));

  const queue = useMemo(() => {
    const list: StatusBundle[] = [];
    if (mine) list.push(mine);
    list.push(...recent, ...viewed, ...muted);
    return list;
  }, [mine, muted, recent, viewed]);

  useEffect(() => {
    if (viewerId && !queue.some((row) => row.userId === viewerId)) {
      setViewerId(null);
    }
  }, [queue, viewerId]);

  return (
    <>
      <div className="topbar">
        <div>
          <h1>Updates</h1>
          <p>Status updates disappear after 24 hours.</p>
        </div>
        <div className="status-top-actions">
          <button type="button" className="btn" onClick={() => setPrivacyOpen(true)}>
            Privacy
          </button>
        </div>
      </div>
      <div className="content status-page">
        {loading && !feed ? <ListSkeleton /> : null}
        {error && !feed ? (
          <p className="error">
            {error}{' '}
            <button type="button" className="btn" onClick={() => void reload()}>
              Retry
            </button>
          </p>
        ) : null}

        <h2 className="status-section">Status</h2>
        <div className="status-cards">
          <div className="status-tile-wrap">
            <button
              type="button"
              className="status-tile"
              onClick={() =>
                mine ? setViewerId(mine.userId) : setComposerOpen(true)
              }
            >
              {mine && thumb(mine) ? (
                <img src={thumb(mine) ?? ''} alt="" />
              ) : (
                <span className="status-tile-empty status-mine-bg" />
              )}
              <span className={`status-ring status-corner-ring${mine ? '' : ' empty'}`}>
                {user?.avatarUrl ? (
                  <img src={resolveMediaUrl(user.avatarUrl) ?? ''} alt="" />
                ) : (
                  <span>{(user?.name?.[0] ?? '?').toUpperCase()}</span>
                )}
              </span>
              <span className="status-card-name">{mine ? 'My status' : 'Add status'}</span>
            </button>
            <button
              type="button"
              className="status-plus"
              aria-label="Add status"
              onClick={() => setComposerOpen(true)}
            >
              +
            </button>
          </div>
          {recent.map((row) => (
            <StatusTile key={row.userId} bundle={row} now={now} onOpen={setViewerId} />
          ))}
        </div>

        {viewed.length > 0 ? (
          <>
            <h2 className="status-section">Viewed updates</h2>
            <div className="status-cards">
              {viewed.map((row) => (
                <StatusTile key={row.userId} bundle={row} now={now} onOpen={setViewerId} />
              ))}
            </div>
          </>
        ) : null}

        {muted.length > 0 ? (
          <>
            <h2 className="status-section">Muted updates</h2>
            <div className="status-cards">
              {muted.map((row) => (
                <StatusTile
                  key={row.userId}
                  bundle={row}
                  now={now}
                  muted
                  onOpen={setViewerId}
                />
              ))}
            </div>
          </>
        ) : null}

        {!loading && !(recent.length || viewed.length || muted.length) ? (
          <p className="muted">No recent updates</p>
        ) : null}
      </div>

      {composerOpen ? (
        <StatusComposer
          privacy={feed?.privacy}
          onClose={() => setComposerOpen(false)}
          onPosted={() => {
            setComposerOpen(false);
            void reload();
          }}
        />
      ) : null}

      <StatusPrivacyDialog
        open={privacyOpen}
        privacy={feed?.privacy}
        onClose={() => setPrivacyOpen(false)}
        onSaved={() => void reload()}
      />

      {viewerId ? (
        <StatusViewer
          bundles={queue}
          startUserId={viewerId}
          onClose={() => {
            setViewerId(null);
            void reload();
          }}
          onReply={(channelKey) => {
            setViewerId(null);
            navigate(
              `${org ? '/app' : '/guild/chat'}?channel=${encodeURIComponent(channelKey)}`,
            );
          }}
        />
      ) : null}
    </>
  );
}

function StatusTile({
  bundle,
  muted = false,
  now,
  onOpen,
}: {
  bundle: StatusBundle;
  muted?: boolean;
  now: number;
  onOpen: (userId: string) => void;
}) {
  const src = thumb(bundle);
  const last = bundle.items[bundle.items.length - 1];
  const timeLabel = timeLeft(last?.expiresAt, last?.createdAt ?? bundle.latestAt, now);
  return (
    <button
      type="button"
      className="status-tile-wrap"
      onClick={() => onOpen(bundle.userId)}
    >
      <span className={`status-tile${bundle.allViewed ? ' seen' : ''}`}>
        {src ? (
          <img src={src} alt="" />
        ) : (
          <span
            className="status-tile-empty"
            style={{ background: last?.backgroundColor || '#1f2a44' }}
          >
            {last?.text || 'Status'}
          </span>
        )}
        <span className={`status-ring${bundle.allViewed ? ' viewed' : ''}`}>
          {bundle.avatarUrl ? (
            <img src={resolveMediaUrl(bundle.avatarUrl) ?? ''} alt="" />
          ) : (
            <span>{bundle.name[0]?.toUpperCase() ?? '?'}</span>
          )}
        </span>
        <span className="status-card-name">
          {bundle.name}
          {muted ? ' · Muted' : ''}
        </span>
      </span>
      {timeLabel ? <small>{timeLabel}</small> : null}
    </button>
  );
}

function StatusComposer({
  privacy,
  onClose,
  onPosted,
}: {
  privacy?: StatusPrivacy;
  onClose: () => void;
  onPosted: () => void;
}) {
  const [text, setText] = useState('');
  const [caption, setCaption] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [bg, setBg] = useState(BACKGROUNDS[0]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [gifUrl, setGifUrl] = useState<string | null>(null);
  const [gifs, setGifs] = useState<Array<{ id: string; url: string; previewUrl: string }>>([]);
  const [contacts, setContacts] = useState<StatusContact[]>([]);
  const [mentionIds, setMentionIds] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const [picking, setPicking] = useState(true);

  useEffect(() => {
    void statusApi.listStatusContacts().then(setContacts).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.files?.[0] ?? null;
    if (next?.type.startsWith('video/') && next.size >= 5 * 1024 * 1024) {
      setError('Status videos must be under 5 MB');
      event.target.value = '';
      return;
    }
    setError(null);
    setFile(next);
    setGifUrl(null);
    if (next) setPicking(false);
  };

  const publish = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await statusApi.createStatus(
        {
          text: file || gifUrl ? '' : text,
          caption: file || gifUrl ? caption || text : '',
          kind: gifUrl ? 'GIF' : file?.type.startsWith('video/') ? 'VIDEO' : file ? 'IMAGE' : 'TEXT',
          backgroundColor: !file && !gifUrl ? bg : undefined,
          gifUrl: gifUrl ?? undefined,
          audienceMode: privacy?.mode,
          audienceUserIds: privacy?.audienceUserIds,
          mentionUserIds: mentionIds,
          clientId: crypto.randomUUID(),
          file,
        },
        { signal: controller.signal, onProgress: setProgress },
      );
      onPosted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  return (
    <AppDialog open title="Add status" onClose={onClose} wide>
      <div className="status-composer">
        {picking ? (
          <div className="status-recents">
            <div className="status-recents-head">
              <strong>Recents</strong>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setFile(null);
                  setGifUrl(null);
                  setPicking(false);
                }}
              >
                Text
              </button>
            </div>
            <div className="status-recents-grid">
              <button
                type="button"
                className="status-pick-cell"
                onClick={() => cameraRef.current?.click()}
              >
                Camera
              </button>
              <button
                type="button"
                className="status-pick-cell"
                onClick={() => fileRef.current?.click()}
              >
                Gallery
              </button>
              <button
                type="button"
                className="status-pick-cell"
                onClick={() => {
                  setFile(null);
                  setGifUrl(null);
                  setPicking(false);
                }}
              >
                Text
              </button>
              <button
                type="button"
                className="status-pick-cell"
                onClick={() =>
                  void statusApi
                    .listTrendingGifs()
                    .then((rows) => {
                      setGifs(rows);
                      setPicking(false);
                    })
                    .catch(() => setError('GIFs are not configured (GIPHY_API_KEY)'))
                }
              >
                GIF
              </button>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*,video/*"
              hidden
              onChange={onPick}
            />
            <input
              ref={cameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              onChange={onPick}
            />
            <p className="muted">
              Pick a photo, or a video under 5 MB. You can post up to 10 statuses
              in a day, one after another. Deleted statuses still count toward
              the 10.
            </p>
          </div>
        ) : !file && !gifUrl ? (
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={700}
            placeholder="Leave a line for the squad"
            style={{ background: bg }}
          />
        ) : previewUrl && file?.type.startsWith('video/') ? (
          <video src={previewUrl} controls preload="metadata" />
        ) : (
          <img src={gifUrl ?? previewUrl ?? ''} alt="" />
        )}
        {!picking && (file || gifUrl) ? (
          <input
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Add a caption"
          />
        ) : !picking ? (
          <div className="status-swatches">
            {BACKGROUNDS.map((color) => (
              <button
                key={color}
                type="button"
                style={{ background: color }}
                aria-label={`Background ${color}`}
                onClick={() => setBg(color)}
              />
            ))}
          </div>
        ) : null}
        {!picking ? (
        <div className="status-composer-actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              setFile(null);
              setGifUrl(null);
              setPicking(true);
            }}
          >
            Recents
          </button>
          <button
            type="button"
            className="btn"
            onClick={() =>
              void statusApi
                .listTrendingGifs()
                .then(setGifs)
                .catch(() => setError('GIFs are not configured (GIPHY_API_KEY)'))
            }
          >
            GIF
          </button>
        </div>
        ) : null}
        {gifs.length ? (
          <div className="status-gif-grid">
            {gifs.map((gif) => (
              <button
                key={gif.id}
                type="button"
                onClick={() => {
                  setGifUrl(gif.url);
                  setFile(null);
                  setGifs([]);
                  setPicking(false);
                }}
              >
                <img src={gif.previewUrl} alt="" loading="lazy" />
              </button>
            ))}
          </div>
        ) : null}
        {!picking ? (
        <label>
          Mention
          <select
            multiple
            value={mentionIds}
            onChange={(e) =>
              setMentionIds([...e.target.selectedOptions].map((o) => o.value))
            }
          >
            {contacts.map((c) => (
              <option key={c.userId} value={c.userId}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        ) : null}
        {!picking && busy ? (
          <p>
            Uploading {Math.round(progress * 100)}%{' '}
            <button type="button" className="btn" onClick={() => abortRef.current?.abort()}>
              Cancel
            </button>
          </p>
        ) : null}
        {error ? <p className="error">{error}</p> : null}
        {!picking ? (
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void publish()}>
          {error ? 'Retry' : 'Share Status'}
        </button>
        ) : null}
      </div>
    </AppDialog>
  );
}

function StatusPrivacyDialog({
  open,
  privacy,
  onClose,
  onSaved,
}: {
  open: boolean;
  privacy?: StatusPrivacy;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<StatusPrivacy | null>(privacy ?? null);
  const [contacts, setContacts] = useState<StatusContact[]>([]);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) return;
    setDraft(privacy ?? null);
    void statusApi.listStatusContacts().then(setContacts).catch(() => undefined);
  }, [open, privacy]);

  if (!draft) {
    return (
      <AppDialog open={open} title="Status privacy" onClose={onClose}>
        <p>Loading…</p>
      </AppDialog>
    );
  }

  return (
    <AppDialog open={open} title="Status privacy" onClose={onClose} wide>
      <p>Defaults apply to new statuses only. Existing updates keep their original audience.</p>
      {(
        [
          ['CONTACTS', 'My Contacts'],
          ['CONTACTS_EXCEPT', 'My Contacts Except'],
          ['ONLY_SHARE_WITH', 'Only Share With'],
        ] as const
      ).map(([mode, label]) => (
        <label key={mode} className="status-privacy-option">
          <input
            type="radio"
            name="status-audience"
            checked={draft.mode === mode}
            onChange={() => setDraft({ ...draft, mode })}
          />
          {label}
        </label>
      ))}
      {draft.mode !== 'CONTACTS' ? (
        <>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search contacts"
          />
          {contacts
            .filter((c) => c.name.toLowerCase().includes(query.toLowerCase()))
            .map((c) => (
              <label key={c.userId} className="status-privacy-option">
                <input
                  type="checkbox"
                  checked={draft.audienceUserIds.includes(c.userId)}
                  onChange={() =>
                    setDraft({
                      ...draft,
                      audienceUserIds: draft.audienceUserIds.includes(c.userId)
                        ? draft.audienceUserIds.filter((id) => id !== c.userId)
                        : [...draft.audienceUserIds, c.userId],
                    })
                  }
                />
                {c.name}
              </label>
            ))}
        </>
      ) : null}
      {(
        [
          ['hideReadReceipts', 'Hide read receipts'],
          ['notifyNewStatus', 'New status notifications'],
          ['notifyMentions', 'Mention notifications'],
          ['notifyReactions', 'Reaction notifications'],
          ['notifyReplies', 'Reply notifications'],
        ] as const
      ).map(([key, label]) => (
        <label key={key} className="status-privacy-option">
          <input
            type="checkbox"
            checked={draft[key]}
            onChange={(e) => setDraft({ ...draft, [key]: e.target.checked })}
          />
          {label}
        </label>
      ))}
      <button
        type="button"
        className="btn btn-primary"
        onClick={() =>
          void statusApi.saveStatusPrivacy(draft).then(() => {
            onSaved();
            onClose();
          })
        }
      >
        Save
      </button>
    </AppDialog>
  );
}

function StatusViewer({
  bundles,
  startUserId,
  onClose,
  onReply,
}: {
  bundles: StatusBundle[];
  startUserId: string;
  onClose: () => void;
  onReply: (channelKey: string) => void;
}) {
  const start = Math.max(0, bundles.findIndex((b) => b.userId === startUserId));
  const [userIndex, setUserIndex] = useState(start);
  const bundle = bundles[userIndex];
  const unseen = bundle?.items.findIndex((item) => !item.viewed) ?? 0;
  const [itemIndex, setItemIndex] = useState(unseen >= 0 ? unseen : 0);
  const item: StatusItem | undefined = bundle?.items[itemIndex];
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [reply, setReply] = useState('');
  const [viewers, setViewers] = useState<string>('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const elapsed = useRef(0);
  const started = useRef(Date.now());
  const duration = useRef(IMAGE_MS);

  const next = useCallback(() => {
    if (!bundle) return onClose();
    if (itemIndex < bundle.items.length - 1) setItemIndex((n) => n + 1);
    else if (userIndex < bundles.length - 1) {
      setUserIndex((n) => n + 1);
      setItemIndex(0);
    } else onClose();
  }, [bundle, bundles.length, itemIndex, onClose, userIndex]);

  const prev = () => {
    if (itemIndex > 0) setItemIndex((n) => n - 1);
    else if (userIndex > 0) {
      const previous = bundles[userIndex - 1];
      setUserIndex((n) => n - 1);
      setItemIndex(Math.max(0, previous.items.length - 1));
    }
  };

  useEffect(() => {
    elapsed.current = 0;
    started.current = Date.now();
    duration.current = item?.kind === 'VIDEO' ? 15000 : IMAGE_MS;
    setProgress(0);
    if (item && !item.mine) void statusApi.markStatusViewed(item.id);
  }, [item?.id]);

  useEffect(() => {
    if (!item || paused) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      elapsed.current += now - started.current;
      started.current = now;
      const ratio = Math.min(1, elapsed.current / duration.current);
      setProgress(ratio);
      if (ratio >= 1) next();
    }, 50);
    return () => window.clearInterval(timer);
  }, [item, next, paused]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (paused) video.pause();
    else void video.play().catch(() => undefined);
  }, [paused]);

  if (!bundle || !item) return null;
  const media = item.kind === 'GIF' ? item.gifUrl : resolveMediaUrl(item.mediaUrl);

  return (
    <div
      className="status-viewer"
      role="dialog"
      aria-modal="true"
      aria-label="Status viewer"
      onPointerDown={() => setPaused(true)}
      onPointerUp={() => setPaused(false)}
      onPointerLeave={() => setPaused(false)}
    >
      <div className="status-progress">
        {bundle.items.map((entry, i) => (
          <span key={entry.id}>
            <i
              style={{
                width:
                  i < itemIndex ? '100%' : i === itemIndex ? `${progress * 100}%` : '0%',
              }}
            />
          </span>
        ))}
      </div>
      <header>
        <button type="button" onClick={onClose} aria-label="Back">
          ←
        </button>
        <strong>{bundle.mine ? 'You' : bundle.name}</strong>
        <small>{statusAge(item.createdAt)}</small>
        {item.kind === 'VIDEO' ? (
          <button type="button" onClick={() => setMuted((v) => !v)}>
            {muted ? 'Unmute' : 'Mute'}
          </button>
        ) : null}
      </header>
      <div className="status-stage">
        {item.kind === 'TEXT' ? (
          <p style={{ background: item.backgroundColor ?? '#1f2a44' }}>{item.text}</p>
        ) : item.kind === 'VIDEO' && media ? (
          <video
            ref={videoRef}
            src={media}
            muted={muted}
            playsInline
            autoPlay
            preload="metadata"
            onLoadedMetadata={(e) => {
              const ms = e.currentTarget.duration * 1000;
              if (Number.isFinite(ms)) duration.current = Math.min(ms, 30000);
            }}
          />
        ) : media ? (
          <img src={media} alt="" />
        ) : (
          <p>Status unavailable</p>
        )}
        {item.caption ? <p className="status-caption">{item.caption}</p> : null}
        <button type="button" className="status-hit left" onClick={prev} aria-label="Previous status" />
        <button type="button" className="status-hit right" onClick={next} aria-label="Next status" />
      </div>
      {item.mine ? (
        <footer>
          <button
            type="button"
            onClick={() =>
              void statusApi.listStatusViewers(item.id).then((data) =>
                setViewers(
                  data.hidden
                    ? 'Read receipts are hidden'
                    : `${data.viewCount} views`,
                ),
              )
            }
          >
            {item.viewCount ?? 0} views
          </button>
          <span>{viewers}</span>
          <button
            type="button"
            onClick={() =>
              void statusApi.deleteStatusItem(item.id).then(onClose)
            }
          >
            Delete
          </button>
        </footer>
      ) : (
        <footer className="status-reply-bar">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!reply.trim()) return;
              void statusApi.replyToStatus(item.id, reply.trim()).then((res) => {
                setReply('');
                onReply(res.channelKey);
              });
            }}
          >
            <input
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              placeholder="Reply"
              aria-label="Reply to status"
            />
            <button
              type="button"
              aria-label="React with laugh"
              onClick={() => void statusApi.reactToStatus(item.id, '😂')}
            >
              😂
            </button>
            <button
              type="button"
              aria-label="React with heart"
              onClick={() => void statusApi.reactToStatus(item.id, '❤️')}
            >
              ❤️
            </button>
            {reply.trim() ? <button type="submit">Send</button> : null}
          </form>
          <button
            type="button"
            onClick={() =>
              void (bundle.muted
                ? statusApi.unmuteStatusUser(bundle.userId)
                : statusApi.muteStatusUser(bundle.userId))
            }
          >
            {bundle.muted ? 'Unmute' : 'Mute'}
          </button>
          <button
            type="button"
            onClick={() =>
              void statusApi.reportStatus(item.id, 'Inappropriate status')
            }
          >
            Report
          </button>
        </footer>
      )}
    </div>
  );
}
