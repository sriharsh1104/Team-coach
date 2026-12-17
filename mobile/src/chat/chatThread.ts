import type { ChatMessage } from '../api/types';

export type ThreadRow =
  | { kind: 'msg'; id: string; message: ChatMessage }
  | { kind: 'date'; id: string; label: string }
  | { kind: 'unread'; id: string; count: number };

function startOfLocalDay(value: Date): number {
  return new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
}

/** WhatsApp-style day label using the device's local calendar day. */
export function chatDayLabel(
  value: Date | string | number,
  formatDate: (v: Date | string | number) => string,
  now = new Date(),
): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const day = startOfLocalDay(d);
  const today = startOfLocalDay(now);
  const diffDays = Math.round((today - day) / 86_400_000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays > 1 && diffDays < 7) {
    return d.toLocaleDateString(undefined, { weekday: 'long' });
  }
  return formatDate(d);
}

/**
 * Chronological thread rows, then reversed for the inverted mobile list.
 * Unread chip sits above the oldest unread message (newest `unreadCount` rows).
 */
export function buildThreadRows(
  messages: ChatMessage[],
  opts: {
    unreadCount?: number;
    formatDate: (v: Date | string | number) => string;
    now?: Date;
  },
): ThreadRow[] {
  const rows: ThreadRow[] = [];
  const unreadCount = Math.max(0, opts.unreadCount ?? 0);
  const firstUnreadId =
    unreadCount > 0 && messages.length > 0
      ? messages[Math.max(0, messages.length - unreadCount)]?.id
      : null;
  let lastDay = '';
  for (const message of messages) {
    const label = chatDayLabel(message.createdAt, opts.formatDate, opts.now);
    if (label && label !== lastDay) {
      rows.push({ kind: 'date', id: `date:${label}:${message.id}`, label });
      lastDay = label;
    }
    if (firstUnreadId && message.id === firstUnreadId) {
      rows.push({
        kind: 'unread',
        id: `unread:${firstUnreadId}`,
        count: unreadCount,
      });
    }
    rows.push({ kind: 'msg', id: message.id, message });
  }
  return rows;
}

export function invertedThreadRows(rows: ThreadRow[]): ThreadRow[] {
  return rows.slice().reverse();
}

export function threadIndexForMessage(
  rowsNewestFirst: ThreadRow[],
  messageId: string,
): number {
  return rowsNewestFirst.findIndex(
    (row) => row.kind === 'msg' && row.message.id === messageId,
  );
}
