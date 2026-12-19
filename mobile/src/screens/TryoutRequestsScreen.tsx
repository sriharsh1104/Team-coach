import React, { useCallback, useState } from 'react';
import {
  Linking,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import * as tryoutsApi from '../api/tryouts';
import type { TryoutApplication } from '../api/tryouts';
import { apiErrorMessage } from '../api/apiErrorMessage';
import { Screen } from '../brand/Screen';
import { useAuth } from '../auth/AuthContext';
import { useTheme } from '../theme/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { SoftPressable } from '../ui/SoftPressable';
import { SkeletonList } from '../ui/Skeleton';
import { emitToast } from '../ui/toastBus';
import { ThemeColors } from '../theme';

const ROLE_LABELS: Record<string, string> = {
  IGL: 'IGL',
  PRIMARY_RUSHER: 'Primary rusher',
  SECONDARY_RUSHER: 'Secondary rusher',
  GRENADIER_SUPPORT: 'Grenadier/support',
  SNIPER: 'Sniper',
};

/** Org owner inbox for public tryout applications. */
export function TryoutRequestsScreen() {
  const { org } = useAuth();
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [rows, setRows] = useState<TryoutApplication[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await tryoutsApi.listTryouts());
      setError(null);
    } catch (err) {
      setError(apiErrorMessage(err, 'Could not load tryout requests'));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (!org?.isOwner) {
    return (
      <Screen>
        <Text style={{ color: colors.textMuted, padding: 20 }}>
          Only the org owner can view tryout requests.
        </Text>
      </Screen>
    );
  }

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load().finally(() => setRefreshing(false));
            }}
            tintColor={colors.link}
          />
        }
      >
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {rows === null && !error ? <SkeletonList count={4} avatar={false} /> : null}
        {rows?.length === 0 ? (
          <Text style={styles.empty}>No tryout requests yet.</Text>
        ) : null}
        {rows?.map((row) => (
          <View
            key={row.id}
            style={[
              styles.card,
              { borderColor: colors.border, opacity: row.status === 'REVIEWED' ? 0.75 : 1 },
            ]}
          >
            <Text style={[styles.ign, { color: colors.text }]}>{row.ign}</Text>
            <Text style={[styles.meta, { color: colors.textMuted }]}>
              {row.realName} · {row.status === 'PENDING' ? 'Pending' : 'Reviewed'}
            </Text>
            <Detail label="Email" value={row.email} onPress={() => Linking.openURL(`mailto:${row.email}`)} />
            <Detail label="Contact" value={row.contact} onPress={() => Linking.openURL(`tel:${row.contact}`)} />
            <Detail label="UID" value={row.uid} />
            <Detail label="Role" value={ROLE_LABELS[row.role] ?? row.role} />
            <Detail
              label="Gameplay clips"
              value={row.clipsUrl}
              onPress={() => Linking.openURL(row.clipsUrl)}
            />
            {row.status === 'PENDING' ? (
              <SoftPressable
                onPress={async () => {
                  setBusyId(row.id);
                  try {
                    const next = await tryoutsApi.markTryoutReviewed(row.id);
                    setRows((prev) =>
                      prev?.map((item) => (item.id === next.id ? next : item)) ?? prev,
                    );
                  } catch (err) {
                    emitToast(apiErrorMessage(err, 'Could not update that request'));
                  } finally {
                    setBusyId(null);
                  }
                }}
                disabled={busyId === row.id}
              >
                <Text style={[styles.action, { color: colors.link }]}>
                  {busyId === row.id ? 'Saving…' : 'Mark reviewed'}
                </Text>
              </SoftPressable>
            ) : null}
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}

function Detail({
  label,
  value,
  onPress,
}: {
  label: string;
  value: string;
  onPress?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ marginTop: 8 }}>
      <Text style={{ color: colors.textDim, fontSize: 11, fontWeight: '700' }}>
        {label}
      </Text>
      {onPress ? (
        <SoftPressable onPress={onPress}>
          <Text style={{ color: colors.link }}>{value}</Text>
        </SoftPressable>
      ) : (
        <Text style={{ color: colors.text }}>{value}</Text>
      )}
    </View>
  );
}

function makeStyles(colors: ThemeColors) {
  return {
    content: { padding: 16, gap: 12, paddingBottom: 40 },
    error: { color: colors.danger, marginBottom: 8 },
    empty: { color: colors.textMuted },
    card: {
      borderWidth: 1,
      borderRadius: 16,
      padding: 14,
      backgroundColor: colors.surface,
    },
    ign: { fontSize: 18, fontWeight: '800' as const },
    meta: { marginTop: 2, marginBottom: 4 },
    action: { marginTop: 12, fontWeight: '700' as const },
  };
}
