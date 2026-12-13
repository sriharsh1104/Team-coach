import { apiClient } from './client';
export function isOrgCreationPending(result) {
    return 'pending' in result && result.pending === true;
}
export function createOrg(name, opts) {
    return apiClient
        .post('/orgs', {
        name,
        ...(opts?.freeFireGuildId ? { freeFireGuildId: opts.freeFireGuildId } : {}),
    })
        .then((res) => res.data);
}
export function setFreeFireGuildId(freeFireGuildId) {
    return apiClient
        .patch('/orgs/guild/freefire', {
        freeFireGuildId,
    })
        .then((res) => res.data);
}
/** Owner-only — pass ownership to another roster member. */
export function transferOwnership(targetUserId) {
    return apiClient
        .post('/orgs/transfer-ownership', { targetUserId })
        .then((res) => res.data);
}
/** Owner-only — whether new members see Team Chat before their join. */
export function updateOrgSettings(historyVisibleToNewMembers) {
    return apiClient
        .patch('/orgs/settings', {
        historyVisibleToNewMembers,
    })
        .then((res) => res.data);
}
export function setOwnRosterRole(role) {
    return apiClient
        .patch('/orgs/me/role', { role })
        .then((res) => res.data);
}
export function joinOrg(code) {
    return apiClient
        .post('/orgs/join', code)
        .then((res) => res.data);
}
export function getMyOrg() {
    return apiClient.get('/orgs/me').then((res) => res.data);
}
/** Pending create-org logo — applied to Team/Guild/Organization on approve. */
export function uploadPendingOrgLogo(file) {
    const form = new FormData();
    form.append('file', file);
    return apiClient
        .post('/orgs/creation-request/logo', form, { timeout: 60_000 })
        .then((res) => res.data);
}
/** Owner default logo on all three group chats. */
export function uploadOwnerDefaultLogo(file) {
    const form = new FormData();
    form.append('file', file);
    return apiClient
        .post('/orgs/me/default-logo', form, { timeout: 60_000 })
        .then((res) => res.data);
}
export function updateOrgSocialHandles(body) {
    return apiClient
        .patch('/orgs/social-handles', body)
        .then((res) => res.data);
}
export function joinGuild(code) {
    return apiClient
        .post('/orgs/guild/join', code)
        .then((res) => res.data);
}
export function getMyGuild() {
    return apiClient.get('/orgs/guild/me').then((res) => res.data);
}
export function addGuildMemberToRoster(targetUserId, role) {
    return apiClient
        .post('/orgs/guild/roster', { targetUserId, role })
        .then((res) => res.data);
}
export function removeFromRoster(targetUserId) {
    return apiClient
        .post('/orgs/guild/roster/remove', { targetUserId })
        .then((res) => res.data);
}
export function listAchievementCandidates() {
    return apiClient
        .get('/orgs/guild/achievements/candidates')
        .then((res) => res.data);
}
export function createGuildAchievement(input) {
    const form = new FormData();
    form.append('name', input.name);
    form.append('date', input.date);
    form.append('standing', input.standing);
    if (input.grandFinalLink)
        form.append('grandFinalLink', input.grandFinalLink);
    if (input.pointsTable)
        form.append('pointsTable', input.pointsTable);
    if (input.sourceScrimEventId) {
        form.append('sourceScrimEventId', input.sourceScrimEventId);
    }
    return apiClient
        .post('/orgs/guild/achievements', form, {
        timeout: 120_000,
        headers: { 'Content-Type': 'multipart/form-data' },
    })
        .then((res) => res.data);
}
export function deleteGuildAchievement(id) {
    return apiClient
        .delete(`/orgs/guild/achievements/${id}`)
        .then((res) => res.data);
}
