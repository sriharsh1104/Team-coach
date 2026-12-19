import { statusIsLive, statusInOwnerArchive } from './status-access';

describe('status-access helpers', () => {
  it('treats deleted or expired rows as not live', () => {
    const now = new Date('2026-12-19T12:00:00Z');
    expect(
      statusIsLive(
        { expiresAt: new Date('2026-12-20T12:00:00Z'), deletedAt: null },
        now,
      ),
    ).toBe(true);
    expect(
      statusIsLive(
        { expiresAt: new Date('2026-12-19T11:00:00Z'), deletedAt: null },
        now,
      ),
    ).toBe(false);
    expect(
      statusIsLive(
        {
          expiresAt: new Date('2026-12-20T12:00:00Z'),
          deletedAt: new Date('2026-12-19T11:00:00Z'),
        },
        now,
      ),
    ).toBe(false);
  });

  it('keeps owner archive rows for 7 days', () => {
    const now = new Date('2026-12-19T12:00:00Z');
    expect(
      statusInOwnerArchive(
        { expiresAt: new Date('2026-12-18T12:00:00Z'), deletedAt: null },
        now,
      ),
    ).toBe(true);
    expect(
      statusInOwnerArchive(
        { expiresAt: new Date('2026-12-01T12:00:00Z'), deletedAt: null },
        now,
      ),
    ).toBe(false);
  });
});
