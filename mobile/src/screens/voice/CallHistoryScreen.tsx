import React, { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { navigationRef } from '../../navigation/navigationRef';
import * as voiceApi from '../../api/voice';
import type { DirectCallHistoryItem } from '../../api/voice';
import { Screen } from '../../brand/Screen';
import { ChannelAvatar } from '../chat/ChannelAvatar';
import { AppIcon } from '../../ui/AppIcon';
import { SkeletonList } from '../../ui/Skeleton';
import { haptic } from '../../ui/haptics';
import { useTheme } from '../../theme/ThemeContext';
import { useDateTimeFormat } from '../../datetime/DateTimeFormatContext';
import { beginOutgoingDirectCall } from '../../voice/directCallSession';

function statusLabel(item: DirectCallHistoryItem): string {
  if (item.status === 'missed') return item.outgoing ? 'No Answer' : 'Missed Call';
  if (item.status === 'declined') return item.outgoing ? 'Declined' : 'Declined';
  if (item.status === 'cancelled') return 'Cancelled';
  if (item.status === 'ringing') return 'Calling…';
  if (item.durationSec > 0) {
    const m = Math.floor(item.durationSec / 60);
    const s = item.durationSec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }
  return item.outgoing ? 'Outgoing' : 'Incoming';
}

/** WhatsApp-style 1-on-1 call log: missed, incoming, outgoing, duration. */
export function CallHistoryScreen() {
  const { colors } = useTheme();
  const { formatDateTime } = useDateTimeFormat();
  const [rows, setRows] = useState<DirectCallHistoryItem[] | null>(null);

  const load = useCallback(async () => {
    setRows(await voiceApi.getDirectCallHistory());
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const callBack = (item: DirectCallHistoryItem, video: boolean) => {
    haptic('light');
    beginOutgoingDirectCall({
      id: item.peerId,
      name: item.peerName,
      avatarUrl: item.peerAvatarUrl,
      video,
    });
    if (!navigationRef.isReady()) return;
    try {
      navigationRef.navigate('DirectVoice', {
        peerId: item.peerId,
        peerName: item.peerName,
        peerAvatarUrl: item.peerAvatarUrl,
        video,
      });
    } catch {
      // Navigator not ready — the outgoing session still rings from the host.
    }
  };

  if (!rows) {
    return (
      <Screen>
        <View style={styles.pad}>
          <SkeletonList count={6} avatarSize={40} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <FlatList
        data={rows}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <Text style={[styles.empty, { color: colors.textMuted }]}>
            No calls yet. Start a 1-on-1 call from a DM.
          </Text>
        }
        renderItem={({ item }) => {
          const missed = item.status === 'missed' && !item.outgoing;
          return (
            <View style={[styles.row, { borderColor: colors.border }]}>
              <ChannelAvatar
                uri={item.peerAvatarUrl}
                size={42}
                fallback={(item.peerName[0] ?? '?').toUpperCase()}
                previewable={false}
              />
              <View style={styles.meta}>
                <Text
                  style={[styles.name, { color: missed ? colors.danger : colors.text }]}
                  numberOfLines={1}
                >
                  {item.peerName}
                </Text>
                <Text style={[styles.sub, { color: colors.textMuted }]} numberOfLines={1}>
                  {item.video ? 'Video' : 'Voice'}
                  {' · '}
                  {item.outgoing ? 'Outgoing' : 'Incoming'}
                  {' · '}
                  {statusLabel(item)}
                </Text>
                <Text style={[styles.sub, { color: colors.textDim }]}>
                  {formatDateTime(item.startedAt)}
                </Text>
              </View>
              <Pressable
                style={styles.callBtn}
                onPress={() => callBack(item, false)}
                accessibilityRole="button"
                accessibilityLabel={`Call ${item.peerName}`}
              >
                <AppIcon name="phone" size={18} color="#0a0a0c" />
              </Pressable>
              <Pressable
                style={[styles.callBtn, styles.videoBtn]}
                onPress={() => callBack(item, true)}
                accessibilityRole="button"
                accessibilityLabel={`Video Call ${item.peerName}`}
              >
                <AppIcon name="videocam-outline" size={18} color="#0a0a0c" />
              </Pressable>
            </View>
          );
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 16 },
  list: { padding: 16, paddingBottom: 32, flexGrow: 1 },
  empty: { textAlign: 'center', marginTop: 48, fontSize: 14, lineHeight: 20 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
  },
  meta: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: '700' },
  sub: { fontSize: 12, marginTop: 2 },
  callBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#22c55e',
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoBtn: { backgroundColor: '#c9ccd1' },
});
