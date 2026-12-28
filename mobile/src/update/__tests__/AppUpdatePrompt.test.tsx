import React from 'react';
import { Platform } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { AppUpdatePrompt } from '../AppUpdatePrompt';
import type * as ExpoModulesCore from 'expo-modules-core';
import * as appUpdate from '../appUpdate';
import { ThemeProvider } from '../../theme/ThemeContext';

jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.0' }));
jest.mock('expo-file-system', () => ({
  cacheDirectory: 'file:///cache/',
  documentDirectory: 'file:///doc/',
  deleteAsync: jest.fn(),
  createDownloadResumable: jest.fn(),
  getContentUriAsync: jest.fn(),
  getInfoAsync: jest.fn(async () => ({ exists: false })),
  readAsStringAsync: jest.fn(),
  writeAsStringAsync: jest.fn(),
}));
jest.mock('expo-intent-launcher', () => ({ startActivityAsync: jest.fn() }));

const info = {
  updateAvailable: true,
  forced: false,
  latestVersion: '1.0.3',
  apkUrl: 'https://example.com/app.apk',
  notes: 'Guild voice added',
};

function renderPrompt() {
  return render(
    <ThemeProvider>
      <AppUpdatePrompt />
    </ThemeProvider>,
  );
}

function flattenStyle(style: unknown): Record<string, unknown> {
  if (!style) return {};
  if (Array.isArray(style)) {
    return style.reduce<Record<string, unknown>>(
      (acc, item) => ({ ...acc, ...flattenStyle(item) }),
      {},
    );
  }
  return style as Record<string, unknown>;
}

