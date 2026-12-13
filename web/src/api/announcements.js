import { apiClient } from './client';
export function listAnnouncements(params = {}) {
    return apiClient
        .get('/announcements', { params })
        .then((r) => r.data);
}
export function getUnreadCount() {
    return apiClient
        .get('/announcements/unread')
        .then((r) => r.data.unread);
}
export function createAnnouncement(payload) {
    return apiClient
        .post('/announcements', payload)
        .then((r) => r.data);
}
export function markAllRead() {
    return apiClient
        .post('/announcements/read')
        .then((r) => r.data);
}
export function deleteAnnouncement(id) {
    return apiClient.delete(`/announcements/${id}`).then((r) => r.data);
}
