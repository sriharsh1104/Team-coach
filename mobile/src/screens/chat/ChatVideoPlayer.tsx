import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  LayoutChangeEvent,
  PanResponder,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { ResizeMode, Video, type AVPlaybackStatus } from 'expo-av';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ScreenOrientation from 'expo-screen-orientation';
import { AppIcon } from '../../ui/AppIcon';
import {
  ensureChatImageDownloaded,
  peekChatMediaLocalUri,
} from '../../chat/chatImageDownload';

type Props = {
  uri: string;
  saving: boolean;
  onDownload: () => void;
  onClose: () => void;
};

const SKIP_MS = 10_000;
const HIDE_AFTER_MS = 3500;

function formatTime(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) return '00:00';
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Full-screen VLC-style chat video player with its own controls. */
export function ChatVideoPlayer({ uri, saving, onDownload, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const videoRef = useRef<Video>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seeking = useRef(false);
  const [localUri, setLocalUri] = useState(uri);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [controls, setControls] = useState(true);
  const [landscape, setLandscape] = useState(false);
  const [barWidth, setBarWidth] = useState(1);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setLocalUri(peekChatMediaLocalUri(uri) ?? uri);
    if (/^(file|content|ph|assets-library|data|blob):/i.test(uri)) {
      return;
    }
    void ensureChatImageDownloaded(uri)
      .then((file) => {
        if (!cancelled) setLocalUri(file);
      })
      .catch(() => {
        if (!cancelled) setLocalUri(uri);
      });
    return () => {
      cancelled = true;
    };
  }, [uri]);

  useEffect(() => {
    void ScreenOrientation.lockAsync(
      landscape
        ? ScreenOrientation.OrientationLock.LANDSCAPE
        : ScreenOrientation.OrientationLock.PORTRAIT_UP,
    ).catch(() => undefined);
    return () => {
      void ScreenOrientation.lockAsync(
        ScreenOrientation.OrientationLock.PORTRAIT_UP,
      ).catch(() => undefined);
    };
  }, [landscape]);

  const scheduleHide = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      if (!seeking.current) setControls(false);
    }, HIDE_AFTER_MS);
  }, []);

  useEffect(() => {
    if (controls && playing) scheduleHide();
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [controls, playing, scheduleHide]);

  const onStatus = (status: AVPlaybackStatus) => {
    if (!status.isLoaded) return;
    setReady(true);
    setPlaying(status.isPlaying);
    setDuration(status.durationMillis ?? 0);
    if (!seeking.current) setPosition(status.positionMillis ?? 0);
    if (status.didJustFinish) {
      setPlaying(false);
      setControls(true);
    }
  };

  const togglePlay = async () => {
    const video = videoRef.current;
    if (!video) return;
    if (playing) await video.pauseAsync();
    else {
      if (duration > 0 && position >= duration - 250) {
        await video.setPositionAsync(0);
      }
      await video.playAsync();
    }
    setControls(true);
  };

  const skip = async (delta: number) => {
    const video = videoRef.current;
    if (!video) return;
    const next = Math.max(0, Math.min(duration || 0, position + delta));
    await video.setPositionAsync(next);
    setPosition(next);
    setControls(true);
  };

  const barWidthRef = useRef(1);
  const durationRef = useRef(0);
  barWidthRef.current = barWidth;
  durationRef.current = duration;

  const seekFromX = (x: number) => {
    const width = barWidthRef.current || 1;
    const dur = durationRef.current;
    if (dur <= 0) return;
    const next = Math.max(0, Math.min(dur, (x / width) * dur));
    setPosition(next);
    void videoRef.current?.setPositionAsync(next);
  };

  const seekResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (evt) => {
        seeking.current = true;
        setControls(true);
        seekFromX(evt.nativeEvent.locationX);
      },
      onPanResponderMove: (evt) => {
        seekFromX(evt.nativeEvent.locationX);
      },
      onPanResponderRelease: () => {
        seeking.current = false;
        scheduleHide();
      },
      onPanResponderTerminate: () => {
        seeking.current = false;
      },
    }),
  ).current;

  const progress = duration > 0 ? Math.min(1, position / duration) : 0;

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      <Video
        ref={videoRef}
        source={{ uri: localUri }}
        style={StyleSheet.absoluteFill}
        resizeMode={ResizeMode.CONTAIN}
        shouldPlay
        isLooping={false}
        useNativeControls={false}
        progressUpdateIntervalMillis={250}
        onPlaybackStatusUpdate={onStatus}
        onError={() => setReady(true)}
      />
      {!ready ? (
        <View style={styles.loading} pointerEvents="none">
          <ActivityIndicator color="#fff" size="large" />
        </View>
      ) : null}

      <Pressable
        style={StyleSheet.absoluteFill}
        accessible={false}
        onPress={() => {
          setControls((open) => {
            const next = !open;
            if (next && playing) scheduleHide();
            return next;
          });
        }}
      />

      {controls ? (
        <>
          <View
            style={[
              styles.topBar,
              {
                paddingTop: Math.max(insets.top, 12),
                paddingLeft: Math.max(insets.left, 12),
                paddingRight: Math.max(insets.right, 12),
              },
            ]}
          >
            <Pressable
              style={styles.iconBtn}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close viewer"
            >
              <AppIcon name="close" size={22} color="#fff" />
            </Pressable>
            <Text style={styles.title} numberOfLines={1}>
              Video
            </Text>
            <View style={styles.topActions}>
              <Pressable
                style={styles.iconBtn}
                onPress={() => setLandscape((v) => !v)}
                accessibilityRole="button"
                accessibilityLabel={
                  landscape ? 'Switch To Portrait' : 'Switch To Landscape'
                }
              >
                <AppIcon
                  name={landscape ? 'contract' : 'expand'}
                  size={20}
                  color="#fff"
                />
              </Pressable>
              <Pressable
                style={styles.iconBtn}
                onPress={onDownload}
                accessibilityRole="button"
                accessibilityLabel="Save to gallery"
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <AppIcon name="download-outline" size={22} color="#fff" />
                )}
              </Pressable>
            </View>
          </View>

          <View style={styles.centerRow} pointerEvents="box-none">
            <Pressable
              style={styles.skipBtn}
              onPress={() => void skip(-SKIP_MS)}
              accessibilityRole="button"
              accessibilityLabel="Rewind 10 seconds"
            >
              <AppIcon name="play-back" size={26} color="#fff" />
              <Text style={styles.skipLabel}>10</Text>
            </Pressable>
            <Pressable
              style={styles.playBtn}
              onPress={() => void togglePlay()}
              accessibilityRole="button"
              accessibilityLabel={playing ? 'Pause video' : 'Play video'}
            >
              <AppIcon
                name={playing ? 'pause' : 'play'}
                size={34}
                color="#fff"
              />
            </Pressable>
            <Pressable
              style={styles.skipBtn}
              onPress={() => void skip(SKIP_MS)}
              accessibilityRole="button"
              accessibilityLabel="Forward 10 seconds"
            >
              <AppIcon name="play-forward" size={26} color="#fff" />
              <Text style={styles.skipLabel}>10</Text>
            </Pressable>
          </View>

          <View
            style={[
              styles.bottomBar,
              {
                paddingBottom: Math.max(insets.bottom, 14),
                paddingLeft: Math.max(insets.left, 16),
                paddingRight: Math.max(insets.right, 16),
              },
            ]}
          >
            <Text style={styles.time}>{formatTime(position)}</Text>
            <View
              style={styles.seekHit}
              onLayout={(e: LayoutChangeEvent) =>
                setBarWidth(e.nativeEvent.layout.width)
              }
              {...seekResponder.panHandlers}
              accessibilityRole="adjustable"
              accessibilityLabel="Seek video"
            >
              <View style={styles.seekTrack}>
                <View style={[styles.seekFill, { width: `${progress * 100}%` }]} />
                <View
                  style={[styles.seekThumb, { left: `${progress * 100}%` }]}
                />
              </View>
            </View>
            <Text style={styles.time}>{formatTime(duration)}</Text>
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  loading: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingBottom: 12,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  title: {
    flex: 1,
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerRow: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 36,
  },
  skipBtn: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipLabel: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '700',
    marginTop: -2,
  },
  playBtn: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 3,
  },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 14,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  time: {
    color: '#fff',
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    minWidth: 44,
    textAlign: 'center',
  },
  seekHit: {
    flex: 1,
    height: 44,
    justifyContent: 'center',
  },
  seekTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.28)',
    overflow: 'visible',
  },
  seekFill: {
    height: 4,
    borderRadius: 2,
    backgroundColor: '#f2f3f5',
  },
  seekThumb: {
    position: 'absolute',
    top: -6,
    marginLeft: -8,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#fff',
  },
});
