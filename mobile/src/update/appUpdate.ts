import { Platform } from 'react-native';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { apiBaseUrl } from '../api/client';

export type UpdateInfo = {
  updateAvailable: boolean;
  /** Installed build is below the server's minimum — the popup cannot be dismissed. */
  forced: boolean;
  latestVersion: string | null;
  apkUrl: string | null;
  notes: string | null;
};

type CachedUpdate = {
  version: string;
  apkUrl: string;
  uri: string;
};

/** Version of the APK that is installed right now. */
export function currentAppVersion(): string {
  return Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '0.0.0';
}

/**
 * Asks the backend whether a newer APK exists. Android only (the APK is the
 * distribution channel); every failure resolves to null so a flaky network
 * never blocks the app.
 */
export async function checkForUpdate(timeoutMs = 8000): Promise<UpdateInfo | null> {
  if (Platform.OS !== 'android') return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(
      `${apiBaseUrl.replace(/\/$/, '')}/app/update?version=${encodeURIComponent(currentAppVersion())}`,
      { signal: controller.signal },
    );
    if (!res.ok) return null;
    const info = (await res.json()) as UpdateInfo;
    if (!info?.updateAvailable || !info.apkUrl) return null;
    return info;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const APK_MIME = 'application/vnd.android.package-archive';
const FLAG_GRANT_READ_URI_PERMISSION = 1;
const FLAG_ACTIVITY_NEW_TASK = 268435456;
const APK_NAME = 'sacred-update.apk';
const META_NAME = 'sacred-update.json';

export type InstallResult = 'installer-opened' | 'permission-required' | 'failed';
export type DownloadResult = { ok: true; uri: string } | { ok: false };

type NativeApkInstaller = {
  installApk: (fileUri: string) => Promise<'installer-opened' | 'permission-required'>;
};

function nativeInstaller(): NativeApkInstaller | null {
  try {
    return requireOptionalNativeModule<NativeApkInstaller>('ApkInstaller');
  } catch {
    return null;
  }
}

function updateDir(): string {
  return FileSystem.documentDirectory ?? FileSystem.cacheDirectory ?? '';
}

function apkPath(): string {
  return `${updateDir()}${APK_NAME}`;
}

function metaPath(): string {
  return `${updateDir()}${META_NAME}`;
}

async function readMeta(): Promise<CachedUpdate | null> {
  try {
    const path = metaPath();
    const info = await FileSystem.getInfoAsync(path);
    if (!info.exists) return null;
    const parsed = JSON.parse(await FileSystem.readAsStringAsync(path)) as CachedUpdate;
    if (!parsed?.version || !parsed?.uri) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function writeMeta(meta: CachedUpdate): Promise<void> {
  await FileSystem.writeAsStringAsync(metaPath(), JSON.stringify(meta));
}

async function apkLooksComplete(uri: string): Promise<boolean> {
  try {
    const saved = await FileSystem.getInfoAsync(uri);
    return !!saved.exists && 'size' in saved && (saved.size ?? 0) >= 1024;
  } catch {
    return false;
  }
}

/** Returns the already-downloaded APK when it matches this offered version. */
export async function getCachedUpdate(version: string | null, apkUrl: string | null): Promise<string | null> {
  if (!version || !apkUrl) return null;
  const meta = await readMeta();
  if (!meta || meta.version !== version || meta.apkUrl !== apkUrl) return null;
  if (!(await apkLooksComplete(meta.uri))) return null;
  return meta.uri;
}

async function openWithViewIntent(fileUri: string): Promise<void> {
  const contentUri = await FileSystem.getContentUriAsync(fileUri);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const IntentLauncher = require('expo-intent-launcher') as typeof import('expo-intent-launcher');
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
    data: contentUri,
    type: APK_MIME,
    flags: FLAG_GRANT_READ_URI_PERMISSION | FLAG_ACTIVITY_NEW_TASK,
  });
}

let inflightDownload: Promise<DownloadResult> | null = null;

/**
 * Downloads the APK into app storage. Safe to call while the user keeps using
 * the app; a second call joins the in-flight download instead of starting over.
 */
export async function downloadUpdate(
  apkUrl: string,
  version: string,
  onProgress?: (fraction: number) => void,
): Promise<DownloadResult> {
  const cached = await getCachedUpdate(version, apkUrl);
  if (cached) {
    onProgress?.(1);
    return { ok: true, uri: cached };
  }
  if (inflightDownload) return inflightDownload;

  inflightDownload = (async () => {
    try {
      const target = apkPath();
      await FileSystem.deleteAsync(target, { idempotent: true });
      const download = FileSystem.createDownloadResumable(apkUrl, target, {}, (p) => {
        if (p.totalBytesExpectedToWrite > 0) {
          onProgress?.(p.totalBytesWritten / p.totalBytesExpectedToWrite);
        }
      });
      const result = await download.downloadAsync();
      if (!result || result.status !== 200) throw new Error(`download failed (${result?.status})`);
      if (!(await apkLooksComplete(result.uri))) throw new Error('downloaded update is empty');
      await writeMeta({ version, apkUrl, uri: result.uri });
      onProgress?.(1);
      return { ok: true as const, uri: result.uri };
    } catch (err) {
      console.warn('In-app update download failed:', err);
      return { ok: false as const };
    } finally {
      inflightDownload = null;
    }
  })();

  return inflightDownload;
}

/** Opens Android's installer for an APK already saved on disk. */
export async function installDownloadedApk(fileUri: string): Promise<InstallResult> {
  try {
    if (!(await apkLooksComplete(fileUri))) throw new Error('downloaded update is empty');
    const installer = nativeInstaller();
    if (installer) {
      try {
        return await installer.installApk(fileUri);
      } catch (err) {
        if (String(err).includes('incomplete')) throw err;
        console.warn('Package installer session failed, opening the installer directly:', err);
      }
    }
    await openWithViewIntent(fileUri);
    return 'installer-opened';
  } catch (err) {
    console.warn('In-app update install failed:', err);
    return 'failed';
  }
}

/**
 * Downloads the APK inside the app (with progress) and opens Android's
 * installer for that downloaded file. A failure stays inside the app so the
 * user can retry; the download link is not handed to the browser.
 */
export async function downloadAndInstall(
  apkUrl: string,
  onProgress?: (fraction: number) => void,
  version = 'pending',
): Promise<InstallResult> {
  const downloaded = await downloadUpdate(apkUrl, version, onProgress);
  if (!downloaded.ok) return 'failed';
  return installDownloadedApk(downloaded.uri);
}
