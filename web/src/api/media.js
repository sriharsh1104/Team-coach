import { apiClient } from './client';
export function listMedia(uploaderId) {
    return apiClient
        .get('/media', { params: uploaderId ? { uploaderId } : {} })
        .then((res) => res.data);
}
export async function uploadMediaFile(file, caption) {
    const form = new FormData();
    form.append('type', file.type.startsWith('video/') ? 'VIDEO' : 'IMAGE');
    if (caption)
        form.append('caption', caption);
    form.append('file', file, file.name || `upload-${Date.now()}.jpg`);
    const res = await apiClient.post('/media', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data;
}
