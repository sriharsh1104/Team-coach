import { compareVersions } from './version';

const DEFAULT_RELEASE_API =
  'https://api.github.com/repos/sriharsh1104/Team-coach/releases/tags/mobile-latest';
const CACHE_MS = 5 * 60 * 1000;
const FETCH_TIMEOUT_MS = 4000;

type ReleaseAsset = { name?: string; state?: string };
type ReleaseBody = { body?: string | null; assets?: ReleaseAsset[] };

let cached: { at: number; version: string | null } | null = null;
let inflight: Promise<string | null> | null = null;

/** Test hook: forget the cached GitHub release lookup. */
export function resetPublishedReleaseCache() {
  cached = null;
  inflight = null;
}

/**
 * Version embedded in the published APK, taken from release notes written by
 * android-apk.yml: "Version: 1.0.16". Older notes without that marker are
 * ignored, because those APKs still report version 1.0.0 and would keep
 * prompting after the user installed them.
 */
export function versionFromReleaseNotes(body: string | null | undefined): string | null {
  const match = body?.match(/\bVersion:\s*(\d+(?:\.\d+){0,3})\b/i);
  return match?.[1] ?? null;
}

async function fetchPublishedVersion(): Promise<string | null> {
  const url = process.env.APP_RELEASE_API_URL?.trim() || DEFAULT_RELEASE_API;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'sacred-team-coach-backend',
      },
    });
    if (!res.ok) return null;
    const release = (await res.json()) as ReleaseBody;
    const hasApk = release.assets?.some(
      (asset) => asset.name === 'SacredTeamCoach.apk' && asset.state !== 'starter',
    );
    if (!hasApk) return null;
    return versionFromReleaseNotes(release.body);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function publishedApkVersion(): Promise<string | null> {
  if (process.env.APP_RELEASE_LOOKUP?.trim().toLowerCase() === 'false') return null;
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.version;
  if (inflight) return inflight;

  inflight = fetchPublishedVersion()
    .then((version) => {
      // Keep the previous successful version if GitHub is briefly unavailable.
      if (version || !cached?.version) {
        cached = { at: Date.now(), version };
      } else {
        cached = { at: Date.now(), version: cached.version };
      }
      return cached.version;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function newerVersion(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return compareVersions(a, b) >= 0 ? a : b;
}
