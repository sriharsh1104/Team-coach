import React, { useCallback, useMemo, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Screen } from '../brand/Screen';
import {
  listOrgStatuses,
  type StatusBundle,
  type StatusFeed,
  type StatusPrivacy,
} from '../api/status';
import { resolveMediaUrl } from '../api/client';
import { apiErrorMessage } from '../api/apiErrorMessage';
import { statusIsExpired, statusTimeLeft } from '../chat/statusStories';
import { useAuth } from '../auth/AuthContext';
import { ChannelAvatar } from './chat/ChannelAvatar';
import { ThemeColors } from '../theme';
import { useTheme } from '../theme/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { AppIcon } from '../ui/AppIcon';
import { setFloatingTabModalHide } from '../navigation/floatingTabVisibility';
import { SoftPressable } from '../ui/SoftPressable';
import { emitToast } from '../ui/toastBus';
import { SkeletonList } from '../ui/Skeleton';
import { useOrgRealtimeOptional } from '../realtime/OrgRealtimeProvider';
import { StatusComposer } from './status/StatusComposer';
import { StatusViewer } from './status/StatusViewer';
import { StatusPrivacyModal } from './status/StatusPrivacyModal';

const EMPTY_PRIVACY: StatusPrivacy = {
  mode: 'CONTACTS',
  audienceUserIds: [],
  hideReadReceipts: false,
  notifyNewStatus: true,
  notifyMentions: true,
  notifyReactions: true,
  notifyReplies: true,
};

const CARD_W = 118;
const CARD_H = 176;

function thumb(bundle: StatusBundle): string | null {
  const last = bundle.items[bundle.items.length - 1];
  if (!last) return null;
  if (last.gifUrl) return last.gifUrl;
  return resolveMediaUrl(last.mediaUrl);
}

function liveBundle(bundle: StatusBundle | null, now: number): StatusBundle | null {
  if (!bundle) return null;
  const items = bundle.items.filter(
    (item) => !statusIsExpired(item.expiresAt, item.createdAt, now),
  );
  if (!items.length) return null;
  return {
    ...bundle,
    items,
    allViewed: items.every((item) => item.viewed),
    latestAt: items[items.length - 1]?.createdAt ?? bundle.latestAt,
  };
}

function liveBundles(rows: StatusBundle[], now: number): StatusBundle[] {
  return rows
    .map((row) => liveBundle(row, now))
    .filter((row): row is StatusBundle => row != null);
}

/** One card per person, and each status item only once inside that card. */
function uniqueBundle(bundle: StatusBundle): StatusBundle {
  const seen = new Set<string>();
  const items = bundle.items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
  return items.length === bundle.items.length ? bundle : { ...bundle, items };
}

function withoutDuplicates(
  rows: StatusBundle[],
  taken: Set<string>,
): StatusBundle[] {
  const out: StatusBundle[] = [];
  for (const row of rows) {
    if (taken.has(row.userId)) continue;
    taken.add(row.userId);
    out.push(uniqueBundle(row));
  }
  return out;
}

function tileBg(bundle: StatusBundle): string {
  const last = bundle.items[bundle.items.length - 1];
  return last?.backgroundColor || '#1f2a44';
}

