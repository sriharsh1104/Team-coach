import {
  clearMyStatus,
  getMyStatus,
  setMyStatus,
  statusIsExpired,
  statusTimeLeft,
} from '../statusStories';

const mockFiles = new Map<string, string>();

jest.mock('expo-file-system', () => ({
  documentDirectory: 'file:///doc/',
  getInfoAsync: jest.fn(async (path: string) => ({ exists: mockFiles.has(path) })),
  readAsStringAsync: jest.fn(async (path: string) => {
    const value = mockFiles.get(path);
    if (value == null) throw new Error('missing');
    return value;
  }),
  writeAsStringAsync: jest.fn(async (path: string, body: string) => {
    mockFiles.set(path, body);
  }),
  deleteAsync: jest.fn(async (path: string) => {
    mockFiles.delete(path);
  }),
  copyAsync: jest.fn(async ({ from, to }: { from: string; to: string }) => {
    mockFiles.set(to, mockFiles.get(from) ?? 'img');
  }),
}));

describe('statusStories', () => {
  beforeEach(() => {
    mockFiles.clear();
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-18T12:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('saves text-only status for 24 hours', async () => {
    const row = await setMyStatus({ text: '  Scrim tonight  ' });
    expect(row.text).toBe('Scrim tonight');
    expect(row.imageUri).toBeNull();
    expect(await getMyStatus()).toMatchObject({ text: 'Scrim tonight' });
  });

  it('saves an image without text', async () => {
    mockFiles.set('file:///picker/photo.jpg', 'bytes');
    const row = await setMyStatus({ imageUri: 'file:///picker/photo.jpg' });
    expect(row.text).toBe('');
    expect(row.imageUri).toBe('file:///doc/team-coach.status.mine.img');
  });

  it('rejects empty text and image', async () => {
    await expect(setMyStatus({ text: '   ' })).rejects.toThrow(/words or an image/i);
  });

  it('wipes expired status and image from storage', async () => {
    mockFiles.set('file:///picker/photo.jpg', 'bytes');
    await setMyStatus({ text: 'Old', imageUri: 'file:///picker/photo.jpg' });
    jest.setSystemTime(new Date('2026-12-19T12:00:01.000Z'));
    expect(await getMyStatus()).toBeNull();
    expect(mockFiles.has('file:///doc/team-coach.status.mine.json')).toBe(false);
    expect(mockFiles.has('file:///doc/team-coach.status.mine.img')).toBe(false);
  });

  it('deletes a live status early, including the image file', async () => {
    mockFiles.set('file:///picker/photo.jpg', 'bytes');
    await setMyStatus({ text: 'Hi', imageUri: 'file:///picker/photo.jpg' });
    await clearMyStatus();
    expect(await getMyStatus()).toBeNull();
    expect(mockFiles.has('file:///doc/team-coach.status.mine.img')).toBe(false);
  });

  it('formats remaining time', () => {
    expect(statusTimeLeft('2026-12-18T18:30:00.000Z')).toBe('6h 30m left');
    expect(statusTimeLeft('2026-12-18T12:10:00.000Z')).toBe('10m left');
  });

  it('shows Expired after the status time is over', () => {
    expect(statusTimeLeft('2026-12-18T11:59:00.000Z')).toBe('Expired');
    expect(statusIsExpired('2026-12-18T11:59:00.000Z')).toBe(true);
  });

  it('never shows NaN when the expiry time is missing or invalid', () => {
    expect(statusTimeLeft(undefined)).toBe('');
    expect(statusTimeLeft('')).toBe('');
    expect(statusTimeLeft('not-a-date')).toBe('');
    expect(statusTimeLeft(undefined, Date.now(), '2026-12-17T18:00:00.000Z')).toBe(
      '6h 0m left',
    );
    expect(
      statusTimeLeft('bad', Date.now(), '2026-12-17T11:00:00.000Z'),
    ).toBe('Expired');
    expect(statusTimeLeft(null)).not.toMatch(/nan/i);
    expect(statusTimeLeft('invalid')).not.toMatch(/nan/i);
  });
});
