import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useState } from 'react';
import * as api from '../api/announcements';
import { loadSavedAnnouncementTemplates, removeSavedAnnouncementTemplate, saveAnnouncementTemplate, } from './savedAnnouncementTemplates';
import { ANNOUNCEMENTS_READ_EVENT } from '../lib/announcementEvents';
import { ListSkeleton } from '../ui/ListSkeleton';
export { ANNOUNCEMENTS_READ_EVENT };
const PAGE_SIZE = 20;
const TITLE_MAX = 120;
const BODY_MAX = 4000;
/**
 * Guild announcements. Everyone in the org reads; only the owner sees the
 * composer — and the server enforces that independently, so hiding the form
 * is presentation, not security.
 */
export function AnnouncementsPage() {
    const [list, setList] = useState(null);
    const [skip, setSkip] = useState(0);
    const [error, setError] = useState(null);
    const [notice, setNotice] = useState(null);
    /**
     * Which posts were unread when this visit started.
     *
     * Opening the page marks everything read a moment later, so reading "new"
     * off the server would make the markers vanish while the person is still
     * looking at them. Held for the visit instead, and only ever added to, so
     * a post that arrives mid-visit is marked too.
     */
    const [newIds, setNewIds] = useState(() => new Set());
    const load = useCallback(async (nextSkip = skip) => {
        try {
            const data = await api.listAnnouncements({
                skip: nextSkip,
                take: PAGE_SIZE,
            });
            setList(data);
            setError(null);
            setNewIds((prev) => {
                const next = new Set(prev);
                for (const a of data.announcements)
                    if (!a.read)
                        next.add(a.id);
                return next;
            });
            return data;
        }
        catch (err) {
            setList(null);
            setError(err?.response?.status === 404
                ? 'Join a guild to see its announcements.'
                : 'Could not load announcements.');
            return null;
        }
    }, [skip]);
    // Opening the section is what marks everything read — so the list is
    // fetched FIRST (to render the unread styling the person came to see),
    // then cleared in the background for next time.
    useEffect(() => {
        let cancelled = false;
        void (async () => {
            const data = await load(skip);
            if (cancelled || !data || data.unread === 0)
                return;
            await api.markAllRead().catch(() => undefined);
            if (cancelled)
                return;
            // Tell the sidebar its badge is stale. Without this the count sits
            // there until the next navigation, which looks like the page did not
            // work.
            window.dispatchEvent(new Event(ANNOUNCEMENTS_READ_EVENT));
        })();
        return () => {
            cancelled = true;
        };
    }, [load, skip]);
    const refresh = () => void load(skip);
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: "Announcements" }), _jsx("p", { children: "Posts from your guild owner. Everyone in the guild gets a notification." })] }) }), _jsxs("div", { className: "content", children: [error ? _jsx("p", { className: "error", children: error }) : null, notice ? _jsx("p", { className: "admin-notice", children: notice }) : null, list?.canPost ? (_jsx(Composer, { onPosted: (created) => {
                            setNotice(`Sent “${created.title}” to everyone in your guild.`);
                            setSkip(0);
                            void load(0);
                        }, onError: setError })) : null, !list && !error ? _jsx(ListSkeleton, { rows: 6, variant: "feed" }) : null, !list && error ? (_jsx("button", { type: "button", onClick: () => void load(skip), children: "Try again" })) : null, list && list.announcements.length === 0 ? (_jsx("p", { className: "muted", children: list.canPost
                            ? 'Nothing posted yet. Your first announcement will reach every member.'
                            : 'Your guild owner has not posted anything yet.' })) : null, _jsx("div", { className: "announce-list", children: list?.announcements.map((a) => (_jsx(AnnouncementCard, { announcement: a, isNew: newIds.has(a.id), canDelete: !!list.canPost, onDeleted: refresh, onError: setError }, a.id))) }), list && list.total > PAGE_SIZE ? (_jsxs("div", { className: "admin-pager", children: [_jsx("button", { type: "button", disabled: skip === 0, onClick: () => setSkip(Math.max(0, skip - PAGE_SIZE)), children: "Newer" }), _jsxs("span", { className: "muted", children: [skip + 1, "\u2013", Math.min(skip + PAGE_SIZE, list.total), " of ", list.total] }), _jsx("button", { type: "button", disabled: skip + PAGE_SIZE >= list.total, onClick: () => setSkip(skip + PAGE_SIZE), children: "Older" })] })) : null] })] }));
}
function Composer({ onPosted, onError, }) {
    const [title, setTitle] = useState('');
    const [body, setBody] = useState('');
    const [sending, setSending] = useState(false);
    const [saved, setSaved] = useState(() => loadSavedAnnouncementTemplates());
    const canSend = title.trim().length > 0 && body.trim().length > 0 && !sending;
    const canSave = title.trim().length > 0 && body.trim().length > 0 && !sending;
    return (_jsxs("form", { className: "announce-composer", onSubmit: async (e) => {
            e.preventDefault();
            if (!canSend)
                return;
            onError(null);
            setSending(true);
            try {
                const created = await api.createAnnouncement({
                    title: title.trim(),
                    body: body.trim(),
                });
                setTitle('');
                setBody('');
                onPosted(created);
            }
            catch (err) {
                onError(err?.response?.data?.message ?? 'Could not send that announcement.');
            }
            finally {
                setSending(false);
            }
        }, children: [_jsx("input", { placeholder: "Title \u2014 e.g. Scrim tonight at 9", value: title, maxLength: TITLE_MAX, onChange: (e) => setTitle(e.target.value), "aria-label": "Announcement title" }), _jsx("textarea", { placeholder: "What do you want everyone to know?", value: body, rows: 4, maxLength: BODY_MAX, onChange: (e) => setBody(e.target.value), "aria-label": "Announcement message" }), _jsxs("div", { className: "announce-composer-foot", children: [_jsx("span", { className: "muted", children: "Sends a notification to every member. Save only what you reuse \u2014 tap a saved title below to fill the fields." }), _jsxs("div", { className: "announce-composer-actions", children: [_jsx("button", { type: "button", className: "announce-save", disabled: !canSave, "aria-label": "Save announcement for reuse", onClick: () => {
                                    const next = saveAnnouncementTemplate({ title, body });
                                    setSaved(next);
                                }, children: "Save" }), _jsx("button", { type: "submit", disabled: !canSend, children: sending ? 'Sending…' : 'Send to everyone' })] })] }), saved.length > 0 ? (_jsxs("div", { className: "announce-saved", children: [_jsx("div", { className: "announce-saved-heading", children: "Saved" }), _jsx("ul", { className: "announce-saved-list", children: saved.map((item) => (_jsxs("li", { className: "announce-saved-row", children: [_jsx("button", { type: "button", className: "announce-saved-title", onClick: () => {
                                        setTitle(item.title);
                                        setBody(item.body);
                                    }, children: item.title }), _jsx("button", { type: "button", className: "announce-saved-remove", "aria-label": `Remove saved ${item.title}`, onClick: () => setSaved(removeSavedAnnouncementTemplate(item.id)), children: "Remove" })] }, item.id))) })] })) : null] }));
}
function AnnouncementCard({ announcement, isNew, canDelete, onDeleted, onError, }) {
    const [busy, setBusy] = useState(false);
    return (_jsxs("article", { className: `announce-card${isNew ? ' unread' : ''}`, children: [_jsxs("header", { className: "announce-card-head", children: [_jsxs("div", { className: "admin-cell", children: [_jsx("strong", { children: announcement.title }), _jsxs("span", { className: "muted", children: [announcement.author?.name ?? 'Former owner', " \u00B7", ' ', formatWhen(announcement.createdAt)] })] }), isNew ? _jsx("span", { className: "announce-new", children: "New" }) : null, canDelete ? (_jsx("button", { type: "button", className: "announce-delete", disabled: busy, onClick: async () => {
                            // Already delivered to every phone — deleting only clears the
                            // in-app record, so say that rather than implying a recall.
                            if (!window.confirm('Remove this announcement? Notifications already sent cannot be taken back.')) {
                                return;
                            }
                            setBusy(true);
                            try {
                                await api.deleteAnnouncement(announcement.id);
                                onDeleted();
                            }
                            catch {
                                onError('Could not remove that announcement.');
                            }
                            finally {
                                setBusy(false);
                            }
                        }, children: busy ? '…' : 'Remove' })) : null] }), _jsx("p", { className: "announce-body", children: announcement.body })] }));
}
function formatWhen(iso) {
    const date = new Date(iso);
    const diffMinutes = Math.round((Date.now() - date.getTime()) / 60_000);
    if (diffMinutes < 1)
        return 'just now';
    if (diffMinutes < 60)
        return `${diffMinutes}m ago`;
    const hours = Math.round(diffMinutes / 60);
    if (hours < 24)
        return `${hours}h ago`;
    return date.toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
    });
}