export function StatusScreen() {
  const { user } = useAuth();
  const { colors } = useTheme();
  const styles = useThemedStyles(statusStyles);
  const navigation = useNavigation<any>();
  const realtime = useOrgRealtimeOptional();
  const [feed, setFeed] = useState<StatusFeed | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [viewerUserId, setViewerUserId] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const applyFeed = useCallback((next: StatusFeed) => {
    setFeed(next);
    setNow(Date.now());
    setError(null);
  }, []);

  const reload = useCallback(async () => {
    try {
      const next = await listOrgStatuses();
      applyFeed(next);
    } catch (err) {
      const message = apiErrorMessage(err, 'Could not load status');
      setError(message);
      emitToast(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [applyFeed]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  React.useEffect(() => {
    if (!realtime) return;
    return realtime.subscribe((event) => {
      if (event.type.startsWith('status.')) void reload();
    });
  }, [realtime, reload]);

  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  React.useEffect(() => {
    setFloatingTabModalHide(composerOpen || privacyOpen || !!viewerUserId);
    return () => setFloatingTabModalHide(false);
  }, [composerOpen, privacyOpen, viewerUserId]);

  const mineLive = liveBundle(feed?.mine ?? null, now);
  const mine = mineLive ? uniqueBundle(mineLive) : null;
  const takenUsers = new Set<string>();
  if (mine) takenUsers.add(mine.userId);
  if (user?.id) takenUsers.add(user.id);
  const recent = withoutDuplicates(liveBundles(feed?.recent ?? [], now), takenUsers);
  const viewed = withoutDuplicates(liveBundles(feed?.viewed ?? [], now), takenUsers);
  const muted = withoutDuplicates(liveBundles(feed?.muted ?? [], now), takenUsers);
  const privacy = feed?.privacy ?? EMPTY_PRIVACY;

  const viewerQueue = useMemo(() => {
    const list: StatusBundle[] = [];
    if (mine) list.push(mine);
    list.push(...recent, ...viewed, ...muted);
    return list;
  }, [mine, muted, recent, viewed]);

  React.useEffect(() => {
    if (viewerUserId && !viewerQueue.some((row) => row.userId === viewerUserId)) {
      setViewerUserId(null);
    }
  }, [viewerQueue, viewerUserId]);

  const renderCard = (bundle: StatusBundle, mutedRow = false) => {
    const uri = thumb(bundle);
    const unseen = bundle.items.some((item) => !item.viewed);
    const last = bundle.items[bundle.items.length - 1];
    const timeLabel = statusTimeLeft(
      last?.expiresAt,
      now,
      last?.createdAt ?? bundle.latestAt,
    );
    return (
      <SoftPressable
        key={bundle.userId}
        style={styles.card}
        onPress={() => setViewerUserId(bundle.userId)}
        pressScale={0.97}
        accessibilityRole="button"
        accessibilityLabel={`${bundle.name} status`}
      >
        <View style={[styles.cardFrame, unseen ? styles.cardNew : styles.cardSeen]}>
          {uri ? (
            <Image source={{ uri }} style={styles.cardMedia} contentFit="cover" />
          ) : (
            <View style={[styles.cardMedia, { backgroundColor: tileBg(bundle) }]}>
              <Text style={styles.cardPreview} numberOfLines={5}>
                {bundle.items[bundle.items.length - 1]?.text || 'Status'}
              </Text>
            </View>
          )}
          <View style={[styles.avatarRing, unseen ? styles.tileRingNew : styles.tileRingSeen]}>
            <ChannelAvatar
              uri={bundle.avatarUrl}
              size={26}
              fallback={(bundle.name.trim()[0] ?? '?').toUpperCase()}
              previewable={false}
            />
          </View>
          <Text style={styles.cardName} numberOfLines={2}>
            {bundle.name}
            {mutedRow ? ' · Muted' : ''}
          </Text>
        </View>
        {timeLabel ? <Text style={styles.cardTime}>{timeLabel}</Text> : null}
      </SoftPressable>
    );
  };

  const renderRow = (rows: StatusBundle[], mutedRow = false) => (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
    >
      {rows.map((row) => renderCard(row, mutedRow))}
    </ScrollView>
  );

  return (
    <Screen padBottom={false}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void reload();
            }}
          />
        }
      >
        <View style={styles.headRow}>
          <Text style={styles.title}>Updates</Text>
          <SoftPressable
            onPress={() => setPrivacyOpen(true)}
            accessibilityLabel="Status privacy"
          >
            <AppIcon name="ellipsis-vertical" size={22} color={colors.icon} />
          </SoftPressable>
        </View>

        {loading && !feed ? <SkeletonList count={4} /> : null}
        {error && !feed ? (
          <SoftPressable style={styles.emptyCard} onPress={() => void reload()}>
            <Text style={styles.emptyText}>{error}</Text>
            <Text style={styles.cardTime}>Tap to retry</Text>
          </SoftPressable>
        ) : null}

        <View style={styles.sectionRow}>
          <Text style={styles.section}>Status</Text>
          <SoftPressable
            onPress={() => setPrivacyOpen(true)}
            accessibilityLabel="Status privacy"
          >
            <AppIcon name="shield-outline" size={16} color={colors.textMuted} />
          </SoftPressable>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.row}
        >
          <SoftPressable
            style={styles.card}
            onPress={() => (mine ? setViewerUserId(mine.userId) : setComposerOpen(true))}
            pressScale={0.97}
            accessibilityRole="button"
            accessibilityLabel="My status"
          >
            <View style={[styles.cardFrame, styles.cardSeen]}>
              {mine && thumb(mine) ? (
                <Image
                  source={{ uri: thumb(mine) ?? undefined }}
                  style={styles.cardMedia}
                  contentFit="cover"
                />
              ) : (
                <View style={[styles.cardMedia, styles.mineEmpty]} />
              )}
              <View
                style={[
                  styles.avatarRing,
                  mine ? styles.tileRingNew : styles.tileRingSeen,
                ]}
              >
                <ChannelAvatar
                  uri={user?.avatarUrl}
                  size={26}
                  fallback={(user?.name?.trim()?.[0] ?? '?').toUpperCase()}
                  previewable={false}
                />
              </View>
              <SoftPressable
                style={styles.plus}
                onPress={() => setComposerOpen(true)}
                pressScale={0.92}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Add status"
              >
                <Text style={styles.plusLabel}>+</Text>
              </SoftPressable>
              <Text style={styles.cardName} numberOfLines={1}>
                {mine ? 'My status' : 'Add status'}
              </Text>
            </View>
          </SoftPressable>
          {recent.map((row) => renderCard(row))}
        </ScrollView>

        {viewed.length ? (
          <>
            <Text style={styles.section}>Viewed updates</Text>
            {renderRow(viewed)}
          </>
        ) : null}

        {muted.length ? (
          <>
            <Text style={styles.section}>Muted updates</Text>
            {renderRow(muted, true)}
          </>
        ) : null}

        {!recent.length && !viewed.length && !muted.length && !loading ? (
          <Text style={styles.emptyHint}>No recent updates</Text>
        ) : null}
      </ScrollView>

      {composerOpen ? (
        <StatusComposer
          privacy={privacy}
          onClose={() => setComposerOpen(false)}
          onPosted={() => {
            setComposerOpen(false);
            void reload();
          }}
        />
      ) : null}

      <StatusPrivacyModal
        visible={privacyOpen}
        privacy={privacy}
        onClose={() => setPrivacyOpen(false)}
        onSaved={() => void reload()}
      />

      {viewerUserId ? (
        <StatusViewer
          bundles={viewerQueue}
          startUserId={viewerUserId}
          muted={muted.some((row) => row.userId === viewerUserId)}
          onClose={() => {
            setViewerUserId(null);
            void reload();
          }}
          onChanged={() => void reload()}
          onReplyOpened={(channelKey) => {
            setViewerUserId(null);
            navigation.navigate('Chat', { channelKey });
          }}
        />
      ) : null}
    </Screen>
  );
}

