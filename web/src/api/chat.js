import axios from 'axios';
import { io } from 'socket.io-client';
import { apiBaseUrl, apiClient, resolveMediaUrl } from './client';
export const CHAT_HISTORY_PAGE_SIZE = 50;
/** Matches backend multer chat media cap. */
export const MAX_CHAT_MEDIA_BYTES = 50 * 1024 * 1024;
export function getChatChannels() {
    return apiClient
        .get('/chat/channels')
        .then((res) => res.data);
}
export function getChatHistory(channelKey = 'org', before) {
    return apiClient
        .get('/chat/messages', { params: { channelKey, before } })
        .then((res) => res.data);
}
export function searchChatMessages(channelKey = 'org', q, before) {
    return apiClient
        .get('/chat/search', { params: { channelKey, q, before } })
        .then((res) => res.data);
}
export function markChatRead(channelKey = 'org') {
    return apiClient
        .post('/chat/read', {
        channelKey,
    })
        .then((res) => res.data);
}
/**
 * Upload image/video/audio for chat. Prefers signed Cloudinary for
 * image/video; audio always goes through `POST /chat/media`.
 */
export async function uploadChatMedia(file, options) {
    if (file.size > MAX_CHAT_MEDIA_BYTES) {
        throw new Error('File is too large (max 50 MB)');
    }
    const report = (fraction) => options?.onProgress?.(Math.min(1, Math.max(0, fraction)));
    const isAudio = file.type.startsWith('audio/') ||
        /\.(m4a|aac|mp3|ogg|webm|wav)$/i.test(file.name);
    const resourceType = file.type.startsWith('video/')
        ? 'video'
        : 'image';
    report(0.02);
    if (!isAudio) {
        try {
            const sign = await apiClient
                .get('/chat/media/upload-sign', {
                params: { resourceType },
                signal: options?.signal,
            })
                .then((res) => res.data);
            if (sign.enabled) {
                const cloudForm = new FormData();
                cloudForm.append('file', file);
                cloudForm.append('api_key', sign.apiKey);
                cloudForm.append('timestamp', String(sign.timestamp));
                cloudForm.append('signature', sign.signature);
                cloudForm.append('folder', sign.folder);
                cloudForm.append('public_id', sign.publicId);
                cloudForm.append('type', sign.type);
                const cloudRes = await axios.post(sign.uploadUrl, cloudForm, {
                    timeout: 180_000,
                    signal: options?.signal,
                    onUploadProgress: (evt) => {
                        if (!evt.total)
                            return;
                        report(0.05 + 0.9 * (evt.loaded / evt.total));
                    },
                    validateStatus: () => true,
                });
                if (cloudRes.status < 200 || cloudRes.status >= 300) {
                    throw new Error(`Cloudinary upload failed (${cloudRes.status})`);
                }
                if (!cloudRes.data?.public_id) {
                    throw new Error('Cloudinary response missing public_id');
                }
                report(0.96);
                const registered = await apiClient
                    .post('/chat/media/register', {
                    publicId: cloudRes.data.public_id,
                    resourceType,
                }, { signal: options?.signal })
                    .then((res) => res.data);
                report(1);
                return registered;
            }
        }
        catch (err) {
            if (options?.signal?.aborted)
                throw err;
            // Fall through to backend multipart upload.
        }
    }
    report(0.05);
    const form = new FormData();
    form.append('file', file);
    const res = await apiClient.post('/chat/media', form, {
        timeout: 180_000,
        signal: options?.signal,
        onUploadProgress: (evt) => {
            if (!evt.total)
                return;
            report(0.05 + 0.9 * (evt.loaded / evt.total));
        },
    });
    report(1);
    return res.data;
}
export function createChatPoll(input) {
    return apiClient
        .post('/chat/polls', input)
        .then((res) => res.data);
}
export function voteChatPoll(optionId) {
    return apiClient
        .post('/chat/polls/vote', { optionId })
        .then((res) => res.data);
}
export function connectChatSocket(token) {
    return io(apiBaseUrl, {
        auth: { token },
        transports: ['websocket'],
    });
}
export { resolveMediaUrl };