describe('AppUpdatePrompt', () => {
  afterEach(() => jest.restoreAllMocks());

  beforeEach(() => {
    jest.spyOn(appUpdate, 'getCachedUpdate').mockResolvedValue(null);
  });

  it('shows the new version, notes and lets the user postpone the download', async () => {
    jest.spyOn(appUpdate, 'checkForUpdate').mockResolvedValue(info);
    renderPrompt();

    await screen.findByText('Update Available');
    expect(screen.getByText(/Version 1\.0\.3 is ready/)).toBeTruthy();
    expect(screen.getByText('Guild voice added')).toBeTruthy();

    fireEvent.press(screen.getByLabelText('Download Later'));
    await waitFor(() => expect(screen.queryByText('Update Available')).toBeNull());
  });

  it('paints the update card with a solid background', async () => {
    jest.spyOn(appUpdate, 'checkForUpdate').mockResolvedValue(info);
    renderPrompt();

    const card = await screen.findByTestId('update-dialog');
    const fill = String(flattenStyle(card.props.style).backgroundColor ?? '');
    expect(['#17191f', '#ffffff', '#f7f2fc']).toContain(fill);
    expect(fill.includes('rgba') || fill.includes('transparent')).toBe(false);
  });

  it('Download Now fetches the APK, then Install Now opens the installer', async () => {
    jest.spyOn(appUpdate, 'checkForUpdate').mockResolvedValue(info);
    const download = jest
      .spyOn(appUpdate, 'downloadUpdate')
      .mockResolvedValue({ ok: true, uri: 'file:///doc/sacred-update.apk' });
    const install = jest.spyOn(appUpdate, 'installDownloadedApk').mockResolvedValue('installer-opened');
    renderPrompt();

    expect(await screen.findByLabelText('Download Now')).toBeTruthy();
    expect(screen.queryByLabelText('Install Now')).toBeNull();

    fireEvent.press(screen.getByLabelText('Download Now'));
    await waitFor(() =>
      expect(download).toHaveBeenCalledWith(info.apkUrl, info.latestVersion, expect.any(Function)),
    );
    expect(install).not.toHaveBeenCalled();
    fireEvent.press(await screen.findByLabelText('Install Now'));
    await waitFor(() => expect(install).toHaveBeenCalledWith('file:///doc/sacred-update.apk'));
  });

  it('does not offer Install Now for a leftover APK from an older update', async () => {
    jest.spyOn(appUpdate, 'checkForUpdate').mockResolvedValue(info);
    jest.spyOn(appUpdate, 'getCachedUpdate').mockResolvedValue(null);
    renderPrompt();

    await screen.findByLabelText('Download Now');
    expect(screen.queryByText('Update Ready')).toBeNull();
    expect(screen.queryByLabelText('Install Now')).toBeNull();
  });

  it('shows Install Now only after this offered version is already on disk', async () => {
    jest.spyOn(appUpdate, 'checkForUpdate').mockResolvedValue(info);
    jest.spyOn(appUpdate, 'getCachedUpdate').mockResolvedValue('file:///doc/sacred-update.apk');
    renderPrompt();

    await screen.findByText('Update Ready');
    expect(screen.getByLabelText('Install Now')).toBeTruthy();
    expect(screen.queryByLabelText('Download Now')).toBeNull();
  });

  it('picks up an APK download that kept running after the app was backgrounded', async () => {
    jest.spyOn(appUpdate, 'checkForUpdate').mockResolvedValue(info);
    jest.spyOn(appUpdate, 'isNativeUpdateDownloadRunning').mockReturnValue(true);
    const download = jest
      .spyOn(appUpdate, 'downloadUpdate')
      .mockResolvedValue({ ok: true, uri: 'file:///doc/sacred-update.apk' });
    renderPrompt();

    await waitFor(() =>
      expect(download).toHaveBeenCalledWith(info.apkUrl, info.latestVersion, expect.any(Function)),
    );
    await screen.findByText('Update Ready');
  });

  it('lets the user keep using the app while the APK downloads', async () => {
    jest.spyOn(appUpdate, 'checkForUpdate').mockResolvedValue(info);
    let finish: (value: { ok: true; uri: string }) => void = () => undefined;
    jest.spyOn(appUpdate, 'downloadUpdate').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    renderPrompt();

    fireEvent.press(await screen.findByLabelText('Download Now'));
    fireEvent.press(await screen.findByLabelText('Continue in Background'));
    await waitFor(() => expect(screen.queryByText('Downloading Update')).toBeTruthy());
    expect(screen.getByLabelText('Downloading Update')).toBeTruthy();

    finish({ ok: true, uri: 'file:///doc/sacred-update.apk' });
    await screen.findByText('Update Ready');
    fireEvent.press(screen.getByLabelText('Install Later'));
    await waitFor(() => expect(screen.getByLabelText('Update Ready')).toBeTruthy());
    expect(screen.queryByText('Install Now')).toBeNull();
  });

  it('cannot be dismissed when the update is required', async () => {
    jest.spyOn(appUpdate, 'checkForUpdate').mockResolvedValue({ ...info, forced: true });
    renderPrompt();

    await screen.findByText('This update is required to keep using the app.');
    expect(screen.queryByLabelText('Download Later')).toBeNull();
  });

  it('shows nothing when there is no update', async () => {
    const check = jest.spyOn(appUpdate, 'checkForUpdate').mockResolvedValue(null);
    renderPrompt();

    await waitFor(() => expect(check).toHaveBeenCalled());
    expect(screen.queryByText('Update Available')).toBeNull();
  });
});

describe('checkForUpdate', () => {
  const original = Platform.OS;
  afterEach(() => {
    Platform.OS = original;
    jest.restoreAllMocks();
  });

  it('asks the server with the installed version and returns the offer', async () => {
    Platform.OS = 'android';
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue({ ok: true, json: async () => info } as Response);
    expect(await appUpdate.checkForUpdate()).toEqual(info);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/app/update?version=1.0.0');
  });

  it('returns null on network failure, on non-Android, and when no update is offered', async () => {
    Platform.OS = 'android';
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('offline'));
    expect(await appUpdate.checkForUpdate()).toBeNull();

    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ ...info, updateAvailable: false }),
    });
    expect(await appUpdate.checkForUpdate()).toBeNull();

    Platform.OS = 'ios';
    expect(await appUpdate.checkForUpdate()).toBeNull();
  });
});

