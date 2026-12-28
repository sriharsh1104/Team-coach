import { AppUpdateController } from './app-update.controller';
import {
  resetPublishedReleaseCache,
  versionFromReleaseNotes,
} from './published-release';
import { compareVersions } from './version';

describe('compareVersions', () => {
  it('compares numerically, not as strings', () => {
    expect(compareVersions('1.0.10', '1.0.9')).toBe(1);
    expect(compareVersions('1.0.0', '1.0')).toBe(0);
    expect(compareVersions('v2.0.0', '1.9.9')).toBe(1);
    expect(compareVersions('1.2.3', '1.2.4')).toBe(-1);
  });
});

describe('versionFromReleaseNotes', () => {
  it('reads the version published with a versioned APK', () => {
    expect(
      versionFromReleaseNotes(
        'Android build 16 (cf07269). Version: 1.0.16. Download: SacredTeamCoach.apk',
      ),
    ).toBe('1.0.16');
  });

  it('ignores older release notes that did not embed a version in the APK', () => {
    expect(
      versionFromReleaseNotes('Android build 15 (271af28). Download: SacredTeamCoach.apk'),
    ).toBeNull();
  });
});

describe('AppUpdateController', () => {
  const env = { ...process.env };
  const controller = new AppUpdateController();
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env.APP_RELEASE_LOOKUP = 'false';
    resetPublishedReleaseCache();
  });

  afterEach(() => {
    process.env = { ...env };
    global.fetch = originalFetch;
    resetPublishedReleaseCache();
  });

  function configure(extra: Record<string, string>) {
    process.env.APP_LATEST_VERSION = '1.0.3';
    process.env.APP_APK_URL = 'https://example.com/app.apk';
    Object.assign(process.env, extra);
  }

  it('offers the update to an older build', async () => {
    configure({ APP_UPDATE_NOTES: 'Guild voice' });
    expect(await controller.check('1.0.2')).toEqual({
      updateAvailable: true,
      forced: false,
      latestVersion: '1.0.3',
      apkUrl: 'https://example.com/app.apk?v=1.0.3',
      notes: 'Guild voice',
    });
  });

  it('does not nag a build that is already current or newer', async () => {
    configure({});
    expect((await controller.check('1.0.3')).updateAvailable).toBe(false);
    expect((await controller.check('1.1.0')).updateAvailable).toBe(false);
  });

  it('forces builds older than APP_MIN_VERSION', async () => {
    configure({ APP_MIN_VERSION: '1.0.2' });
    expect((await controller.check('1.0.1')).forced).toBe(true);
    expect((await controller.check('1.0.2')).forced).toBe(false);
  });

  it('stays silent when not configured or the client sends no version', async () => {
    delete process.env.APP_LATEST_VERSION;
    delete process.env.APP_APK_URL;
    expect((await controller.check('1.0.0')).updateAvailable).toBe(false);
    configure({});
    expect((await controller.check(undefined)).updateAvailable).toBe(false);
  });

  it('offers the APK version published on the mobile-latest release', async () => {
    configure({ APP_LATEST_VERSION: '1.0.0', APP_RELEASE_LOOKUP: 'true' });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        body: 'Android build 16 (cf07269). Version: 1.0.16. Download: SacredTeamCoach.apk',
        assets: [{ name: 'SacredTeamCoach.apk', state: 'uploaded' }],
      }),
    }) as unknown as typeof fetch;

    expect(await controller.check('1.0.0')).toMatchObject({
      updateAvailable: true,
      latestVersion: '1.0.16',
    });
    expect((await controller.check('1.0.16')).updateAvailable).toBe(false);
  });

  it('does not offer a published build whose APK still reports the old version', async () => {
    configure({ APP_LATEST_VERSION: '1.0.0', APP_RELEASE_LOOKUP: 'true' });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        body: 'Android build 15 (271af28). Download: SacredTeamCoach.apk',
        assets: [{ name: 'SacredTeamCoach.apk', state: 'uploaded' }],
      }),
    }) as unknown as typeof fetch;

    expect(await controller.check('1.0.0')).toMatchObject({
      updateAvailable: false,
      latestVersion: '1.0.0',
    });
  });

  it('keeps a manually configured version when it is newer than the release', async () => {
    configure({ APP_LATEST_VERSION: '1.1.0', APP_RELEASE_LOOKUP: 'true' });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        body: 'Android build 16. Version: 1.0.16. Download: SacredTeamCoach.apk',
        assets: [{ name: 'SacredTeamCoach.apk', state: 'uploaded' }],
      }),
    }) as unknown as typeof fetch;

    expect((await controller.check('1.0.16')).latestVersion).toBe('1.1.0');
  });

  it('puts the offered version on the APK url so older apps download a new file', async () => {
    configure({ APP_APK_URL: 'https://sacredesports.com/app-release.apk' });
    expect((await controller.check('1.0.2')).apkUrl).toBe(
      'https://sacredesports.com/app-release.apk?v=1.0.3',
    );
  });
});
