import { apiClient } from './client';
import { appendFileToFormData } from './uploadFile';
import { compressForUpload } from '../media/compressForUpload';

export type StatusKind = 'TEXT' | 'IMAGE' | 'VIDEO' | 'GIF';
export type StatusAudienceMode =
  | 'CONTACTS'
  | 'CONTACTS_EXCEPT'
  | 'ONLY_SHARE_WITH';

export type StatusItem = {
  id: string;
  userId: string;
  kind: StatusKind;
  text: string;
  caption: string;
  mediaUrl: string | null;
  gifUrl: string | null;
  backgroundColor: string | null;
  fontStyle: string | null;
  textAlign: string | null;
  overlaysJson: string | null;
  createdAt: string;
  expiresAt: string;
  viewed: boolean;
  viewCount: number | null;
  myReaction: string | null;
  reactions: Array<{ emoji: string; count: number }>;
  mentions: Array<{ userId: string; name: string }>;
  allowReshare: boolean;
  sourceStatusId: string | null;
  mine: boolean;
};

export type StatusBundle = {
  userId: string;
  name: string;
  avatarUrl: string | null;
  items: StatusItem[];
  latestAt: string;
  allViewed: boolean;
  muted: boolean;
  mine: boolean;
};

export type StatusPrivacy = {
  mode: StatusAudienceMode;
  audienceUserIds: string[];
  hideReadReceipts: boolean;
  notifyNewStatus: boolean;
  notifyMentions: boolean;
  notifyReactions: boolean;
  notifyReplies: boolean;
};

export type StatusFeed = {
  mine: StatusBundle | null;
  recent: StatusBundle[];
  viewed: StatusBundle[];
  muted: StatusBundle[];
  privacy: StatusPrivacy;
};

export type StatusContact = {
  userId: string;
  name: string;
  inGameName: string | null;
  avatarUrl: string | null;
};

/** @deprecated Use StatusBundle — kept so older imports still type-check. */
export type OrgStatus = StatusBundle;

function stripMultipartContentType(data: unknown, headers?: unknown) {
  if (headers && typeof headers === 'object') {
    delete (headers as Record<string, unknown>)['Content-Type'];
    delete (headers as Record<string, unknown>)['content-type'];
  }
  return data;
}

function emptyFeed(): StatusFeed {
  return {
    mine: null,
    recent: [],
    viewed: [],
    muted: [],
    privacy: {
      mode: 'CONTACTS',
      audienceUserIds: [],
      hideReadReceipts: false,
      notifyNewStatus: true,
      notifyMentions: true,
      notifyReactions: true,
      notifyReplies: true,
    },
  };
}

export function listOrgStatuses() {
  return apiClient.get<StatusFeed>('/status').then((res) => {
    const data = res.data ?? emptyFeed();
    return {
      mine: data.mine ?? null,
      recent: Array.isArray(data.recent) ? data.recent : [],
      viewed: Array.isArray(data.viewed) ? data.viewed : [],
      muted: Array.isArray(data.muted) ? data.muted : [],
      privacy: data.privacy ?? emptyFeed().privacy,
      // Legacy shape used by the previous hub.
      others: [
        ...(Array.isArray(data.recent) ? data.recent : []),
        ...(Array.isArray(data.viewed) ? data.viewed : []),
      ],
    };
  });
}

export function listStatusContacts() {
  return apiClient
    .get<StatusContact[]>('/status/contacts')
    .then((res) => (Array.isArray(res.data) ? res.data : []));
}

export function getStatusPrivacy() {
  return apiClient.get<StatusPrivacy>('/status/privacy').then((res) => res.data);
}

export function saveStatusPrivacy(input: Partial<StatusPrivacy>) {
  return apiClient
    .put<StatusPrivacy>('/status/privacy', input)
    .then((res) => res.data);
}

export type CreateStatusInput = {
  text?: string;
  caption?: string;
  kind?: StatusKind;
  backgroundColor?: string;
  fontStyle?: string;
  textAlign?: 'left' | 'center' | 'right';
  overlaysJson?: string;
  gifUrl?: string;
  audienceMode?: StatusAudienceMode;
  audienceUserIds?: string[];
  mentionUserIds?: string[];
  allowReshare?: boolean;
  sourceStatusId?: string;
  clientId?: string;
  file?: { uri: string; fileName: string; mimeType: string } | null;
};

