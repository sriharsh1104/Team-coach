// Mirrors backend/src/users/dto/update-profile.dto.ts ROLE_OPTIONS — keep in sync.
export const ROLE_OPTIONS = [
    'IGL',
    'PRIMARY_RUSHER',
    'SECONDARY_RUSHER',
    'GRENADIER_SUPPORT',
    'SNIPER',
];
export const ROLE_LABELS = {
    IGL: 'IGL',
    PRIMARY_RUSHER: 'Primary rusher',
    SECONDARY_RUSHER: 'Secondary rusher',
    GRENADIER_SUPPORT: 'Grenadier/support',
    SNIPER: 'Sniper',
};
export function roleLabel(role) {
    return ROLE_LABELS[role] ?? role;
}
export function knownRolesOnly(roles) {
    const allowed = new Set(ROLE_OPTIONS);
    return (roles ?? []).filter((r) => allowed.has(r));
}
/** True when the user tagged IGL on legacy `roles` or any per-game profile. */
export function profileHasIgl(profile) {
    if (profile.roles?.includes('IGL'))
        return true;
    return (profile.gameProfiles ?? []).some((g) => g.role === 'IGL');
}
