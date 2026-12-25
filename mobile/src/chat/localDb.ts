/**
 * Durable on-device message store (SQLite). Complements the JSON queryCache:
 * Postgres remains the server source of truth; this is the phone-side copy
 * for offline paint, global search, outbox, and backup.
 *
 * Web: no-op stubs (browser keeps using localStorage queryCache).
 */
import { Platform } from 'react-native';

export type LocalChatMessage = {
  id: string;
  orgId: string;
  channelKey: string;
  senderId: string;
  senderName: string;
  text: string | null;
  mediaUrl: string | null;
  mediaType: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE' | null;
  createdAt: string;
  clientId?: string | null;
  deletedAt?: string | null;
  payloadJson: string;
};

export type OutboxRow = {
  id: string;
  channelKey: string;
  clientId: string;
  text: string | null;
  mediaUri: string | null;
  mediaType: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE' | null;
  mediaFileName: string | null;
  replyToId: string | null;
  viewOnce?: boolean;
  createdAt: string;
  attempts: number;
  lastError: string | null;
};

type SqlDatabase = {
  execAsync: (sql: string) => Promise<void>;
  runAsync: (
    sql: string,
    ...params: (string | number | null)[]
  ) => Promise<unknown>;
  getAllAsync: <T>(
    sql: string,
    ...params: (string | number | null)[]
  ) => Promise<T[]>;
  getFirstAsync: <T>(
    sql: string,
    ...params: (string | number | null)[]
  ) => Promise<T | null>;
};

let dbPromise: Promise<SqlDatabase | null> | null = null;

async function openDb(): Promise<SqlDatabase | null> {
  if (Platform.OS === 'web') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const SQLite = require('expo-sqlite') as typeof import('expo-sqlite');
    const db = (await SQLite.openDatabaseAsync(
      'team-coach.chat.db',
    )) as SqlDatabase;
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY NOT NULL,
        org_id TEXT NOT NULL,
        channel_key TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        sender_name TEXT NOT NULL,
        text TEXT,
        media_url TEXT,
        media_type TEXT,
        created_at TEXT NOT NULL,
        client_id TEXT,
        deleted_at TEXT,
        payload_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_messages_channel_created
        ON messages(channel_key, created_at);
      CREATE INDEX IF NOT EXISTS idx_messages_text
        ON messages(text);
      CREATE TABLE IF NOT EXISTS outbox (
        id TEXT PRIMARY KEY NOT NULL,
        channel_key TEXT NOT NULL,
        client_id TEXT NOT NULL UNIQUE,
        text TEXT,
        media_uri TEXT,
        media_type TEXT,
        media_file_name TEXT,
        reply_to_id TEXT,
        created_at TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT
      );
    `);
    try {
      await db.execAsync(
        'ALTER TABLE outbox ADD COLUMN view_once INTEGER NOT NULL DEFAULT 0',
      );
    } catch {
      // Column already exists on upgraded installs.
    }
    return db;
  } catch (err) {
    console.warn('[localDb] open failed', err);
    return null;
  }
}

function getDb() {
  if (!dbPromise) dbPromise = openDb();
  return dbPromise;
}

export async function upsertLocalMessages(
  orgId: string,
  channelKey: string,
  messages: Array<Record<string, unknown>>,
): Promise<void> {
  const db = await getDb();
  if (!db || !messages.length) return;
  for (const m of messages) {
    const id = String(m.id ?? '');
    if (!id) continue;
    const createdAt = String(m.createdAt ?? new Date().toISOString());
    await db.runAsync(
      `INSERT OR REPLACE INTO messages (
        id, org_id, channel_key, sender_id, sender_name, text, media_url,
        media_type, created_at, client_id, deleted_at, payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      orgId,
      channelKey,
      String(m.senderId ?? ''),
      String(m.senderName ?? ''),
      m.encrypted ||
      (typeof m.text === 'string' && m.text.startsWith('e2e.v1.'))
        ? null
        : ((m.text as string | null) ?? null),
      (m.mediaUrl as string | null) ?? null,
      (m.mediaType as string | null) ?? null,
      createdAt,
      (m.clientId as string | null) ?? null,
      (m.deletedAt as string | null) ?? null,
      JSON.stringify(m),
    );
  }
}

