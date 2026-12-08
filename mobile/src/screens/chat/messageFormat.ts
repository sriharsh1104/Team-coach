import { ChatMessage } from '../../api/types';
import { ORGANIZATION_CHANNEL } from '../../api/channelKeys';
import { formatRoleBadge } from '../shared';

/** "4:49 pm" — local time the message was sent/received, same on every platform. */
export function formatMessageTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const h = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${h % 12 || 12}:${minutes} ${h >= 12 ? 'pm' : 'am'}`;
}

/** Compact game letter for Organization Chat — Free Fire → F, BGMI → B. */
export function gameTagLetter(game: string | null | undefined): string | null {
  if (!game) return null;
  if (game === 'FREE_FIRE') return 'F';
  if (game === 'BGMI') return 'B';
  return game.charAt(0).toUpperCase() || null;
}

/** Background colour for the little game-tag badge, by letter. */
export function gameTagColor(letter: string | null): string {
  if (letter === 'F') return '#f97316'; // Free Fire — flame orange
  if (letter === 'B') return '#eab308'; // BGMI — gold
  return '#64748b';
}

/**
 * "Teammate · Coach" / "Owner Coach · Coach (Owner)".
 *
 * Your own messages keep the name — a sent bubble has no coloured plate, so
 * without it a right-aligned line barely reads as a message — but drop the
 * role badge: you already know what you are, and repeating it on every line
 * you send is pure noise.
 */
export function formatSenderLabel(message: ChatMessage, isMine = false): string {
  const badge = isMine
    ? null
    : formatRoleBadge(message.senderRole, message.senderIsOwner);
  const parts = [message.senderName];
  if (badge) parts.push(badge);
  return parts.join(' · ');
}

/**
 * Organization Chat only — a small badge letter next to the name so a mixed
 * Free Fire / BGMI roster can tell the seats apart at a glance. Null
 * everywhere else, including your own bubbles.
 */
export function senderGameTag(message: ChatMessage, isMine = false): string | null {
  if (isMine || message.channelKey !== ORGANIZATION_CHANNEL) return null;
  return gameTagLetter(message.senderGame);
}
