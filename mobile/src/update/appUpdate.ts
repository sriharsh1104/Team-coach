import { Platform } from 'react-native';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system';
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

type NativeDownloadState = {
  status: 'idle' | 'running' | 'done' | 'failed';
  progress: number;
  url: string | null;
  version: string | null;
  uri: string | null;
  error: string | null;
};

type NativeApkInstaller = {
  installApk: (fileUri: string) => Promise<'installer-opened' | 'permission-required'>;
  startApkDownload?: (url: string, destUri: string, version: string) => boolean;
  getApkDownloadState?: () => NativeDownloadState;
  getApkArchiveVersion?: (fileUri: string) => string | null;
};

function nativeInstaller(): NativeApkInstaller | null {
  try {
    // Lazy require keeps the live export Jest / Expo installs on the module.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const core = require('expo-modules-core') as typeof import('expo-modules-core');
    return core.requireOptionalNativeModule<NativeApkInstaller>('ApkInstaller');
  } catch {
    return null;
  }
}

function nativeDownloader(): NativeApkInstaller | null {
  if (Platform.OS !== 'android') return null;
  const native = nativeInstaller();
  if (!native?.startApkDownload || !native.getApkDownloadState) return null;
  return native;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** True while the Android foreground service is still fetching this APK. */
export function isNativeUpdateDownloadRunning(apkUrl?: string | null): boolean {
  try {
    const state = nativeDownloader()?.getApkDownloadState?.();
    if (!state || state.status !== 'running') return false;
    return !apkUrl || !state.url || state.url === apkUrl;
  } catch {
    return false;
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

/**
 * Version baked into the APK on disk. Undefined when this build has no native
 * reader; null when the file is not a readable package archive.
 */
function nativeArchiveVersion(uri: string): string | null | undefined {
  const native = nativeInstaller();
  if (!native?.getApkArchiveVersion) return undefined;
  try {
    const version = native.getApkArchiveVersion(uri);
    return version?.trim() ? version.trim() : null;
  } catch {
    return null;
  }
}

async function apkMatchesOffer(uri: string, version: string): Promise<boolean> {
  if (!(await apkLooksComplete(uri))) return false;
  const archived = nativeArchiveVersion(uri);
  // Older APKs, or a file the package manager cannot parse, fall back to size.
  if (archived === undefined || archived === null) return true;
  return archived === version;
}

/** Returns the already-downloaded APK when it matches this offered version. */
export async function getCachedUpdate(version: string | null, apkUrl: string | null): Promise<string | null> {
  if (!version || !apkUrl) return null;
  const meta = await readMeta();
  if (meta && meta.version === version && meta.apkUrl === apkUrl && (await apkMatchesOffer(meta.uri, version))) {
    return meta.uri;
  }
  // The native downloader writes the same meta file when it finishes, but a
  // resume after the JS runtime was frozen can also read the service state.
  try {
    const state = nativeDownloader()?.getApkDownloadState?.();
    if (
      state?.status === 'done' &&
      state.uri &&
      state.version === version &&
      state.url === apkUrl &&
      (await apkMatchesOffer(state.uri, version))
    ) {
      await writeMeta({ version, apkUrl, uri: state.uri });
      return state.uri;
    }
  } catch {
    // Older APKs without the background downloader just miss the cache.
  }
  return null;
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

const UPDATE_NOTIF_ID = 'sacred-update-download';
const UPDATE_CHANNEL = 'sacred-update-download';

async function ensureUpdateNotifications(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications = require('expo-notifications') as typeof import('expo-notifications');
    const current = await Notifications.getPermissionsAsync();
    if (current.status !== 'granted') {
      await Notifications.requestPermissionsAsync();
    }
    await Notifications.setNotificationChannelAsync(UPDATE_CHANNEL, {
      name: 'App Updates',
      importance: Notifications.AndroidImportance.DEFAULT,
      showBadge: false,
    });
  } catch {
    /* tray permission is optional — the download still runs */
  }
}

async function postUpdateDownloadNotification(
  fraction: number,
  done = false,
): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications = require('expo-notifications') as typeof import('expo-notifications');
    const percent = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
    await Notifications.scheduleNotificationAsync({
      identifier: UPDATE_NOTIF_ID,
      content: {
        title: done ? 'Update Ready' : 'Downloading Update',
        body: done
          ? 'Open the app to install.'
          : `Updating in the background · ${percent}%`,
        sticky: !done,
        data: { type: 'app_update' },
        channelId: UPDATE_CHANNEL,
      } as import('expo-notifications').NotificationContentInput,
      trigger: null,
    });
  } catch {
    /* notification permission is optional — the download still runs */
  }
}

let inflightDownload: Promise<DownloadResult> | null = null;

async function downloadViaNative(
  apkUrl: string,
  version: string,
  target: string,
  onProgress?: (fraction: number) => void,
): Promise<DownloadResult | null> {
  const native = nativeDownloader();
  if (!native?.startApkDownload || !native.getApkDownloadState) return null;
  const started = native.startApkDownload(apkUrl, target, version);
  if (!started) return null;

  const startedAt = Date.now();
  while (true) {
    let state: NativeDownloadState;
    try {
      state = native.getApkDownloadState();
    } catch (err) {
      // Android can pause JS the moment the user leaves the app. Keep waiting
      // instead of aborting a download the foreground service still owns.
      if (Date.now() - startedAt > 25_000 && !isNativeUpdateDownloadRunning(apkUrl)) {
        throw err;
      }
      await sleep(400);
      continue;
    }
    if (state.status === 'running' || state.status === 'done') {
      onProgress?.(state.status === 'done' ? 1 : Math.max(0, Math.min(1, state.progress || 0)));
    }
    if (state.status === 'done' && state.uri && state.url === apkUrl && state.version === version) {
      if (!(await apkMatchesOffer(state.uri, version))) {
        throw new Error('downloaded update is not the offered version');
      }
      await writeMeta({ version, apkUrl, uri: state.uri });
      onProgress?.(1);
      return { ok: true, uri: state.uri };
    }
    if (state.status === 'failed' && (!state.url || state.url === apkUrl)) {
      throw new Error(state.error || 'download failed');
    }
    const staleDone =
      state.status === 'done' &&
      ((!!state.url && state.url !== apkUrl) || (!!state.version && state.version !== version));
    // Give the foreground service time to boot. A short 8s window used to
    // fail the update the moment Android paused JS after the user left the app.
    if ((state.status === 'idle' || staleDone) && Date.now() - startedAt > 25_000) {
      throw new Error('background download did not start');
    }
    await sleep(400);
  }
}

/**
 * Downloads the APK into app storage. Safe to call while the user keeps using
 * the app, switches to another app, or locks the phone; a second call joins
 * the in-flight download instead of starting over.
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
      await ensureUpdateNotifications();
      const target = apkPath();
      try {
        const nativeResult = await downloadViaNative(apkUrl, version, target, onProgress);
        if (nativeResult) return nativeResult;
      } catch (err) {
        console.warn('Background update download failed, retrying in-app:', err);
        if (isNativeUpdateDownloadRunning(apkUrl)) {
          const nativeResult = await downloadViaNative(apkUrl, version, target, onProgress);
          if (nativeResult) return nativeResult;
        }
      }

      await postUpdateDownloadNotification(0);
      if (!isNativeUpdateDownloadRunning(apkUrl)) {
        await FileSystem.deleteAsync(target, { idempotent: true });
      }
      let lastError: unknown;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const download = FileSystem.createDownloadResumable(apkUrl, target, {}, (p) => {
            if (p.totalBytesExpectedToWrite > 0) {
              const fraction = p.totalBytesWritten / p.totalBytesExpectedToWrite;
              onProgress?.(fraction);
              void postUpdateDownloadNotification(fraction);
            }
          });
          const result = await download.downloadAsync();
          if (!result || result.status !== 200) {
            throw new Error(`download failed (${result?.status})`);
          }
          if (!(await apkMatchesOffer(result.uri, version))) {
            throw new Error('downloaded update is not the offered version');
          }
          await writeMeta({ version, apkUrl, uri: result.uri });
          onProgress?.(1);
          await postUpdateDownloadNotification(1, true);
          return { ok: true as const, uri: result.uri };
        } catch (err) {
          lastError = err;
          if (attempt < 2) {
            const wait = typeof jest !== 'undefined' ? 0 : 1200 * (attempt + 1);
            if (wait) await sleep(wait);
          }
        }
      }
      throw lastError instanceof Error ? lastError : new Error('download failed');
    } catch (err) {
      console.warn('In-app update download failed:', err);
      void postUpdateDownloadNotification(0, false);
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
    const archived = nativeArchiveVersion(fileUri);
    if (archived && archived === currentAppVersion()) {
      throw new Error('downloaded update is not newer than the installed app');
    }
    const installer = nativeInstaller();
    if (installer) {
      try {
        return await installer.installApk(fileUri);
      } catch (err) {
        const message = String(err);
        if (message.includes('incomplete') || message.includes('not newer')) throw err;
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