export async function loadLocalChannelMessages(
  channelKey: string,
  limit = 200,
): Promise<Record<string, unknown>[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.getAllAsync<{ payload_json: string }>(
    `SELECT payload_json FROM messages
     WHERE channel_key = ?
     ORDER BY created_at DESC
     LIMIT ?`,
    channelKey,
    limit,
  );
  return rows
    .map((r) => {
      try {
        return JSON.parse(r.payload_json) as Record<string, unknown>;
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .reverse() as Record<string, unknown>[];
}

export async function searchLocalMessages(
  query: string,
  limit = 50,
): Promise<
  Array<{
    id: string;
    channelKey: string;
    senderName: string;
    text: string | null;
    createdAt: string;
    mediaType: string | null;
  }>
> {
  const db = await getDb();
  const q = query.trim();
  if (!db || q.length < 2) return [];
  const like = `%${q.replace(/%/g, '')}%`;
  return db.getAllAsync(
    `SELECT id, channel_key as channelKey, sender_name as senderName,
            text, created_at as createdAt, media_type as mediaType
     FROM messages
     WHERE deleted_at IS NULL
       AND text IS NOT NULL
       AND text NOT LIKE 'e2e.v1.%'
       AND text LIKE ?
     ORDER BY created_at DESC
     LIMIT ?`,
    like,
    limit,
  );
}

export async function enqueueOutbox(
  row: Omit<OutboxRow, 'attempts' | 'lastError'> & {
    attempts?: number;
    lastError?: string | null;
  },
): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.runAsync(
    `INSERT OR REPLACE INTO outbox (
      id, channel_key, client_id, text, media_uri, media_type, media_file_name,
      reply_to_id, created_at, attempts, last_error, view_once
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    row.id,
    row.channelKey,
    row.clientId,
    row.text,
    row.mediaUri,
    row.mediaType,
    row.mediaFileName,
    row.replyToId,
    row.createdAt,
    row.attempts ?? 0,
    row.lastError ?? null,
    row.viewOnce ? 1 : 0,
  );
}

export async function listOutbox(): Promise<OutboxRow[]> {
  const db = await getDb();
  if (!db) return [];
  return db.getAllAsync<OutboxRow>(
    `SELECT id, channel_key as channelKey, client_id as clientId, text,
            media_uri as mediaUri, media_type as mediaType,
            media_file_name as mediaFileName, reply_to_id as replyToId,
            view_once as viewOnce,
            created_at as createdAt, attempts, last_error as lastError
     FROM outbox
     ORDER BY created_at ASC`,
  );
}

export async function listOutboxForChannel(
  channelKey: string,
): Promise<OutboxRow[]> {
  const rows = await listOutbox();
  return rows.filter((row) => row.channelKey === channelKey);
}

export async function removeOutbox(clientId: string): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.runAsync(`DELETE FROM outbox WHERE client_id = ?`, clientId);
}

export async function bumpOutboxAttempt(
  clientId: string,
  error: string,
): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.runAsync(
    `UPDATE outbox SET attempts = attempts + 1, last_error = ? WHERE client_id = ?`,
    error.slice(0, 400),
    clientId,
  );
}

export async function exportLocalBackup(): Promise<{
  exportedAt: string;
  messages: LocalChatMessage[];
  outbox: OutboxRow[];
} | null> {
  const db = await getDb();
  if (!db) return null;
  const messages = await db.getAllAsync<LocalChatMessage>(
    `SELECT id, org_id as orgId, channel_key as channelKey, sender_id as senderId,
            sender_name as senderName, text, media_url as mediaUrl,
            media_type as mediaType, created_at as createdAt, client_id as clientId,
            deleted_at as deletedAt, payload_json as payloadJson
     FROM messages
     ORDER BY created_at ASC`,
  );
  const outbox = await listOutbox();
  return {
    exportedAt: new Date().toISOString(),
    messages,
    outbox,
  };
}

export async function clearLocalChatDb(): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.execAsync(`DELETE FROM messages; DELETE FROM outbox;`);
}

export async function importLocalBackup(payload: {
  messages?: LocalChatMessage[];
  outbox?: OutboxRow[];
}): Promise<{ imported: number }> {
  const db = await getDb();
  if (!db) return { imported: 0 };
  const messages = payload.messages ?? [];
  let imported = 0;
  for (const m of messages) {
    if (!m?.id) continue;
    await db.runAsync(
      `INSERT OR REPLACE INTO messages (
        id, org_id, channel_key, sender_id, sender_name, text, media_url,
        media_type, created_at, client_id, deleted_at, payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      m.id,
      m.orgId,
      m.channelKey,
      m.senderId,
      m.senderName,
      m.text,
      m.mediaUrl,
      m.mediaType,
      m.createdAt,
      m.clientId ?? null,
      m.deletedAt ?? null,
      m.payloadJson || JSON.stringify(m),
    );
    imported += 1;
  }
  for (const row of payload.outbox ?? []) {
    if (!row?.clientId) continue;
    await enqueueOutbox(row);
  }
  return { imported };
}

/** Logout / account switch — drop the previous user's rows. */
export async function resetLocalDbConnection(): Promise<void> {
  await clearLocalChatDb();
  dbPromise = null;
}