export async function createStatus(
  input: CreateStatusInput,
  opts?: {
    onProgress?: (ratio: number) => void;
    signal?: AbortSignal;
  },
) {
  const form = new FormData();
  if (input.text) form.append('text', input.text);
  if (input.caption) form.append('caption', input.caption);
  if (input.kind) form.append('kind', input.kind);
  if (input.backgroundColor) form.append('backgroundColor', input.backgroundColor);
  if (input.fontStyle) form.append('fontStyle', input.fontStyle);
  if (input.textAlign) form.append('textAlign', input.textAlign);
  if (input.overlaysJson) form.append('overlaysJson', input.overlaysJson);
  if (input.gifUrl) form.append('gifUrl', input.gifUrl);
  if (input.audienceMode) form.append('audienceMode', input.audienceMode);
  if (input.audienceUserIds) {
    form.append('audienceUserIds', JSON.stringify(input.audienceUserIds));
  }
  if (input.mentionUserIds) {
    form.append('mentionUserIds', JSON.stringify(input.mentionUserIds));
  }
  if (input.allowReshare != null) {
    form.append('allowReshare', input.allowReshare ? '1' : '0');
  }
  if (input.sourceStatusId) form.append('sourceStatusId', input.sourceStatusId);
  if (input.clientId) form.append('clientId', input.clientId);
  if (input.file) {
    const prepared = await compressForUpload(input.file);
    await appendFileToFormData(form, {
      uri: prepared.uri,
      name: prepared.fileName,
      type: prepared.mimeType,
    });
  }
  return apiClient
    .post<StatusItem>('/status', form, {
      timeout: 120_000,
      transformRequest: stripMultipartContentType,
      signal: opts?.signal,
      onUploadProgress: (evt) => {
        if (!opts?.onProgress || !evt.total) return;
        opts.onProgress(Math.min(1, evt.loaded / evt.total));
      },
    })
    .then((res) => res.data);
}

/** Legacy helper — posts a new status item. */
export async function saveMyStatus(input: {
  text: string;
  image?: { uri: string; fileName: string; mimeType: string } | null;
  keepImage?: boolean;
}) {
  return createStatus({
    text: input.text,
    caption: input.text,
    file: input.image,
    kind: input.image ? 'IMAGE' : 'TEXT',
  });
}

export function clearMyStatusRemote() {
  return apiClient.delete<{ ok: true }>('/status').then((res) => res.data);
}

export function deleteStatusItem(id: string) {
  return apiClient
    .delete<{ ok: true }>(`/status/item/${encodeURIComponent(id)}`)
    .then((res) => res.data);
}

export function markStatusViewed(id: string) {
  return apiClient
    .post<{ ok: true; viewCount: number }>(
      `/status/item/${encodeURIComponent(id)}/view`,
    )
    .then((res) => res.data);
}

export function listStatusViewers(id: string) {
  return apiClient
    .get<{
      hidden: boolean;
      viewCount: number;
      viewers: Array<{
        userId: string;
        name: string;
        avatarUrl: string | null;
        viewedAt: string;
      }>;
    }>(`/status/item/${encodeURIComponent(id)}/viewers`)
    .then((res) => res.data);
}

export function reactToStatus(id: string, emoji: string) {
  return apiClient
    .put<StatusItem>(`/status/item/${encodeURIComponent(id)}/reaction`, {
      emoji,
    })
    .then((res) => res.data);
}

export function unreactStatus(id: string) {
  return apiClient
    .delete<StatusItem>(`/status/item/${encodeURIComponent(id)}/reaction`)
    .then((res) => res.data);
}

export function replyToStatus(id: string, text: string) {
  return apiClient
    .post<{ ok: true; channelKey: string; messageId: string }>(
      `/status/item/${encodeURIComponent(id)}/reply`,
      { text },
    )
    .then((res) => res.data);
}

export function muteStatusUser(userId: string) {
  return apiClient
    .post<{ ok: true }>(`/status/mute/${encodeURIComponent(userId)}`)
    .then((res) => res.data);
}

export function unmuteStatusUser(userId: string) {
  return apiClient
    .delete<{ ok: true }>(`/status/mute/${encodeURIComponent(userId)}`)
    .then((res) => res.data);
}

export function reportStatus(id: string, reason: string) {
  return apiClient
    .post<{ ok: true }>(`/status/item/${encodeURIComponent(id)}/report`, {
      reason,
    })
    .then((res) => res.data);
}

export function listStatusArchive() {
  return apiClient
    .get<StatusItem[]>('/status/archive')
    .then((res) => (Array.isArray(res.data) ? res.data : []));
}

export function listStatusReactions(id: string) {
  return apiClient
    .get<
      Array<{
        userId: string;
        name: string;
        emoji: string;
        avatarUrl: string | null;
        at: string;
      }>
    >(`/status/item/${encodeURIComponent(id)}/reactions`)
    .then((res) => (Array.isArray(res.data) ? res.data : []));
}
