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

function orgDetail(guildUid: string | null) {
  return {
    orgCode: 'ABCD1234',
    freeFireGuildId: guildUid,
    members: Array.from({ length: 5 }, (_, i) => ({ userId: `u${i}` })),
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

  it('fetches and caches org code + guild UID on first use', async () => {
    mockedOrgApi.getMyOrg.mockResolvedValue(orgDetail('3015174327'));
    ensureOrgHeaderFetched();
    await flush();
    expect(getOrgHeaderCache()).toEqual({
      orgCode: 'ABCD1234',
      freeFireGuildId: '3015174327',
    });
    expect(mockedOrgApi.getMyOrg).toHaveBeenCalledTimes(1);
  });

  it('does not refetch again right away — a cached value within the TTL is left alone', async () => {
    mockedOrgApi.getMyOrg.mockResolvedValue(orgDetail('3015174327'));
    ensureOrgHeaderFetched();
    await flush();

    ensureOrgHeaderFetched();
    await flush();
    expect(mockedOrgApi.getMyOrg).toHaveBeenCalledTimes(1);
  });

  it('refreshes once the cache is older than the TTL, picking up a new guild UID', async () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    mockedOrgApi.getMyOrg.mockResolvedValueOnce(orgDetail('111'));
    ensureOrgHeaderFetched();
    await flush();
    expect(getOrgHeaderCache()?.freeFireGuildId).toBe('111');

    mockedOrgApi.getMyOrg.mockResolvedValueOnce(orgDetail('999'));
    now.mockReturnValue(1_000_000 + 21_000);
    ensureOrgHeaderFetched();
    await flush();

    expect(getOrgHeaderCache()?.freeFireGuildId).toBe('999');
    expect(mockedOrgApi.getMyOrg).toHaveBeenCalledTimes(2);
    now.mockRestore();
  });

  it('refetches immediately after the cache is cleared (logout / account switch)', async () => {
    mockedOrgApi.getMyOrg.mockResolvedValue(orgDetail('3015174327'));
    ensureOrgHeaderFetched();
    await flush();

    clearOrgHeaderCache();
    expect(getOrgHeaderCache()).toBeNull();

    mockedOrgApi.getMyOrg.mockResolvedValueOnce(orgDetail('222'));
    ensureOrgHeaderFetched();
    await flush();
    expect(getOrgHeaderCache()?.freeFireGuildId).toBe('222');
  });
});
