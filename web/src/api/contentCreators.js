import { apiClient } from './client';
export function emptyCreatorStats() {
    return {
        totalSessions: 0,
        totalMinutes: 0,
        avgMinutesPerDay: 0,
        perPlatform: {
            youtube: { totalSessions: 0, totalMinutes: 0 },
            twitch: { totalSessions: 0, totalMinutes: 0 },
            kick: { totalSessions: 0, totalMinutes: 0 },
        },
    };
}
export function normalizeCreatorStats(stats) {
    const empty = emptyCreatorStats();
    if (!stats)
        return empty;
    return {
        totalSessions: Number(stats.totalSessions) || 0,
        totalMinutes: Number(stats.totalMinutes) || 0,
        avgMinutesPerDay: Number(stats.avgMinutesPerDay) || 0,
        perPlatform: {
            youtube: {
                totalSessions: Number(stats.perPlatform?.youtube?.totalSessions) || 0,
                totalMinutes: Number(stats.perPlatform?.youtube?.totalMinutes) || 0,
            },
            twitch: {
                totalSessions: Number(stats.perPlatform?.twitch?.totalSessions) || 0,
                totalMinutes: Number(stats.perPlatform?.twitch?.totalMinutes) || 0,
            },
            kick: {
                totalSessions: Number(stats.perPlatform?.kick?.totalSessions) || 0,
                totalMinutes: Number(stats.perPlatform?.kick?.totalMinutes) || 0,
            },
        },
    };
}
export function listContentCreators(game) {
    return apiClient
        .get('/orgs/content-creators', {
        params: game ? { game } : {},
    })
        .then((res) => (res.data ?? []).map((row) => ({
        ...row,
        stats: normalizeCreatorStats(row.stats),
    })));
}
export function getContentCreatorProfile(userId) {
    return apiClient
        .get(`/orgs/content-creators/${encodeURIComponent(userId)}`)
        .then((res) => ({
        ...res.data,
        stats: normalizeCreatorStats(res.data?.stats),
        history: Array.isArray(res.data?.history) ? res.data.history : [],
    }));
}
export function addContentCreator(userId, games) {
    return apiClient
        .post('/orgs/content-creators', { userId, games })
        .then((res) => ({
        ...res.data,
        stats: normalizeCreatorStats(res.data?.stats),
    }));
}
export function removeContentCreator(userId) {
    return apiClient
        .delete(`/orgs/content-creators/${encodeURIComponent(userId)}`)
        .then((res) => res.data);
}
