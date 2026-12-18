import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import * as usersApi from '../api/users';
import { apiErrorMessage } from '../api/apiErrorMessage';
import { Screen } from '../brand/Screen';
import { ChannelAvatar } from './chat/ChannelAvatar';
import { SoftPressable } from '../ui/SoftPressable';
import { SkeletonList } from '../ui/Skeleton';
import { emitToast } from '../ui/toastBus';
import { ThemeColors } from '../theme';
import { useTheme } from '../theme/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { confirmAsync } from '../ui/confirmAsync';

type BlockedRow = {
  id: string;
  name: string;
  avatarUrl: string | null;
  blockedAt: string;
};

/**
 * Settings → Blocked users — peer blocks from DM long-press live here so
 * they can be undone without hunting the old chat.
 */
export function BlockedUsersScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [rows, setRows] = useState<BlockedRow[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await usersApi.listBlockedUsers();
      setRows(data);
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not load blocked users'));
      setRows([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onUnblock = async (row: BlockedRow) => {
    const ok = await confirmAsync(
      'Unblock?',
      `You will be able to message ${row.name} again.`,
      'Unblock',
      'Cancel',
    );
    if (!ok) return;
    setBusyId(row.id);
    try {
      await usersApi.unblockUser(row.id);
      setRows((prev) => (prev ?? []).filter((r) => r.id !== row.id));
      emitToast('Unblocked');
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not unblock'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Screen>
      {rows === null ? (
        <SkeletonList count={4} avatarSize={40} style={{ paddingHorizontal: 16 }} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <Text style={styles.empty}>No blocked users.</Text>
          }
          ListHeaderComponent={
            <Text style={styles.hint}>
              People you blocked from a DM. Unblocking lets both of you message
              again.
            </Text>
          }
          renderItem={({ item }) => (
            <View style={[styles.row, { borderColor: colors.border }]}>
              <ChannelAvatar
                uri={item.avatarUrl}
                size={40}
                fallback={(item.name?.trim()?.[0] ?? '?').toUpperCase()}
                previewable={false}
              />
              <View style={styles.rowBody}>
                <Text style={styles.name} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.meta}>
                  Blocked {new Date(item.blockedAt).toLocaleDateString()}
                </Text>
              </View>
              <SoftPressable
                style={styles.unblockBtn}
                onPress={() => void onUnblock(item)}
                disabled={busyId === item.id}
                pressScale={0.97}
                accessibilityRole="button"
                accessibilityLabel={`Unblock ${item.name}`}
              >
                <Text style={styles.unblockText}>
                  {busyId === item.id ? '…' : 'Unblock'}
                </Text>
              </SoftPressable>
            </View>
          )}
        />
      )}
    </Screen>
  );
}

function makeStyles(c: ThemeColors) {
  return {
    list: { paddingHorizontal: 16, paddingBottom: 32, paddingTop: 8 },
    hint: {
      color: c.textMuted,
      fontSize: 13,
      lineHeight: 18,
      marginBottom: 14,
    },
    empty: {
      textAlign: 'center' as const,
      color: c.textMuted,
      marginTop: 40,
      fontSize: 14,
    },
    row: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 12,
      paddingVertical: 12,
      borderBottomWidth: 1,
    },
    rowBody: { flex: 1, minWidth: 0 },
    name: { color: c.text, fontWeight: '700' as const, fontSize: 15 },
    meta: { color: c.textMuted, fontSize: 12, marginTop: 2 },
    unblockBtn: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
      backgroundColor: c.surface,
    },
    unblockText: { color: c.link, fontWeight: '700' as const, fontSize: 13 },
  };
}
