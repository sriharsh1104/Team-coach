import React, { useCallback, useEffect, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import * as voiceApi from '../../api/voice';
import type { DirectVoicePeer } from '../../api/voice';
import { apiErrorMessage } from '../../api/apiErrorMessage';
import { AppErrorCard, AppErrorState } from '../../ui/AppError';
import { useAuth } from '../../auth/AuthContext';
import { Screen } from '../../brand/Screen';
import { AppIcon } from '../../ui/AppIcon';
import { ButtonLabel } from '../../ui/ButtonLabel';
import { SoftPressable } from '../../ui/SoftPressable';
import { SkeletonList } from '../../ui/Skeleton';
import { haptic } from '../../ui/haptics';
import { useTheme } from '../../theme/ThemeContext';
import type { MainStackParamList } from '../../navigation/types';
import { useSharedStyles } from '../shared';
import { ChannelAvatar } from '../chat/ChannelAvatar';
import { VoiceScreenRoot } from './VoiceChannelScreen';
import { useVoiceContext } from '../../voice/VoiceContext';
import {
  beginOutgoingDirectCall,
  endDirectCallSession,
  getDirectCallSession,
  presentIncomingDirectCall,
  subscribeDirectCallSession,
} from '../../voice/directCallSession';

/**
 * Private 1-on-1 voice between two people in the same guild.
 *
 * Opening a peer starts a WhatsApp-style call: outgoing calls join
 * immediately, incoming calls wait for Accept on the ringing screen.
 */
export function DirectVoiceScreen() {
  const shared = useSharedStyles();
  const { colors } = useTheme();
  const { user } = useAuth();
  const route = useRoute<RouteProp<MainStackParamList, 'DirectVoice'>>();
  const navigation = useNavigation();
  const { controller } = useVoiceContext();
  const routePeerId = route.params?.peerId;
  const routePeerName = route.params?.peerName;
  const routePeerAvatar = route.params?.peerAvatarUrl;
  const routeVideo = !!route.params?.video;

  const [peers, setPeers] = useState<DirectVoicePeer[] | null>(null);
  const [enabled, setEnabled] = useState<boolean>(!!user?.canDirectVoice);
  const [needsGuild, setNeedsGuild] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<DirectVoicePeer | null>(() =>
    routePeerId
      ? {
          id: routePeerId,
          name: routePeerName?.trim() || 'Call',
          avatarUrl: routePeerAvatar ?? null,
        }
      : null,
  );

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await voiceApi.getDirectVoicePeers();
      setEnabled(res.enabled);
      setNeedsGuild(res.needsGuild);
      setPeers(res.peers);
    } catch (err) {
      setPeers([]);
      setError(apiErrorMessage(err, 'Could not load your contacts'));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const liveWithPeer =
    !!routePeerId &&
    controller?.room === 'direct' &&
    (controller.status === 'connected' || controller.status === 'connecting');

  // Route peer: outgoing call from chat, or an incoming ring from a push.
  useEffect(() => {
    if (!routePeerId) return;
    const peer = {
      id: routePeerId,
      name: routePeerName?.trim() || 'Call',
      avatarUrl: routePeerAvatar ?? null,
      video: routeVideo,
    };
    setActive({
      id: peer.id,
      name: peer.name,
      avatarUrl: peer.avatarUrl,
    });
    if (liveWithPeer) return;
    const session = getDirectCallSession();
    if (
      session.peer?.id === routePeerId &&
      (session.role === 'outgoing' ||
        session.role === 'accepted' ||
        session.role === 'active' ||
        session.role === 'incoming')
    ) {
      return;
    }
    // Deep link / notification tap with no local outgoing mark = incoming.
    presentIncomingDirectCall(peer);
  }, [
    routePeerId,
    routePeerName,
    routePeerAvatar,
    routeVideo,
    liveWithPeer,
  ]);

  useEffect(() => {
    navigation.setOptions({ headerShown: !active });
    return () => navigation.setOptions({ headerShown: true });
  }, [active, navigation]);

  const hangup = () => {
    endDirectCallSession();
    if (routePeerId && navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    setActive(null);
  };

  // Decline on the incoming screen drops the ringing session — leave this
  // call route instead of sitting on an empty Calling… screen.
  useEffect(() => {
    return subscribeDirectCallSession(() => {
      const session = getDirectCallSession();
      if (!active) return;
      if (session.role !== 'idle') return;
      if (liveWithPeer) return;
      hangup();
    });
    // hangup closes over the current route; re-bind when the peer changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, liveWithPeer, routePeerId]);

  if (active) {
    return (
      <View style={styles.root}>
        <VoiceScreenRoot
          key={active.id}
          room="direct"
          peer={{ id: active.id, name: active.name }}
          onDirectHangup={hangup}
        />
      </View>
    );
  }

  if (!enabled) {
    return (
      <Screen>
        <AppErrorState
          title="Voice Unavailable"
          message="1-on-1 voice is not enabled for this account."
        />
      </Screen>
    );
  }

  if (!peers) {
    return (
      <Screen>
        <View
          style={[
            shared.container,
            { justifyContent: 'flex-start', paddingTop: 24 },
          ]}
        >
          <SkeletonList count={4} avatarSize={40} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <FlatList
        data={peers}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={[styles.lead, { color: colors.textMuted }]}>
              Private voice between you and one other person in your guild.
              Only people an admin has enabled appear here.
            </Text>
            {error ? (
              <AppErrorCard title="Could Not Load Contacts" message={error} />
            ) : null}
          </View>
        }
        ListEmptyComponent={
          error ? null : (
            <View style={styles.empty}>
              <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                {needsGuild
                  ? 'Join a guild first — 1-on-1 voice only connects two people who are in the same guild.'
                  : 'Nobody else in your guild has 1-on-1 voice yet. It takes two — ask an admin to enable it for the person you want to call.'}
              </Text>
              <SoftPressable
                style={[shared.button, { marginTop: 16 }]}
                onPress={() => void load()}
                pressScale={0.98}
              >
                <ButtonLabel icon="refresh">Refresh</ButtonLabel>
              </SoftPressable>
            </View>
          )
        }
        renderItem={({ item }) => (
          <View style={[styles.row, { borderColor: colors.border }]}>
            <ChannelAvatar
              uri={item.avatarUrl}
              size={40}
              fallback={(item.name[0] ?? '?').toUpperCase()}
              previewable={false}
            />
            <Text
              style={[styles.rowName, { color: colors.text }]}
              numberOfLines={1}
            >
              {item.name}
            </Text>
            <Pressable
              style={styles.callBtn}
              onPress={() => {
                haptic('light');
                beginOutgoingDirectCall({ ...item, video: false });
                setActive(item);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Call ${item.name}`}
            >
              <AppIcon name="phone" size={18} color="#0a0a0c" />
            </Pressable>
            <Pressable
              style={[styles.callBtn, styles.videoBtn]}
              onPress={() => {
                haptic('light');
                beginOutgoingDirectCall({ ...item, video: true });
                setActive(item);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Video Call ${item.name}`}
            >
              <AppIcon name="videocam-outline" size={18} color="#0a0a0c" />
            </Pressable>
          </View>
        )}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  list: { paddingHorizontal: 16, paddingBottom: 32, flexGrow: 1 },
  header: { paddingTop: 8, paddingBottom: 12, gap: 8 },
  lead: { fontSize: 13, lineHeight: 18 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
  },
  rowName: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: '700' },
  callBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#22c55e',
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoBtn: {
    backgroundColor: '#c9ccd1',
  },
  empty: { paddingTop: 40, paddingHorizontal: 8, alignItems: 'center' },
  emptyText: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
});