function statusStyles(c: ThemeColors) {
  return StyleSheet.create({
    content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 108, gap: 8 },
    headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    title: { color: c.text, fontSize: 28, fontWeight: '800' },
    sectionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 10,
    },
    section: {
      color: c.textMuted,
      fontSize: 13,
      fontWeight: '800',
      marginTop: 10,
    },
    row: { gap: 10, paddingVertical: 4, paddingRight: 8 },
    card: { width: CARD_W },
    cardFrame: {
      width: CARD_W,
      height: CARD_H,
      borderRadius: 16,
      overflow: 'hidden',
      backgroundColor: '#1a1d24',
      borderWidth: 2,
    },
    cardNew: { borderColor: '#25D366' },
    cardSeen: { borderColor: 'rgba(255,255,255,0.18)' },
    cardMedia: {
      width: '100%',
      height: '100%',
      alignItems: 'center',
      justifyContent: 'center',
    },
    mineEmpty: { backgroundColor: '#20242c' },
    cardPreview: {
      color: '#fff',
      fontWeight: '700',
      padding: 10,
      textAlign: 'center',
    },
    avatarRing: {
      position: 'absolute',
      top: 8,
      left: 8,
      borderRadius: 18,
      padding: 2,
      borderWidth: 2,
      backgroundColor: '#111318',
    },
    tileRingNew: { borderColor: '#25D366' },
    tileRingSeen: { borderColor: 'rgba(255,255,255,0.45)' },
    cardName: {
      position: 'absolute',
      left: 8,
      right: 8,
      bottom: 8,
      color: '#fff',
      fontSize: 12,
      fontWeight: '800',
      textShadowColor: 'rgba(0,0,0,0.7)',
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 3,
    },
    plus: {
      position: 'absolute',
      top: 27,
      left: 28,
      width: 18,
      height: 18,
      borderRadius: 9,
      backgroundColor: '#25D366',
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: '#0b1410',
    },
    plusLabel: { color: '#04140a', fontWeight: '900', fontSize: 14, lineHeight: 15 },
    cardTime: { color: c.textMuted, fontSize: 11, marginTop: 4 },
    emptyCard: {
      borderRadius: 18,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      paddingVertical: 26,
      alignItems: 'center',
      gap: 8,
    },
    emptyText: { color: c.textMuted, fontWeight: '600' },
    emptyHint: { color: c.textMuted, marginTop: 8 },
  });
}
