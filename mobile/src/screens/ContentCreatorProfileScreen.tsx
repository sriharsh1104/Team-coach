import React, { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as ccApi from '../api/contentCreators';
import { ContentCreatorProfile } from '../api/contentCreators';
import { gameLabel } from '../api/profileGames';
import { Screen } from '../brand/Screen';
import { ChannelAvatar } from './chat/ChannelAvatar';
import { MainStackParamList } from '../navigation/types';
import { ThemeColors } from '../theme';
import { useTheme } from '../theme/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { SkeletonList } from '../ui/Skeleton';
import { emitToast } from '../ui/toastBus';
import { apiErrorMessage } from '../api/apiErrorMessage';

type Props = NativeStackScreenProps<MainStackParamList, 'ContentCreatorProfile'>;

function initials(name: string): string {
  return (name.trim()[0] ?? '?').toUpperCase();
}

function fmtMinutes(mins: number): string {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function fmtDuration(sec: number | null): string {
  if (sec == null) return 'Still live';
  return fmtMinutes(Math.round(sec / 60));
}

/** Stats + full live-session history for one content creator — see org.service.ts liveStatsFor. */
export function ContentCreatorProfileScreen({ route }: Props) {
  const { userId, name } = route.params;
  const { colors } = useTheme();
  const styles = useThemedStyles(profileStyles);
  const [profile, setProfile] = useState<ContentCreatorProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setProfile(await ccApi.getContentCreatorProfile(userId));
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not load content creator profile'));
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load().finally(() => setLoading(false));
    }, [load]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  if (loading) {
    return (
      <Screen>
        <View style={{ padding: 16 }}>
          <SkeletonList count={4} avatarSize={0} />
        </View>
      </Screen>
    );
  }

  const stats = profile?.stats;
  const games = profile?.games ?? [];

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ padding: 16 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.chrome} />}
      >
        <View style={styles.header}>
          <ChannelAvatar
            uri={profile?.avatarUrl ?? null}
            size={56}
            fallback={initials(profile?.name ?? name)}
            previewable={false}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.name}>{profile?.name ?? name}</Text>
            <Text style={styles.sub} numberOfLines={1}>
              {games.length ? games.map(gameLabel).join(' · ') : 'Content creator — all games'}
            </Text>
          </View>
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statCard}>
            <Text style={styles.statValue}>{stats?.totalSessions ?? 0}</Text>
            <Text style={styles.statLabel}>Times live</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statValue}>{fmtMinutes(stats?.totalMinutes ?? 0)}</Text>
            <Text style={styles.statLabel}>Total live time</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statValue}>{fmtMinutes(stats?.avgMinutesPerDay ?? 0)}</Text>
            <Text style={styles.statLabel}>Avg / active day</Text>
          </View>
        </View>

        <Text style={styles.section}>Live history</Text>
        {!profile?.history.length ? (
          <Text style={styles.empty}>No live sessions recorded yet.</Text>
        ) : (
          profile.history.map((h) => (
            <View key={h.id} style={styles.historyRow}>
              <Text style={styles.historyDate}>{fmtDate(h.startedAt)}</Text>
              <Text style={styles.historyDuration}>{fmtDuration(h.durationSec)}</Text>
            </View>
          ))
        )}
      </ScrollView>
    </Screen>
  );
}

function profileStyles(c: ThemeColors) {
  return {
    header: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 12,
      marginBottom: 20,
    },
    name: { color: c.text, fontSize: 18, fontWeight: '800' as const },
    sub: { color: c.textMuted, fontSize: 13, marginTop: 2 },
    statsRow: {
      flexDirection: 'row' as const,
      gap: 10,
      marginBottom: 24,
    },
    statCard: {
      flex: 1,
      backgroundColor: c.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      paddingVertical: 14,
      alignItems: 'center' as const,
    },
    statValue: { color: c.text, fontSize: 18, fontWeight: '800' as const },
    statLabel: {
      color: c.textDim,
      fontSize: 10,
      marginTop: 4,
      textTransform: 'uppercase' as const,
      textAlign: 'center' as const,
    },
    section: {
      color: c.textMuted,
      fontSize: 12,
      fontWeight: '700' as const,
      textTransform: 'uppercase' as const,
      letterSpacing: 0.6,
      marginBottom: 10,
    },
    historyRow: {
      flexDirection: 'row' as const,
      justifyContent: 'space-between' as const,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    historyDate: { color: c.text, fontSize: 14 },
    historyDuration: { color: c.textMuted, fontSize: 14, fontWeight: '700' as const },
    empty: { color: c.textMuted, fontSize: 13, textAlign: 'center' as const, paddingVertical: 20 },
  };
}
