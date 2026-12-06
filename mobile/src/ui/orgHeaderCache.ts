import * as orgApi from '../api/org';
import { OrgDetail } from '../api/types';

export type OrgHeaderInfo = { orgCode: string; memberCount: number };

// Module-level cache so every section header doesn't refetch the org —
// OrgHome's own loads refresh it (see updateOrgHeaderCache call there).
let cached: OrgHeaderInfo | null = null;
let inflight: Promise<void> | null = null;
const listeners = new Set<(info: OrgHeaderInfo) => void>();

export function getOrgHeaderCache() {
  return cached;
}

export function subscribeOrgHeaderCache(
  listener: (info: OrgHeaderInfo) => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function updateOrgHeaderCache(detail: OrgDetail) {
  cached = { orgCode: detail.orgCode, memberCount: detail.members.length };
  listeners.forEach((l) => l(cached!));
}

/** Logout / account switch — do not show the previous org's code/count. */
export function clearOrgHeaderCache() {
  cached = null;
  inflight = null;
}

export function ensureOrgHeaderFetched() {
  if (cached || inflight) return;
  inflight = orgApi
    .getMyOrg()
    .then((detail) => {
      updateOrgHeaderCache(detail);
    })
    .catch(() => {
      // Header info is a nicety — the next mounted header retries.
    })
    .finally(() => {
      inflight = null;
    });
}
