import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../../ui/AppIcon';
import { haptic } from '../../ui/haptics';
import { emitToast } from '../../ui/toastBus';
import { ChannelAvatar } from '../chat/ChannelAvatar';
import { AudioOutputPicker } from './AudioOutputPicker';
import { useCallDuration } from '../../voice/callDuration';
import {
  endDirectCallSession,
  getDirectCallSession,
  isIncomingDirectCall,
  markDirectCallActive,
  shouldAutoJoinDirectCall,
  subscribeDirectCallSession,
} from '../../voice/directCallSession';
import { isDirectCallVideo } from '../../voice/directCallIntent';
import type { VoiceChannelController } from '../../voice/types';

const RING_TIMEOUT_MS = 45_000;

type Peer = { id: string; name: string; avatarUrl?: string | null };

/**
 * WhatsApp-style 1-on-1 voice call: big avatar, Calling / Ringing / timer,
 * and a bottom row of speaker · mute · video · end. No Discord lobby.
 */
export function DirectCallScreen({
  voice,
  peer,
  onHangup,
}: {
  voice: VoiceChannelController;
  peer: Peer;
  onHangup: () => void;
}) {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const session = getDirectCallSession();
  const avatarUrl =
    peer.avatarUrl ??
    session.peer?.avatarUrl ??
    voice.participants.find((p) => p.id === peer.id)?.avatarUrl ??
    null;
  const remoteJoined = voice.participants.some((p) => p.id === peer.id);
  const duration = useCallDuration(
    voice.connectedAt,
    voice.status === 'connected' && remoteJoined,
  );

  useEffect(() => {
    navigation.setOptions({ headerShown: false });
    return () => navigation.setOptions({ headerShown: true });
  }, [navigation]);

  const statusLabel = useMemo(() => {
    if (voice.status === 'error') return voice.errorMessage || 'Call Failed';
    if (voice.status === 'connecting' || voice.status === 'idle') return 'Calling…';
    if (voice.status === 'connected' && !remoteJoined) return 'Ringing…';
    if (duration) return duration;
    return 'Connected';
  }, [voice.status, voice.errorMessage, remoteJoined, duration]);

  return (
    <View style={[styles.root, { paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 16) }]}>
      <StatusBar barStyle="light-content" />
      <View style={styles.topBar}>
        <Pressable
          onPress={() => {
            if (navigation.canGoBack()) navigation.goBack();
          }}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Minimize call"
          style={styles.iconHit}
        >
          <AppIcon name="chevron-back" size={26} color="#fff" />
        </Pressable>
        <Text style={styles.topHint}>
          {session.peer?.video || isDirectCallVideo() ? 'Video Call' : 'Voice Call'}
        </Text>
        <View style={styles.iconHit} />
      </View>

      <View style={styles.hero}>
        <View style={styles.avatarRing}>
          <ChannelAvatar
            uri={avatarUrl}
            size={128}
            fallback={(peer.name[0] ?? '?').toUpperCase()}
            previewable={false}
          />
        </View>
        <Text style={styles.name} numberOfLines={1}>
          {peer.name}
        </Text>
        <Text style={styles.status}>{statusLabel}</Text>
        {voice.status === 'connecting' ? (
          <ActivityIndicator color="#fff" style={{ marginTop: 16 }} />
        ) : null}
        {voice.status === 'error' ? (
          <Pressable
            style={styles.retryBtn}
            onPress={() => {
              haptic('light');
              void voice.join();
            }}
            accessibilityRole="button"
            accessibilityLabel="Try call again"
          >
            <Text style={styles.retryText}>Try Again</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.controls}>
        <AudioOutputPicker
          enabled={voice.status === 'connected'}
          style={StyleSheet.flatten(styles.ctrlBtn)}
        />
        <Pressable
          style={[styles.ctrlBtn, voice.isMuted && styles.ctrlBtnDanger]}
          onPress={() => {
            haptic('light');
            voice.toggleMute();
          }}
          accessibilityRole="button"
          accessibilityLabel={voice.isMuted ? 'Unmute mic' : 'Mute mic'}
        >
          <AppIcon name={voice.isMuted ? 'mic-off' : 'mic'} size={24} color="#fff" />
        </Pressable>
        <Pressable
          style={[styles.ctrlBtn, voice.isCameraOn && styles.ctrlBtnActive]}
          onPress={() => {
            haptic('light');
            voice.toggleCamera();
          }}
          accessibilityRole="button"
          accessibilityLabel={voice.isCameraOn ? 'Turn off video' : 'Turn on video'}
        >
          <AppIcon name="videocam-outline" size={24} color="#fff" />
        </Pressable>
        <Pressable
          style={[styles.ctrlBtn, styles.endBtn]}
          onPress={() => {
            haptic('medium');
            voice.leave();
            endDirectCallSession();
            onHangup();
          }}
          accessibilityRole="button"
          accessibilityLabel="End call"
        >
          <AppIcon name="phone-down" size={24} color="#fff" />
        </Pressable>
      </View>
    </View>
  );
}

