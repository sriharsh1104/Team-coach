import { apiClient } from './client';
export function listDirectVoiceUsers() {
    return apiClient
        .get('/admin/direct-voice')
        .then((r) => r.data);
}
/**
 * Grant or revoke 1-on-1 voice for one person. Address them by email (what an
 * admin usually has) or by user id. A grant to one side alone opens nothing —
 * the server checks the permission on both people when the call token is minted.
 */
export function setDirectVoice(payload) {
    return apiClient
        .post('/admin/direct-voice', payload)
        .then((r) => r.data);
}
export function getOverview() {
    return apiClient.get('/admin/overview').then((r) => r.data);
}
export function getHealth() {
    return apiClient.get('/admin/health').then((r) => r.data);
}
export function listOrgs(params = {}) {
    return apiClient.get('/admin/orgs', { params }).then((r) => r.data);
}
/**
 * Delete a guild and everything in it. `confirmName` must match the guild's
 * name exactly — the server rejects anything else, so this cannot happen by
 * clicking the wrong row.
 */
export function deleteOrg(id, confirmName) {
    return apiClient
        .delete(`/admin/orgs/${id}`, { data: { confirmName } })
        .then((r) => r.data);
}
/** Lock an account out. Takes effect on their next request. */
export function blockUser(id, reason) {
    return apiClient
        .post(`/admin/users/${id}/block`, { reason })
        .then((r) => r.data);
}
export function unblockUser(id) {
    return apiClient
        .post(`/admin/users/${id}/unblock`)
        .then((r) => r.data);
}
/**
 * Delete an account permanently. `confirmEmail` must match — the server
 * rejects anything else, so a mis-tap on a member row cannot do this.
 */
export function deleteUser(id, confirmEmail) {
    return apiClient
        .delete(`/admin/users/${id}`, {
        data: { confirmEmail },
    })
        .then((r) => r.data);
}
export function getOrg(id) {
    return apiClient.get(`/admin/orgs/${id}`).then((r) => r.data);
}
export function listOrgCreationRequests(params = {}) {
    return apiClient
        .get('/admin/org-creation-requests', { params })
        .then((r) => r.data);
}
export function approveOrgCreation(id) {
    return apiClient
        .post(`/admin/org-creation-requests/${id}/approve`)
        .then((r) => r.data);
}
export function rejectOrgCreation(id, opts) {
    return apiClient
        .post(`/admin/org-creation-requests/${id}/reject`, {
        reason: opts?.reason,
        ban: opts?.ban === true,
    })
        .then((r) => r.data);
}
