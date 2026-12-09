jest.mock('../../api/org', () => ({
  getMyOrg: jest.fn(),
}));

import * as orgApi from '../../api/org';
import {
  clearOrgHeaderCache,
  ensureOrgHeaderFetched,
  getOrgHeaderCache,
} from '../orgHeaderCache';

const mockedOrgApi = orgApi as jest.Mocked<typeof orgApi>;

function orgDetail(memberCount: number) {
  return {
    orgCode: 'ABCD1234',
    members: Array.from({ length: memberCount }, (_, i) => ({ userId: `u${i}` })),
  } as any;
}

/** ensureOrgHeaderFetched()'s promise chain is .then().catch().finally() —
 * several microtask hops before `inflight` itself clears, not just before
 * `cached` updates. Flushing only once or twice leaves `inflight` truthy and
 * silently blocks the next call regardless of the TTL. */
async function flush() {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
  }
}

describe('orgHeaderCache', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearOrgHeaderCache();
  });

  it('fetches and caches the member count on first use', async () => {
    mockedOrgApi.getMyOrg.mockResolvedValue(orgDetail(5));
    ensureOrgHeaderFetched();
    await flush();
    expect(getOrgHeaderCache()).toEqual({ orgCode: 'ABCD1234', memberCount: 5 });
    expect(mockedOrgApi.getMyOrg).toHaveBeenCalledTimes(1);
  });

  it('does not refetch again right away — a cached value within the TTL is left alone', async () => {
    mockedOrgApi.getMyOrg.mockResolvedValue(orgDetail(5));
    ensureOrgHeaderFetched();
    await flush();

    ensureOrgHeaderFetched();
    await flush();
    expect(mockedOrgApi.getMyOrg).toHaveBeenCalledTimes(1);
  });

  it('refreshes once the cache is older than the TTL, picking up new members', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    mockedOrgApi.getMyOrg.mockResolvedValueOnce(orgDetail(5));
    ensureOrgHeaderFetched();
    await flush();
    expect(getOrgHeaderCache()?.memberCount).toBe(5);

    // This is the exact bug report: more members joined, but a long-lived
    // section header (not Home) never re-mounts to push a fresh value in —
    // the TTL is what has to notice instead.
    mockedOrgApi.getMyOrg.mockResolvedValueOnce(orgDetail(9));
    now.mockReturnValue(1_000_000 + 21_000);
    ensureOrgHeaderFetched();
    await flush();

    expect(getOrgHeaderCache()?.memberCount).toBe(9);
    expect(mockedOrgApi.getMyOrg).toHaveBeenCalledTimes(2);
    now.mockRestore();
  });

  it('refetches immediately after the cache is cleared (logout / account switch)', async () => {
    mockedOrgApi.getMyOrg.mockResolvedValue(orgDetail(5));
    ensureOrgHeaderFetched();
    await flush();

    clearOrgHeaderCache();
    expect(getOrgHeaderCache()).toBeNull();

    mockedOrgApi.getMyOrg.mockResolvedValueOnce(orgDetail(2));
    ensureOrgHeaderFetched();
    await flush();
    expect(getOrgHeaderCache()?.memberCount).toBe(2);
  });
});