/**
 * Owns 1-on-1 call lifecycle: auto-join, ring timeout, peer hang-up, and
 * switching to the fullscreen video stage once either camera is live.
 */
export function DirectCallHost({
  voice,
  peer,
  onHangup,
  renderVideo,
}: {
  voice: VoiceChannelController;
  peer: Peer;
  onHangup: () => void;
  renderVideo: () => React.ReactNode;
}) {
  const joinRef = useRef(voice.join);
  joinRef.current = voice.join;
  const leaveRef = useRef(voice.leave);
  leaveRef.current = voice.leave;
  const hangupRef = useRef(onHangup);
  hangupRef.current = onHangup;
  const sawLiveRef = useRef(false);
  const peerSeenRef = useRef(false);
  const cameraStartedRef = useRef(false);
  const [ringExpired, setRingExpired] = useState(false);
  const [sessionTick, setSessionTick] = useState(0);

  useEffect(
    () => subscribeDirectCallSession(() => setSessionTick((n) => n + 1)),
    [],
  );

  const remoteJoined = voice.participants.some((p) => p.id === peer.id);
  const cameraLive =
    !!voice.localCamera ||
    !!voice.remoteCamera ||
    (voice.cameraShares?.length ?? 0) > 0;

  useEffect(() => {
    if (!shouldAutoJoinDirectCall(peer.id)) return;
    if (voice.status !== 'idle') return;
    void joinRef.current();
  }, [peer.id, voice.status, sessionTick]);

  useEffect(() => {
    if (voice.status === 'connecting' || voice.status === 'connected') {
      sawLiveRef.current = true;
      markDirectCallActive();
    }
  }, [voice.status]);

  useEffect(() => {
    if (remoteJoined) peerSeenRef.current = true;
  }, [remoteJoined]);

  // Video call: turn the camera on as soon as the room is up.
  useEffect(() => {
    if (!isDirectCallVideo()) return;
    if (voice.status !== 'connected') return;
    if (voice.isCameraOn || cameraStartedRef.current) return;
    cameraStartedRef.current = true;
    voice.toggleCamera();
  }, [voice.status, voice.isCameraOn, voice.toggleCamera]);

  // No answer — stop ringing after the same window the push uses.
  useEffect(() => {
    if (voice.status !== 'connected' || remoteJoined) return;
    if (getDirectCallSession().role === 'incoming') return;
    const id = setTimeout(() => setRingExpired(true), RING_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [voice.status, remoteJoined]);

  useEffect(() => {
    if (!ringExpired) return;
    emitToast('No Answer');
    leaveRef.current();
    endDirectCallSession();
    hangupRef.current();
  }, [ringExpired]);

  // Other person hung up after they had joined.
  useEffect(() => {
    if (!peerSeenRef.current) return;
    if (voice.status !== 'connected') return;
    if (remoteJoined) return;
    emitToast('Call Ended');
    leaveRef.current();
    endDirectCallSession();
    hangupRef.current();
  }, [voice.status, remoteJoined]);

  useEffect(() => {
    if (!sawLiveRef.current) return;
    if (voice.status !== 'idle') return;
    endDirectCallSession();
    hangupRef.current();
  }, [voice.status]);

  // Incoming ring is owned by the full-screen Accept / Decline overlay.
  if (isIncomingDirectCall(peer.id)) return null;

  if (voice.status === 'connected' && cameraLive) {
    return <>{renderVideo()}</>;
  }

  return <DirectCallScreen voice={voice} peer={peer} onHangup={onHangup} />;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0b141a',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  iconHit: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topHint: {
    flex: 1,
    textAlign: 'center',
    color: 'rgba(255,255,255,0.7)',
    fontSize: 13,
    fontWeight: '600',
  },
  hero: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  avatarRing: {
    width: 140,
    height: 140,
    borderRadius: 70,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.06)',
    marginBottom: 20,
  },
  name: {
    color: '#fff',
    fontSize: 28,
    fontWeight: '700',
    maxWidth: '100%',
  },
  status: {
    marginTop: 8,
    color: 'rgba(255,255,255,0.72)',
    fontSize: 16,
  },
  retryBtn: {
    marginTop: 18,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  retryText: {
    color: '#fff',
    fontWeight: '700',
  },
  controls: {
    flexDirection: 'row',
    justifyContent: 'space-evenly',
    alignItems: 'center',
    marginHorizontal: 16,
    marginBottom: 12,
    paddingVertical: 14,
    paddingHorizontal: 8,
    borderRadius: 32,
    backgroundColor: 'rgba(18,18,18,0.88)',
  },
  ctrlBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctrlBtnDanger: {
    backgroundColor: 'rgba(239,68,68,0.35)',
  },
  ctrlBtnActive: {
    backgroundColor: 'rgba(34,197,94,0.35)',
  },
  endBtn: {
    backgroundColor: '#dc2626',
  },
});