describe('downloadAndInstall', () => {
  it('stays in the app when the download fails instead of opening the browser', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const FileSystem = require('expo-file-system');
    FileSystem.createDownloadResumable.mockImplementation(() => {
      throw new Error('no space');
    });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Linking } = require('react-native');
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
    expect(await appUpdate.downloadAndInstall('https://example.com/app.apk')).toBe('failed');
    expect(open).not.toHaveBeenCalled();
  });

  it('opens the installer for the APK downloaded inside the app', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const FileSystem = require('expo-file-system');
    FileSystem.deleteAsync.mockResolvedValue(undefined);
    FileSystem.writeAsStringAsync.mockResolvedValue(undefined);
    FileSystem.getInfoAsync.mockImplementation(async (uri: string) => {
      if (String(uri).endsWith('.json')) return { exists: false };
      return { exists: true, size: 2048 };
    });
    FileSystem.createDownloadResumable.mockImplementation(() => ({
      downloadAsync: async () => ({
        uri: 'file:///doc/sacred-update.apk',
        status: 200,
        headers: { 'Content-Length': '2048' },
      }),
    }));
    FileSystem.getContentUriAsync.mockResolvedValue('content://com.teamcoach.app/doc/sacred-update.apk');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const IntentLauncher = require('expo-intent-launcher');
    IntentLauncher.startActivityAsync.mockResolvedValue({ resultCode: 0 });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Linking } = require('react-native');
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);

    expect(await appUpdate.downloadAndInstall('https://example.com/app.apk')).toBe('installer-opened');
    expect(IntentLauncher.startActivityAsync).toHaveBeenCalledWith(
      'android.intent.action.VIEW',
      expect.objectContaining({
        data: 'content://com.teamcoach.app/doc/sacred-update.apk',
        type: 'application/vnd.android.package-archive',
      }),
    );
    expect(open).not.toHaveBeenCalled();
  });
});

