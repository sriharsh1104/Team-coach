import { apiClient } from './client';
import { appendFileToFormData } from './uploadFile';
import { compressForUpload } from '../media/compressForUpload';

export type OrgStatus = {
  userId: string;
  name: string;
  avatarUrl: string | null;
  text: string;
  imageUrl: string | null;
  createdAt: string;
  expiresAt: string;
  mine: boolean;
};

export type StatusFeed = {
  mine: OrgStatus | null;
  others: OrgStatus[];
};

function stripMultipartContentType(data: unknown, headers?: unknown) {
  if (headers && typeof headers === 'object') {
    delete (headers as Record<string, unknown>)['Content-Type'];
    delete (headers as Record<string, unknown>)['content-type'];
  }
  return data;
}

export function listOrgStatuses() {
  return apiClient.get<StatusFeed>('/status').then((res) => {
    const data = res.data ?? ({} as StatusFeed);
    return {
      mine: data.mine ?? null,
      others: Array.isArray(data.others) ? data.others : [],
    };
  });
}

export async function saveMyStatus(input: {
  text: string;
  image?: { uri: string; fileName: string; mimeType: string } | null;
  keepImage?: boolean;
}) {
  const form = new FormData();
  form.append('text', input.text ?? '');
  form.append('keepImage', input.keepImage ? '1' : '0');
  if (input.image) {
    const prepared = await compressForUpload(input.image);
    await appendFileToFormData(form, {
      uri: prepared.uri,
      name: prepared.fileName,
      type: prepared.mimeType,
    });
  }
  return apiClient
    .put<OrgStatus>('/status', form, {
      timeout: 60_000,
      transformRequest: stripMultipartContentType,
    })
    .then((res) => res.data);
}

export function clearMyStatusRemote() {
  return apiClient.delete<{ ok: true }>('/status').then((res) => res.data);
}
