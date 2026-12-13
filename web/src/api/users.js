import { apiClient } from './client';
export function getMyProfile() {
    return apiClient.get('/users/me').then((res) => res.data);
}
export function updateMyProfile(input) {
    return apiClient.patch('/users/me', input).then((res) => res.data);
}
export function upsertGameProfile(input) {
    return apiClient
        .put('/users/me/game-profiles', input)
        .then((res) => res.data);
}
export function setGameProfileVisibility(input) {
    return apiClient
        .patch('/users/me/game-profiles/visibility', input)
        .then((res) => res.data);
}
export function addDevice(name, model) {
    return apiClient
        .post('/users/me/devices', { name, model })
        .then((res) => res.data);
}
export function removeDevice(deviceId) {
    return apiClient.delete(`/users/me/devices/${deviceId}`);
}
export function deactivateMyAccount(input) {
    return apiClient
        .post('/users/me/deactivate', input)
        .then((res) => res.data);
}
export function deleteMyAccount(input) {
    return apiClient
        .post('/users/me/delete', input)
        .then((res) => res.data);
}
export function getMemberProfile(userId) {
    return apiClient
        .get(`/users/${userId}/profile`)
        .then((res) => res.data);
}
