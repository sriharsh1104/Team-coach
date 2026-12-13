import { apiClient } from './client';
export function requestExtractions(input) {
    return apiClient
        .post('/stats/extractions', input)
        .then((res) => res.data);
}
export function listExtractions(mode) {
    return apiClient
        .get('/stats/extractions', {
        params: mode ? { mode } : {},
    })
        .then((res) => res.data);
}
export function getExtraction(id) {
    return apiClient
        .get(`/stats/extractions/${id}`)
        .then((res) => res.data);
}
export function retryExtraction(id) {
    return apiClient
        .post(`/stats/extractions/${id}/retry`)
        .then((res) => res.data);
}
export function updateExtractionRows(id, rows) {
    return apiClient
        .patch(`/stats/extractions/${id}`, { rows })
        .then((res) => res.data);
}
export function confirmExtraction(id) {
    return apiClient
        .post(`/stats/extractions/${id}/confirm`)
        .then((res) => res.data);
}
export function rejectExtraction(id) {
    return apiClient.post(`/stats/extractions/${id}/reject`);
}
export function getLeaderboard(mode) {
    return apiClient
        .get('/stats/leaderboard', { params: { mode } })
        .then((res) => res.data);
}
/** One request for grind tabs — preferred over 3 parallel GETs. */
export function getStatsBundle(mode) {
    return apiClient
        .get('/stats/bundle', { params: { mode } })
        .then((res) => res.data);
}
export function getModeHistory(mode, pagination) {
    return apiClient
        .get('/stats/history', {
        params: { mode, ...pagination },
    })
        .then((res) => res.data);
}
export function getPlayerStats(userId, mode, pagination) {
    return apiClient
        .get(`/stats/players/${userId}`, {
        params: { mode, ...pagination },
    })
        .then((res) => res.data);
}
