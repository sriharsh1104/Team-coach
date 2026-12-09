// Mirrors backend/src/users/dto/update-profile.dto.ts ROLE_OPTIONS — keep in sync.
export const ROLE_OPTIONS = [
  'IGL',
  'PRIMARY_RUSHER',
  'SECONDARY_RUSHER',
  'GRENADIER_SUPPORT',
  'SNIPER',
] as const;

export type RoleOption = (typeof ROLE_OPTIONS)[number];

export const ROLE_LABELS: Record<RoleOption, string> = {
  IGL: 'IGL',
  PRIMARY_RUSHER: 'Primary rusher',
  SECONDARY_RUSHER: 'Secondary rusher',
  GRENADIER_SUPPORT: 'Grenadier/support',
  SNIPER: 'Sniper',
};

export function roleLabel(role: string): string {
  return (ROLE_LABELS as Record<string, string>)[role] ?? role;
}

export function knownRolesOnly(roles: string[] | null | undefined): string[] {
  const allowed = new Set<string>(ROLE_OPTIONS);
  return (roles ?? []).filter((r) => allowed.has(r));
}

/** True when the user tagged IGL on legacy `roles` or any per-game profile. */
export function profileHasIgl(profile: {
  roles?: string[] | null;
  gameProfiles?: Array<{ role?: string | null }> | null;
}): boolean {
  if (profile.roles?.includes('IGL')) return true;
  return (profile.gameProfiles ?? []).some((g) => g.role === 'IGL');
}
