import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemeColors } from '../theme';
import { useThemedStyles } from '../theme/useThemedStyles';
import { useTheme } from '../theme/ThemeContext';
import { opaqueDialogColor } from '../ui/dialogSurface';
import { emitToast } from '../ui/toastBus';
import {
  checkForUpdate,
  currentAppVersion,
  downloadUpdate,
  getCachedUpdate,
  installDownloadedApk,
  isNativeUpdateDownloadRunning,
  UpdateInfo,
} from './appUpdate';

/** Re-check when the app returns to the foreground, but not more often than this. */
const RECHECK_MS = 15 * 60 * 1000;

type PromptMode = 'offer' | 'downloading' | 'ready';

/**
 * "Update Available" popup for APK-shared builds. Checked on launch and
 * whenever the app comes back to the foreground.
 *
 * Download Later postpones the offer. Update Now fetches the APK; Continue
 * in Background lets the user keep using the app, switch to another app, or
 * lock the phone while that download keeps running. After the file is ready,
 * Install Now opens the installer and Install Later leaves a banner until
 * the user is ready.
 */
export function AppUpdatePrompt() {
  const styles = useThemedStyles(promptStyles);
  const { themeId, colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [downloadedUri, setDownloadedUri] = useState<string | null>(null);
  const [backgrounded, setBackgrounded] = useState(false);
  const [installLater, setInstallLater] = useState(false);
  const lastCheck = useRef(0);
  const backgroundedRef = useRef(false);
  backgroundedRef.current = backgrounded;
  const downloading = progress !== null && !downloadedUri;
  const installing = progress !== null && !!downloadedUri;
  const downloadingRef = useRef(false);
  downloadingRef.current = downloading;
  const wantDownloadRef = useRef(false);
  const infoRef = useRef(info);
  infoRef.current = info;

  const applyOffer = useCallback(async (next: UpdateInfo) => {
    setInfo(next);
    const cached = await getCachedUpdate(next.latestVersion, next.apkUrl);
    if (cached) {
      setDownloadedUri(cached);
      setInstallLater(false);
      setBackgrounded(false);
    }
  }, []);

  const resumeDownload = useCallback(async (next: UpdateInfo) => {
    if (!next.apkUrl || !next.latestVersion) return;
    if (downloadingRef.current) return;
    const nativeRunning = isNativeUpdateDownloadRunning(next.apkUrl);
    if (!nativeRunning && !wantDownloadRef.current) return;
    setInstallLater(false);
    setBackgrounded(true);
    setProgress((current) => current ?? 0);
    wantDownloadRef.current = true;
    const result = await downloadUpdate(next.apkUrl, next.latestVersion, setProgress);
    if (!result.ok) {
      wantDownloadRef.current = false;
      setProgress(null);
      emitToast('Could not download the update. Check your internet and try again.');
      return;
    }
    wantDownloadRef.current = false;
    setDownloadedUri(result.uri);
    setProgress(null);
  }, []);

  const check = useCallback(async () => {
    lastCheck.current = Date.now();
    const next = await checkForUpdate();
    if (next) {
      await applyOffer(next);
      await resumeDownload(next);
    }
  }, [applyOffer, resumeDownload]);

  useEffect(() => {
    void check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        // Leaving the app mid-download: keep the transfer going and show
        // the status-bar notification instead of the blocking dialog.
        if (downloadingRef.current) setBackgrounded(true);
        return;
      }
      if (Date.now() - lastCheck.current > RECHECK_MS) {
        void check();
        return;
      }
      // Coming back from another app or a locked screen: pick up a download
      // that finished (or is still running) while JS was paused.
      void (async () => {
        const next = infoRef.current ?? (await checkForUpdate());
        if (!next) return;
        await applyOffer(next);
        await resumeDownload(next);
      })();
    });
    return () => sub.remove();
  }, [check, applyOffer, resumeDownload]);

  const startDownload = async (thenInstall: boolean) => {
    if (!info?.apkUrl || !info.latestVersion || downloading || installing) return;
    setBackgrounded(false);
    setInstallLater(false);
    setProgress(0);
    wantDownloadRef.current = true;
    const result = await downloadUpdate(info.apkUrl, info.latestVersion, setProgress);
    if (!result.ok) {
      wantDownloadRef.current = false;
      setProgress(null);
      emitToast('Could not download the update. Check your internet and try again.');
      return;
    }
    wantDownloadRef.current = false;
    setDownloadedUri(result.uri);
    const appState = AppState.currentState;
    const appAway = appState === 'background' || appState === 'inactive';
    if (thenInstall && !appAway && !backgroundedRef.current) {
      await runInstall(result.uri);
      return;
    }
    setProgress(null);
    setBackgrounded(false);
  };

  const runInstall = async (uri: string) => {
    setProgress(1);
    const result = await installDownloadedApk(uri);
    setProgress(null);
    if (result === 'failed') {
      emitToast('Could not install the update. Check your internet and tap Install Now again.');
    } else if (result === 'permission-required') {
      emitToast('Allow installs from this app, then come back and tap Install Now again.');
    }
  };

  const postponed = !!info && !info.forced && dismissedVersion === info.latestVersion;
  const offerOpen = !!info && !postponed;
  const mode: PromptMode | null = !offerOpen
    ? null
    : downloadedUri
      ? 'ready'
      : downloading
        ? 'downloading'
        : 'offer';

  const modalVisible =
    !!mode &&
    !(mode === 'downloading' && backgrounded && !info?.forced) &&
    !(mode === 'ready' && installLater && !info?.forced);

  const bannerVisible =
    !!info &&
    !modalVisible &&
    ((downloading && backgrounded) || (!!downloadedUri && (installLater || postponed)));

  if (!info || (!modalVisible && !bannerVisible)) return null;

  const cardColor = opaqueDialogColor(themeId);

  return (
    <>
      {bannerVisible ? (
        <Pressable
          onPress={() => {
            setDismissedVersion(null);
            setBackgrounded(false);
            setInstallLater(false);
          }}
          style={[
            styles.banner,
            {
              paddingTop: insets.top + 10,
              backgroundColor: cardColor,
              borderBottomColor: colors.glassBorder,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel={downloadedUri ? 'Update Ready' : 'Downloading Update'}
        >
          <Text style={styles.bannerTitle}>
            {downloadedUri ? 'Update Ready' : 'Downloading Update'}
          </Text>
          <Text style={styles.bannerText}>
            {downloadedUri
              ? `Version ${info.latestVersion} is ready to install.`
              : `Downloading ${Math.round((progress ?? 0) * 100)}% — tap to open.`}
          </Text>
        </Pressable>
      ) : null}

      {modalVisible ? (
      <Modal
        visible
        transparent
        animationType="fade"
        onRequestClose={() => undefined}
        statusBarTranslucent
      >
        <View style={styles.backdrop}>
          <View
            collapsable={false}
            testID="update-dialog"
            style={[
              styles.card,
              {
                backgroundColor: cardColor,
                borderColor: colors.border,
              },
            ]}
            accessibilityViewIsModal
          >
            {mode === 'ready' ? (
              <>
                <Text style={styles.title}>Update Ready</Text>
                <Text style={styles.version}>
                  Version {info.latestVersion} is downloaded (you have {currentAppVersion()}).
                </Text>
                {info.notes ? <Text style={styles.notes}>{info.notes}</Text> : null}
                {installing ? (
                  <View style={styles.progressWrap}>
                    <ActivityIndicator />
                    <Text style={styles.progressText}>Opening installer…</Text>
                  </View>
                ) : (
                  <>
                    <Pressable
                      style={styles.primary}
                      onPress={() => downloadedUri && void runInstall(downloadedUri)}
                      accessibilityRole="button"
                      accessibilityLabel="Install Now"
                    >
                      <Text style={styles.primaryText}>Install Now</Text>
                    </Pressable>
                    {!info.forced && (
                      <Pressable
                        style={styles.secondary}
                        onPress={() => setInstallLater(true)}
                        accessibilityRole="button"
                        accessibilityLabel="Install Later"
                      >
                        <Text style={styles.secondaryText}>Install Later</Text>
                      </Pressable>
                    )}
                  </>
                )}
              </>
            ) : mode === 'downloading' ? (
              <>
                <Text style={styles.title}>Downloading Update</Text>
                <Text style={styles.version}>
                  Version {info.latestVersion} is downloading. You can switch apps or lock the phone.
                </Text>
                <View style={styles.progressWrap}>
                  <ActivityIndicator />
                  <Text style={styles.progressText}>
                    Downloading {Math.round((progress ?? 0) * 100)}%
                  </Text>
                </View>
                {!info.forced && (
                  <Pressable
                    style={styles.secondary}
                    onPress={() => setBackgrounded(true)}
                    accessibilityRole="button"
                    accessibilityLabel="Continue in Background"
                  >
                    <Text style={styles.secondaryText}>Continue in Background</Text>
                  </Pressable>
                )}
              </>
            ) : (
              <>
                <Text style={styles.title}>Update Available</Text>
                <Text style={styles.version}>
                  Version {info.latestVersion} is ready (you have {currentAppVersion()}).
                </Text>
                {info.notes ? <Text style={styles.notes}>{info.notes}</Text> : null}
                {info.forced ? (
                  <Text style={styles.forced}>This update is required to keep using the app.</Text>
                ) : null}
                <Pressable
                  style={styles.primary}
                  onPress={() => void startDownload(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Update now"
                >
                  <Text style={styles.primaryText}>Update now</Text>
                </Pressable>
                {!info.forced && (
                  <Pressable
                    style={styles.secondary}
                    onPress={() => setDismissedVersion(info.latestVersion)}
                    accessibilityRole="button"
                    accessibilityLabel="Download Later"
                  >
                    <Text style={styles.secondaryText}>Download Later</Text>
                  </Pressable>
                )}
              </>
            )}
            <Text style={styles.hint}>
              If Android asks, allow installs from this app once, then tap Install.
            </Text>
          </View>
        </View>
      </Modal>
      ) : null}
    </>
  );
}

function promptStyles(c: ThemeColors) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.82)',
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
    },
    card: {
      width: '100%',
      maxWidth: 360,
      borderRadius: 16,
      padding: 20,
      gap: 10,
      backgroundColor: '#17191f',
      borderWidth: 1,
      borderColor: c.border,
      overflow: 'hidden',
      elevation: 16,
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: 0.45,
      shadowRadius: 18,
    },
    title: { fontSize: 20, fontWeight: '800', color: c.text },
    version: { fontSize: 14, color: c.textMuted },
    notes: { fontSize: 14, color: c.text },
    forced: { fontSize: 13, color: c.danger, fontWeight: '600' },
    primary: { marginTop: 6, paddingVertical: 14, borderRadius: 12, alignItems: 'center', backgroundColor: '#23a559' },
    primaryText: { color: '#fff', fontWeight: '800', fontSize: 15 },
    secondary: { paddingVertical: 12, alignItems: 'center' },
    secondaryText: { color: c.textMuted, fontWeight: '700' },
    progressWrap: { alignItems: 'center', gap: 8, paddingVertical: 12 },
    progressText: { color: c.text, fontWeight: '600' },
    hint: { fontSize: 11, color: c.textDim, textAlign: 'center' },
    banner: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      zIndex: 40,
      paddingHorizontal: 16,
      paddingBottom: 12,
      borderBottomWidth: 1,
      elevation: 18,
    },
    bannerTitle: { fontSize: 14, fontWeight: '800', color: c.text },
    bannerText: { fontSize: 12, color: c.textMuted, marginTop: 2 },
  });
}
