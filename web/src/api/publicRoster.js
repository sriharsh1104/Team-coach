import { apiClient } from './client';
export function getPublicRoster() {
    return apiClient.get('/public/roster').then((res) => {
        const data = res.data;
        const roster = data?.roster?.length
            ? data.roster
            : (data?.players ?? []);
        return {
            orgName: data?.orgName ?? 'Sacred Esports',
            freeFireGuildId: data?.freeFireGuildId ?? '3015174327',
            roster,
            members: data?.members ?? [],
            achievements: data?.achievements ?? [],
            players: roster,
        };
    });
}
