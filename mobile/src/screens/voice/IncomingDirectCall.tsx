import React, { useEffect, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  Vibration,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../../ui/AppIcon';
import { haptic } from '../../ui/haptics';
import { ChannelAvatar } from '../chat/ChannelAvatar';
import {
  acceptIncomingDirectCall,
  declineIncomingDirectCall,
  getDirectCallSession,
  presentIncomingDirectCall,
  subscribeDirectCallSession,
} from '../../voice/directCallSession';
import { navigateToVoice } from '../../navigation/navigationRef';
import { unwrapPushData } from '../../notifications/unwrapPushData';
import { useVoiceContext } from '../../voice/VoiceContext';

const RING_MS = 45_000;

function useDirectCallSession() {
  const [session, setSession] = useState(getDirectCallSession);
  useEffect(() => subscribeDirectCallSession(() => setSession(getDirectCallSession())), []);
  return session;
}

function readDirectInvite(data: Record<string, unknown> | undefined) {
  if (!data) return null;
  const room = data.voiceRoom ?? data.room;
  const type = typeof data.type === 'string' ? data.type : '';
  if (room !== 'direct' && type !== 'voice_invite') return null;
  if (room && room !== 'direct') return null;
  const peerId = typeof data.peerId === 'string' ? data.peerId : '';
  if (!peerId) return null;
  return {
    id: peerId,
    name: typeof data.peerName === 'string' ? data.peerName : 'Call',
    video: data.video === '1' || data.video === true,
  };
}

/** Full-screen incoming 1-on-1 call — Accept joins, Decline dismisses. */
export function IncomingDirectCallHost() {
  const session = useDirectCallSession();
  const insets = useSafeAreaInsets();
  const { controller } = useVoiceContext();
  const incoming = session.role === 'incoming' ? session.peer : null;
  const busy =
    controller?.status === 'connected' || controller?.status === 'connecting';

  // Foreground push: ring in-app instead of waiting for a notification tap.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let remove: (() => void) | null = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Notifications = require('expo-notifications') as typeof import('expo-notifications');
      const sub = Notifications.addNotificationReceivedListener((notification) => {
        const data = unwrapPushData(
          notification.request.content.data as Record<string, unknown> | undefined,
        );
        const invite = readDirectInvite(data);
        if (!invite) return;
        if (busy) return;
        presentIncomingDirectCall(invite);
      });
      remove = () => sub.remove();
    } catch {
      // Notifications unavailable — tap / deep link still opens the call.
    }
    return () => remove?.();
  }, [busy]);

  useEffect(() => {
    if (!incoming) return;
    Vibration.vibrate([0, 500, 400, 500, 400], true);
    const timeout = setTimeout(() => {
      declineIncomingDirectCall();
    }, RING_MS);
    return () => {
      Vibration.cancel();
      clearTimeout(timeout);
    };
  }, [incoming]);

  if (!incoming) return null;

  const accept = () => {
    haptic('medium');
    acceptIncomingDirectCall();
    navigateToVoice('direct', {
      peerId: incoming.id,
      peerName: incoming.name,
      peerAvatarUrl: incoming.avatarUrl,
      video: incoming.video,
    });
  };

  const decline = () => {
    haptic('light');
    declineIncomingDirectCall();
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={decline}>
      <View
        style={[
          styles.root,
          { paddingTop: insets.top + 24, paddingBottom: Math.max(insets.bottom, 20) },
        ]}
      >
        <Text style={styles.kicker}>
          {incoming.video ? 'Incoming Video Call' : 'Incoming Voice Call'}
        </Text>
        <View style={styles.hero}>
          <ChannelAvatar
            uri={incoming.avatarUrl}
            size={128}
            fallback={(incoming.name[0] ?? '?').toUpperCase()}
            previewable={false}
          />
          <Text style={styles.name} numberOfLines={1}>
            {incoming.name}
          </Text>
          <Text style={styles.sub}>Sacred Team Coach</Text>
        </View>
        <View style={styles.actions}>
          <View style={styles.actionCol}>
            <Pressable
              style={[styles.round, styles.decline]}
              onPress={decline}
              accessibilityRole="button"
              accessibilityLabel="Decline call"
            >
              <AppIcon name="phone-down" size={28} color="#fff" />
            </Pressable>
            <Text style={styles.actionLabel}>Decline</Text>
          </View>
          <View style={styles.actionCol}>
            <Pressable
              style={[styles.round, styles.accept]}
              onPress={accept}
              accessibilityRole="button"
              accessibilityLabel="Accept call"
            >
              <AppIcon
                name={incoming.video ? 'videocam-outline' : 'phone'}
                size={28}
                color="#fff"
              />
            </Pressable>
            <Text style={styles.actionLabel}>Accept</Text>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0b141a',
    alignItems: 'center',
  },
  kicker: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 14,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
  hero: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 12,
  },
  name: {
    color: '#fff',
    fontSize: 28,
    fontWeight: '700',
    marginTop: 8,
    maxWidth: '100%',
  },
  sub: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 14,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    width: '100%',
    paddingHorizontal: 36,
    paddingBottom: 12,
  },
  actionCol: {
    alignItems: 'center',
    gap: 10,
  },
  round: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  decline: {
    backgroundColor: '#dc2626',
  },
  accept: {
    backgroundColor: '#16a34a',
  },
  actionLabel: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
  },
});
