import { Platform } from 'react-native';

type ProgressListener = (progress: number) => void;

type DownloadState = {
  uri: string;
  progress: number;
  status: 'idle' | 'downloading' | 'ready' | 'failed' | 'cancelled';
  resumeData?: string;
};

const memory = new Map<string, DownloadState>();
const listeners = new Map<string, Set<ProgressListener>>();
const inflight = new Map<string, Promise<string>>();
const active = new Map<
  string,
  import('expo-file-system').DownloadResumable
>();

function hashKey(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

/**
 * Signed chat/media URLs remint a new `?token=` on every history read.
 * Cache by the file identity so a background download still hits after
 * the token rotates — WhatsApp-style "already on device".
 */
export function stableChatMediaCacheId(remoteUri: string): string {
  const match = remoteUri.match(/\/(?:chat|media)\/files\/([^?]+)/);
  if (match?.[1]) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }
  return remoteUri.split('?')[0] ?? remoteUri;
}

function cacheKeyFor(remoteUri: string): string {
  return hashKey(stableChatMediaCacheId(remoteUri));
}

function emit(key: string, progress: number) {
  const set = listeners.get(key);
  if (!set) return;
  for (const listener of set) listener(progress);
}

export function subscribeChatImageProgress(
  remoteUri: string,
  listener: ProgressListener,
): () => void {
  const key = cacheKeyFor(remoteUri);
  let set = listeners.get(key);
  if (!set) {
    set = new Set();
    listeners.set(key, set);
  }
  set.add(listener);
  const current = memory.get(key);
  if (current) listener(current.progress);
  return () => {
    set?.delete(listener);
  };
}

export function peekChatImageState(remoteUri: string): DownloadState | null {
  return memory.get(cacheKeyFor(remoteUri)) ?? null;
}

/** Local file URI if this media is already on disk / in the memory map. */
export function peekChatMediaLocalUri(remoteUri: string): string | null {
  const snap = peekChatImageState(remoteUri);
  if (snap?.status === 'ready' && snap.uri && snap.uri !== remoteUri) {
    return snap.uri;
  }
  return null;
}

async function fs() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('expo-file-system') as typeof import('expo-file-system');
}

function pathsFor(remoteUri: string, cacheDir: string) {
  const key = cacheKeyFor(remoteUri);
  return {
    key,
    file: `${cacheDir}chat-img-${key}`,
    resume: `${cacheDir}chat-img-${key}.resume`,
  };
}

export async function cancelChatImageDownload(remoteUri: string): Promise<void> {
  const FileSystem = await fs();
  const cacheDir = FileSystem.cacheDirectory;
  if (!cacheDir) return;
  const { key, resume } = pathsFor(remoteUri, cacheDir);
  const current = memory.get(key);
  memory.set(key, {
    uri: current?.uri ?? remoteUri,
    progress: current?.progress ?? 0,
    status: 'cancelled',
    resumeData: current?.resumeData,
  });
  const download = active.get(key);
  if (!download) return;
  try {
    await download.pauseAsync();
    const snap = await download.savable();
    if (snap?.resumeData) {
      await FileSystem.writeAsStringAsync(resume, snap.resumeData);
      memory.set(key, {
        uri: current?.uri ?? remoteUri,
        progress: current?.progress ?? 0,
        status: 'cancelled',
        resumeData: snap.resumeData,
      });
    }
  } catch {
    /* pause is best-effort; the next tap still resumes from disk */
  }
}

/**
 * Download a chat image to disk, resuming a previous partial transfer when
 * one exists. Returns a file:// URI on native, or the original remote URI
 * on web / if the filesystem is unavailable.
 */
export async function ensureChatImageDownloaded(
  remoteUri: string,
): Promise<string> {
  if (
    Platform.OS === 'web' ||
    /^(file|content|ph|assets-library|data|blob):/i.test(remoteUri)
  ) {
    return remoteUri;
  }

  const FileSystem = await fs();
  const cacheDir = FileSystem.cacheDirectory;
  if (!cacheDir) return remoteUri;
  const { key, file, resume } = pathsFor(remoteUri, cacheDir);

  const existing = await FileSystem.getInfoAsync(file);
  if (existing.exists && (existing.size ?? 0) > 0) {
    memory.set(key, { uri: file, progress: 1, status: 'ready' });
    emit(key, 1);
    return file;
  }

  const running = inflight.get(key);
  if (running) return running;

  const task = (async () => {
    memory.set(key, {
      uri: remoteUri,
      progress: memory.get(key)?.progress ?? 0,
      status: 'downloading',
    });

    let resumeData: string | undefined;
    try {
      const saved = await FileSystem.getInfoAsync(resume);
      if (saved.exists) {
        resumeData = await FileSystem.readAsStringAsync(resume);
      }
    } catch {
      resumeData = undefined;
    }

    const download = FileSystem.createDownloadResumable(
      remoteUri,
      file,
      {},
      (p) => {
        const total = p.totalBytesExpectedToWrite || 0;
        const progress =
          total > 0 ? Math.min(1, p.totalBytesWritten / total) : 0;
        const prev = memory.get(key);
        memory.set(key, {
          uri: remoteUri,
          progress,
          status: prev?.status === 'cancelled' ? 'cancelled' : 'downloading',
          resumeData: prev?.resumeData,
        });
        emit(key, progress);
      },
      resumeData,
    );
    active.set(key, download);

    try {
      const result = resumeData
        ? await download.resumeAsync()
        : await download.downloadAsync();
      if (memory.get(key)?.status === 'cancelled') {
        try {
          const snap = await download.savable();
          if (snap?.resumeData) {
            await FileSystem.writeAsStringAsync(resume, snap.resumeData);
            memory.set(key, {
              uri: remoteUri,
              progress: memory.get(key)?.progress ?? 0,
              status: 'cancelled',
              resumeData: snap.resumeData,
            });
          }
        } catch {
          /* keep whatever bytes already landed on disk */
        }
        throw new Error('cancelled');
      }
      if (!result?.uri) throw new Error('empty download');
      await FileSystem.deleteAsync(resume, { idempotent: true }).catch(
        () => undefined,
      );
      memory.set(key, { uri: result.uri, progress: 1, status: 'ready' });
      emit(key, 1);
      return result.uri;
    } catch (err) {
      try {
        const snap = await download.savable();
        if (snap?.resumeData) {
          await FileSystem.writeAsStringAsync(resume, snap.resumeData);
        }
      } catch {
        /* resume snapshot is best-effort */
      }
      const cancelled = memory.get(key)?.status === 'cancelled';
      memory.set(key, {
        uri: remoteUri,
        progress: memory.get(key)?.progress ?? 0,
        status: cancelled ? 'cancelled' : 'failed',
        resumeData: memory.get(key)?.resumeData,
      });
      throw err;
    } finally {
      inflight.delete(key);
      active.delete(key);
    }
  })();

  inflight.set(key, task);
  return task;
}
