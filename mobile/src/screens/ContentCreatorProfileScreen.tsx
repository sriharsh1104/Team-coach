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
import { CreatorBadge, EditorBadge, ManagerBadge, OwnerBadge, ProBadge } from '../ui/GameBadge';
import { visibleNameBadges } from '../ui/nameBadges';
import { SkeletonList } from '../ui/Skeleton';
import { emitToast } from '../ui/toastBus';
import { apiErrorMessage } from '../api/apiErrorMessage';
import { LIVE_PLATFORMS, LivePlatform } from '../live/streamKeys';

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

function platformLabel(id: string): string {
  return LIVE_PLATFORMS.find((p) => p.id === id)?.label ?? id;
}

function formatPlatforms(platforms: string[] | undefined): string {
  if (!platforms?.length) return '—';
  return platforms.map(platformLabel).join(' · ');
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

  const stats =
    (typeof ccApi.normalizeCreatorStats === 'function'
      ? ccApi.normalizeCreatorStats(profile?.stats)
      : null) ?? ccApi.emptyCreatorStats();
  const games = profile?.games ?? [];
  const badges = visibleNameBadges({
    isContentCreator: true,
    onRoster: profile?.onRoster,
    isOwner: profile?.isOwner,
    showCreatorBadge: profile?.showCreatorBadge,
    showProBadge: profile?.showProBadge,
    showOwnerBadge: profile?.showOwnerBadge,
    staffRole: profile?.staffRole,
    showManagerBadge: profile?.showManagerBadge,
    showEditorBadge: profile?.showEditorBadge,
  });
  const per = {
    ...ccApi.emptyCreatorStats().perPlatform!,
    ...(stats.perPlatform ?? {}),
  };

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={colors.chrome}
          />
        }
      >
        <View style={styles.header}>
          <ChannelAvatar
            uri={profile?.avatarUrl ?? null}
            size={56}
            fallback={initials(profile?.name ?? name)}
            previewable={false}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={styles.nameRow}>
              {badges.creator ? <CreatorBadge /> : null}
              {badges.pro ? <ProBadge /> : null}
              {badges.owner ? <OwnerBadge /> : null}
              {badges.manager ? <ManagerBadge /> : null}
              {badges.editor ? <EditorBadge /> : null}
              <Text style={styles.name}>{profile?.name ?? name}</Text>
            </View>
            <Text style={styles.sub} numberOfLines={1}>
              {games.length
                ? games.map(gameLabel).join(' · ')
                : 'Content Creator — All Games'}
            </Text>
          </View>
        </View>

        <Text style={styles.section}>Overall Live Time</Text>
        <View style={styles.statsRow}>
          <View style={styles.statCard}>
            <Text style={styles.statValue}>{stats.totalSessions}</Text>
            <Text style={styles.statLabel}>Times Live</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statValue}>{fmtMinutes(stats.totalMinutes)}</Text>
            <Text style={styles.statLabel}>Live Time</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statValue}>
              {fmtMinutes(stats.avgMinutesPerDay)}
            </Text>
            <Text style={styles.statLabel}>Avg / Active Day</Text>
          </View>
        </View>

        <Text style={styles.section}>Per Platform</Text>
        <Text style={styles.hint}>
          Multi-platform streams credit the full duration to each destination.
          Overall live time still counts once.
        </Text>
        <View style={styles.platformList}>
          {(
            [
              ['youtube', per.youtube],
              ['twitch', per.twitch],
              ['kick', per.kick],
            ] as const
          ).map(([id, row]) => (
            <View key={id} style={styles.platformRow}>
              <Text style={styles.platformName}>
                {platformLabel(id as LivePlatform)}
              </Text>
              <Text style={styles.platformMeta}>
                {row?.totalSessions ?? 0} live ·{' '}
                {fmtMinutes(row?.totalMinutes ?? 0)}
              </Text>
            </View>
          ))}
        </View>

        <Text style={styles.section}>Live History</Text>
        {!profile?.history.length ? (
          <Text style={styles.empty}>No live sessions recorded yet.</Text>
        ) : (
          profile.history.map((h) => (
            <View key={h.id} style={styles.historyRow}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.historyDate}>{fmtDate(h.startedAt)}</Text>
                <Text style={styles.historyPlatforms} numberOfLines={1}>
                  {formatPlatforms(h.platforms)}
                </Text>
              </View>
              <Text style={styles.historyDuration}>
                {fmtDuration(h.durationSec)}
              </Text>
            </View>
          ))
        )}
      </ScrollView>
    </Screen>
  );
}

function profileStyles(c: ThemeColors) {
  return {
    nameRow: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      flexWrap: 'wrap' as const,
      gap: 6,
      marginBottom: 2,
    },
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
      marginBottom: 20,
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
    hint: {
      color: c.textDim,
      fontSize: 12,
      lineHeight: 17,
      marginBottom: 10,
      marginTop: -4,
    },
    platformList: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 14,
      backgroundColor: c.surface,
      marginBottom: 24,
      overflow: 'hidden' as const,
    },
    platformRow: {
      flexDirection: 'row' as const,
      justifyContent: 'space-between' as const,
      alignItems: 'center' as const,
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    platformName: { color: c.text, fontSize: 14, fontWeight: '700' as const },
    platformMeta: { color: c.textMuted, fontSize: 13, fontWeight: '600' as const },
    historyRow: {
      flexDirection: 'row' as const,
      justifyContent: 'space-between' as const,
      alignItems: 'center' as const,
      gap: 12,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    historyDate: { color: c.text, fontSize: 14, fontWeight: '600' as const },
    historyPlatforms: { color: c.textDim, fontSize: 12, marginTop: 2 },
    historyDuration: {
      color: c.textMuted,
      fontSize: 14,
      fontWeight: '700' as const,
    },
    empty: {
      color: c.textMuted,
      fontSize: 13,
      textAlign: 'center' as const,
      paddingVertical: 20,
    },
  };
}