describe('native background APK download', () => {
  const original = Platform.OS;
  let finished = false;
  const native = {
    startApkDownload: jest.fn(() => {
      finished = true;
      return true;
    }),
    getApkDownloadState: jest.fn(() =>
      finished
        ? {
            status: 'done',
            progress: 1,
            url: 'https://example.com/app.apk',
            version: '1.0.3',
            uri: 'file:///doc/sacred-update.apk',
            error: null,
          }
        : {
            status: 'idle',
            progress: 0,
            url: null,
            version: null,
            uri: null,
            error: null,
          },
    ),
    installApk: jest.fn(),
  };

  beforeEach(() => {
    Platform.OS = 'android';
    finished = false;
    native.startApkDownload.mockClear();
    native.getApkDownloadState.mockClear();
    // jest-expo wraps requireOptionalNativeModule on the live module.exports.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const core = require('expo-modules-core') as typeof ExpoModulesCore;
    jest.spyOn(core, 'requireOptionalNativeModule').mockImplementation((name: string) => {
      if (name === 'ApkInstaller') return native as never;
      return null;
    });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const FileSystem = require('expo-file-system');
    FileSystem.createDownloadResumable.mockClear();
    FileSystem.writeAsStringAsync.mockResolvedValue(undefined);
    FileSystem.getInfoAsync.mockImplementation(async (uri: string) => {
      if (finished && String(uri).endsWith('sacred-update.apk')) return { exists: true, size: 4096 };
      return { exists: false };
    });
  });

  afterEach(() => {
    Platform.OS = original;
    jest.restoreAllMocks();
  });

  it('uses the foreground service so the APK can finish with the screen off', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const FileSystem = require('expo-file-system');
    const progress: number[] = [];
    await expect(
      appUpdate.downloadUpdate('https://example.com/app.apk', '1.0.3', (value) => progress.push(value)),
    ).resolves.toEqual({ ok: true, uri: 'file:///doc/sacred-update.apk' });

    expect(native.startApkDownload).toHaveBeenCalledWith(
      'https://example.com/app.apk',
      'file:///doc/sacred-update.apk',
      '1.0.3',
    );
    expect(FileSystem.createDownloadResumable).not.toHaveBeenCalled();
    expect(progress[progress.length - 1]).toBe(1);
  });

  it('falls back to an in-app download with a status notification when native fails', async () => {
    native.startApkDownload.mockReturnValue(false);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const FileSystem = require('expo-file-system');
    FileSystem.deleteAsync.mockResolvedValue(undefined);
    FileSystem.createDownloadResumable.mockImplementation(() => ({
      downloadAsync: async () => {
        finished = true;
        return {
          uri: 'file:///doc/sacred-update.apk',
          status: 200,
          headers: { 'Content-Length': '4096' },
        };
      },
    }));
    await expect(
      appUpdate.downloadUpdate('https://example.com/app.apk', '1.0.3'),
    ).resolves.toEqual({ ok: true, uri: 'file:///doc/sacred-update.apk' });
    expect(FileSystem.createDownloadResumable).toHaveBeenCalled();
  });

  it('ignores a finished download of an older version even when the URL is unchanged', async () => {
    finished = true;
    native.getApkDownloadState.mockReturnValue({
      status: 'done',
      progress: 1,
      url: 'https://example.com/app.apk',
      version: '1.0.2',
      uri: 'file:///doc/sacred-update.apk',
      error: null,
    });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const FileSystem = require('expo-file-system');
    FileSystem.getInfoAsync.mockImplementation(async (uri: string) => {
      if (String(uri).endsWith('.json')) return { exists: true };
      if (String(uri).endsWith('sacred-update.apk')) return { exists: true, size: 4096 };
      return { exists: false };
    });
    FileSystem.readAsStringAsync.mockResolvedValue(
      JSON.stringify({
        version: '1.0.2',
        apkUrl: 'https://example.com/app.apk',
        uri: 'file:///doc/sacred-update.apk',
      }),
    );

    await expect(
      appUpdate.getCachedUpdate('1.0.3', 'https://example.com/app.apk'),
    ).resolves.toBeNull();
  });

  it('returns the cached APK only when the finished download matches the offered version', async () => {
    finished = true;
    native.getApkDownloadState.mockReturnValue({
      status: 'done',
      progress: 1,
      url: 'https://example.com/app.apk',
      version: '1.0.3',
      uri: 'file:///doc/sacred-update.apk',
      error: null,
    });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const FileSystem = require('expo-file-system');
    FileSystem.getInfoAsync.mockImplementation(async (uri: string) => {
      if (String(uri).endsWith('.json')) return { exists: true };
      if (String(uri).endsWith('sacred-update.apk')) return { exists: true, size: 4096 };
      return { exists: false };
    });
    FileSystem.readAsStringAsync.mockResolvedValue(
      JSON.stringify({
        version: '1.0.3',
        apkUrl: 'https://example.com/app.apk',
        uri: 'file:///doc/sacred-update.apk',
      }),
    );

    await expect(
      appUpdate.getCachedUpdate('1.0.3', 'https://example.com/app.apk'),
    ).resolves.toBe('file:///doc/sacred-update.apk');
  });

  it('does not treat a leftover APK as ready when the archive version is older', async () => {
    finished = true;
    (native as { getApkArchiveVersion?: (uri: string) => string | null }).getApkArchiveVersion =
      jest.fn(() => '1.0.2');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const FileSystem = require('expo-file-system');
    FileSystem.getInfoAsync.mockImplementation(async (uri: string) => {
      if (String(uri).endsWith('.json')) return { exists: true };
      if (String(uri).endsWith('sacred-update.apk')) return { exists: true, size: 4096 };
      return { exists: false };
    });
    FileSystem.readAsStringAsync.mockResolvedValue(
      JSON.stringify({
        version: '1.0.3',
        apkUrl: 'https://example.com/app.apk',
        uri: 'file:///doc/sacred-update.apk',
      }),
    );

    await expect(
      appUpdate.getCachedUpdate('1.0.3', 'https://example.com/app.apk'),
    ).resolves.toBeNull();
  });

  it('refuses to install a downloaded APK that is not newer than the running app', async () => {
    finished = true;
    (native as { getApkArchiveVersion?: (uri: string) => string | null }).getApkArchiveVersion =
      jest.fn(() => '1.0.0');
    native.installApk.mockResolvedValue('installer-opened');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const FileSystem = require('expo-file-system');
    FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 4096 });

    await expect(appUpdate.installDownloadedApk('file:///doc/sacred-update.apk')).resolves.toBe(
      'failed',
    );
    expect(native.installApk).not.toHaveBeenCalled();
  });
});
