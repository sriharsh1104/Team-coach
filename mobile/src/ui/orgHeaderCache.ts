import * as orgApi from '../api/org';
import { OrgDetail } from '../api/types';

export type OrgHeaderInfo = {
  orgCode: string;
  /** Free Fire in-game guild ID — shown next to org code; click copies. */
  freeFireGuildId: string | null;
};

// Module-level cache so every section header doesn't refetch the org on
// every mount — OrgHome's own loads refresh it instantly (see
// updateOrgHeaderCache call there) whenever Home is the mounted screen, but
// with the floating tab bar someone can sit on Games/Voice/Go Live for the
// whole session and never re-mount Home — without a TTL below, the first
// section header to ever mount froze guild UID at whatever it was then.
let cached: OrgHeaderInfo | null = null;
let lastFetchedAt = 0;
let inflight: Promise<void> | null = null;
const listeners = new Set<(info: OrgHeaderInfo) => void>();
const REFRESH_INTERVAL_MS = 20_000;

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
  cached = {
    orgCode: detail.orgCode,
    freeFireGuildId: detail.freeFireGuildId ?? null,
  };
  listeners.forEach((l) => l(cached!));
}

/** Logout / account switch — do not show the previous org's code/UID. */
export function clearOrgHeaderCache() {
  cached = null;
  lastFetchedAt = 0;
  inflight = null;
}

export function ensureOrgHeaderFetched() {
  if (inflight) return;
  // Serves the existing cached value immediately either way (nothing here
  // blocks on the network) — this just decides whether to also kick off a
  // background refresh, so a long-lived section header still picks up a
  // newly set Free Fire guild ID without needing Home remounted.
  if (cached && Date.now() - lastFetchedAt < REFRESH_INTERVAL_MS) return;
  inflight = orgApi
    .getMyOrg()
    .then((detail) => {
      lastFetchedAt = Date.now();
      updateOrgHeaderCache(detail);
    })
    .catch(() => {
      // Header info is a nicety — the next mounted header retries.
    })
    .finally(() => {
      inflight = null;
    });
}
