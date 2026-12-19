import { apiClient } from './client';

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

export function listOrgStatuses() {
  return apiClient.get<StatusFeed>('/status').then((res) => res.data);
}

export function listStatusContacts() {
  return apiClient
    .get<StatusContact[]>('/status/contacts')
    .then((res) => (Array.isArray(res.data) ? res.data : []));
}

export function saveStatusPrivacy(input: Partial<StatusPrivacy>) {
  return apiClient
    .put<StatusPrivacy>('/status/privacy', input)
    .then((res) => res.data);
}

export async function createStatus(
  input: {
    text?: string;
    caption?: string;
    kind?: StatusKind;
    backgroundColor?: string;
    fontStyle?: string;
    textAlign?: string;
    gifUrl?: string;
    audienceMode?: StatusAudienceMode;
    audienceUserIds?: string[];
    mentionUserIds?: string[];
    clientId?: string;
    file?: File | null;
  },
  opts?: { onProgress?: (ratio: number) => void; signal?: AbortSignal },
) {
  const form = new FormData();
  if (input.text) form.append('text', input.text);
  if (input.caption) form.append('caption', input.caption);
  if (input.kind) form.append('kind', input.kind);
  if (input.backgroundColor) form.append('backgroundColor', input.backgroundColor);
  if (input.fontStyle) form.append('fontStyle', input.fontStyle);
  if (input.textAlign) form.append('textAlign', input.textAlign);
  if (input.gifUrl) form.append('gifUrl', input.gifUrl);
  if (input.audienceMode) form.append('audienceMode', input.audienceMode);
  if (input.audienceUserIds) {
    form.append('audienceUserIds', JSON.stringify(input.audienceUserIds));
  }
  if (input.mentionUserIds) {
    form.append('mentionUserIds', JSON.stringify(input.mentionUserIds));
  }
  if (input.clientId) form.append('clientId', input.clientId);
  if (input.file) form.append('file', input.file);
  return apiClient
    .post<StatusItem>('/status', form, {
      timeout: 120_000,
      signal: opts?.signal,
      onUploadProgress: (evt) => {
        if (!opts?.onProgress || !evt.total) return;
        opts.onProgress(Math.min(1, evt.loaded / evt.total));
      },
    })
    .then((res) => res.data);
}

export function deleteStatusItem(id: string) {
  return apiClient
    .delete<{ ok: true }>(`/status/item/${encodeURIComponent(id)}`)
    .then((res) => res.data);
}

export function markStatusViewed(id: string) {
  return apiClient
    .post(`/status/item/${encodeURIComponent(id)}/view`)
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
    .put(`/status/item/${encodeURIComponent(id)}/reaction`, { emoji })
    .then((res) => res.data);
}

export function replyToStatus(id: string, text: string) {
  return apiClient
    .post<{ ok: true; channelKey: string }>(
      `/status/item/${encodeURIComponent(id)}/reply`,
      { text },
    )
    .then((res) => res.data);
}

export function muteStatusUser(userId: string) {
  return apiClient.post(`/status/mute/${encodeURIComponent(userId)}`);
}

export function unmuteStatusUser(userId: string) {
  return apiClient.delete(`/status/mute/${encodeURIComponent(userId)}`);
}

export function reportStatus(id: string, reason: string) {
  return apiClient.post(`/status/item/${encodeURIComponent(id)}/report`, {
    reason,
  });
}

export function listTrendingGifs() {
  return apiClient
    .get<Array<{ id: string; url: string; previewUrl: string }>>(
      '/chat/gifs/trending',
    )
    .then((res) => res.data);
}
