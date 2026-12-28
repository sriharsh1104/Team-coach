import { Controller, Get, Header, Query } from '@nestjs/common';
import { newerVersion, publishedApkVersion } from './published-release';
import { compareVersions } from './version';

/**
 * Tells the Android APK whether a newer build exists (testing phase: the app
 * is shared as an APK, not through Play Store).
 *
 * The latest version follows the APK published on the mobile-latest GitHub
 * release, whose notes include "Version: 1.0.<build>". APP_LATEST_VERSION is
 * used when it is newer, or when the release does not publish a version.
 *
 *   APP_LATEST_VERSION  optional manual version, e.g. 1.0.3
 *   APP_MIN_VERSION     builds older than this must update (blocks the app)
 *   APP_APK_URL         direct https download link of the newest APK
 *   APP_UPDATE_NOTES    short "what's new" text
 *   APP_RELEASE_LOOKUP  set to false to ignore the GitHub release
 */
@Controller('app')
export class AppUpdateController {
  @Get('update')
  @Header('Cache-Control', 'no-store')
  async check(@Query('version') version?: string) {
    const configured = process.env.APP_LATEST_VERSION?.trim() || null;
    const published = await publishedApkVersion();
    const latest = newerVersion(configured, published);
    const min = process.env.APP_MIN_VERSION?.trim() || null;
    const apkBase = process.env.APP_APK_URL?.trim() || null;
    const notes = process.env.APP_UPDATE_NOTES?.trim() || null;
    const current = (version ?? '').slice(0, 32).trim();

    // Without a download link there is nothing useful to offer.
    const known = !!current && !!latest && !!apkBase;
    const updateAvailable = known && compareVersions(latest!, current) > 0;
    const forced =
      updateAvailable && !!min && compareVersions(min, current) > 0;
    // 1.0.30 and older reuse a leftover APK whenever the download URL stays
    // the same. Stamp the offered version onto the URL so those builds fetch
    // the new file instead of offering Install Now for the previous APK.
    const apkUrl = apkBase && latest ? withApkVersion(apkBase, latest) : apkBase;

    return { updateAvailable, forced, latestVersion: latest, apkUrl, notes };
  }
}

function withApkVersion(apkUrl: string, version: string): string {
  try {
    const url = new URL(apkUrl);
    url.searchParams.set('v', version);
    return url.toString();
  } catch {
    const join = apkUrl.includes('?') ? '&' : '?';
    return `${apkUrl}${join}v=${encodeURIComponent(version)}`;
  }
}
