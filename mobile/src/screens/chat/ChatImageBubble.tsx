import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Image } from 'expo-image';
import Svg, { Circle } from 'react-native-svg';
import { AppIcon } from '../../ui/AppIcon';
import {
  cancelChatImageDownload,
  ensureChatImageDownloaded,
  peekChatImageState,
  subscribeChatImageProgress,
} from '../../chat/chatImageDownload';

type Props = {
  remoteUri: string;
  localUri?: boolean;
  style: StyleProp<ViewStyle>;
  recyclingKey: string;
  onOpen: () => void;
  accessibilityLabel: string;
};

const RING = 48;
const STROKE = 4;
const R = (RING - STROKE) / 2;
const CIRC = 2 * Math.PI * R;

/**
 * WhatsApp-style chat photo: a solid placeholder (never an empty hole),
 * a centred progress ring with a cancel cross while bytes arrive, the
 * picture revealed from the centre as the percentage climbs, and a retry
 * that resumes the same download instead of starting over.
 */
export function ChatImageBubble({
  remoteUri,
  localUri,
  style,
  recyclingKey,
  onOpen,
  accessibilityLabel,
}: Props) {
  const cached = peekChatImageState(remoteUri);
  const [uri, setUri] = useState<string | null>(
    localUri || cached?.status === 'ready' ? cached?.uri ?? remoteUri : null,
  );
  const [progress, setProgress] = useState(
    localUri ? 1 : cached?.progress ?? 0,
  );
  const [status, setStatus] = useState<
    'loading' | 'ready' | 'failed' | 'cancelled'
  >(localUri || cached?.status === 'ready' ? 'ready' : 'loading');
  const reveal = useRef(new Animated.Value(localUri ? 1 : 0)).current;

  const start = useCallback(async () => {
    if (localUri) {
      setUri(remoteUri);
      setStatus('ready');
      setProgress(1);
      return;
    }
    setStatus('loading');
    try {
      const file = await ensureChatImageDownloaded(remoteUri);
      setUri(file);
      setProgress(1);
      setStatus('ready');
    } catch {
      const snap = peekChatImageState(remoteUri);
      setStatus(snap?.status === 'cancelled' ? 'cancelled' : 'failed');
    }
  }, [localUri, remoteUri]);

  useEffect(() => {
    const unsub = subscribeChatImageProgress(remoteUri, setProgress);
    void start();
    return unsub;
  }, [remoteUri, start]);

  useEffect(() => {
    Animated.timing(reveal, {
      toValue: status === 'ready' ? 1 : Math.max(0.12, progress),
      duration: 160,
      useNativeDriver: true,
    }).start();
  }, [progress, reveal, status]);

  const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100);
  const dash = CIRC * (1 - Math.max(0, Math.min(1, progress)));
  const showImage = !!uri && (status === 'ready' || progress > 0.02);

  return (
    <Pressable
      onPress={() => {
        if (status === 'ready') onOpen();
        else void start();
      }}
      accessibilityLabel={
        status === 'failed' || status === 'cancelled'
          ? 'Download failed, tap to resume'
          : status === 'ready'
            ? accessibilityLabel
            : `Downloading image ${pct} percent`
      }
      style={[style, styles.frame]}
    >
      {showImage ? (
        <Animated.View
          style={[
            StyleSheet.absoluteFillObject,
            styles.reveal,
            {
              opacity: reveal,
              transform: [{ scale: reveal }],
            },
          ]}
        >
          <Image
            source={{ uri: uri! }}
            style={StyleSheet.absoluteFillObject}
            contentFit="cover"
            cachePolicy="memory-disk"
            recyclingKey={recyclingKey}
          />
        </Animated.View>
      ) : null}

      {status !== 'ready' ? (
        <View style={styles.overlay} pointerEvents="box-none">
          <View style={styles.ringWrap}>
            <Svg width={RING} height={RING} viewBox={`0 0 ${RING} ${RING}`}>
              <Circle
                cx={RING / 2}
                cy={RING / 2}
                r={R}
                stroke="rgba(255,255,255,0.25)"
                strokeWidth={STROKE}
                fill="rgba(0,0,0,0.45)"
              />
              <Circle
                cx={RING / 2}
                cy={RING / 2}
                r={R}
                stroke="#ffffff"
                strokeWidth={STROKE}
                fill="none"
                strokeLinecap="round"
                strokeDasharray={`${CIRC} ${CIRC}`}
                strokeDashoffset={dash}
                transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
              />
            </Svg>
            <View style={styles.ringCenter}>
              {status === 'loading' ? (
                <Pressable
                  onPress={() => {
                    void cancelChatImageDownload(remoteUri);
                    setStatus('cancelled');
                  }}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel download"
                  style={styles.cancelHit}
                >
                  <AppIcon name="close" size={18} color="#fff" />
                </Pressable>
              ) : (
                <AppIcon name="refresh" size={20} color="#fff" />
              )}
            </View>
          </View>
          <Text style={styles.caption}>
            {status === 'loading' ? `${pct}%` : 'Tap to resume'}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
    backgroundColor: 'rgba(32,34,40,0.95)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  reveal: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringWrap: {
    width: RING,
    height: RING,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringCenter: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelHit: {
    width: RING,
    height: RING,
    alignItems: 'center',
    justifyContent: 'center',
  },
  caption: {
    marginTop: 6,
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
