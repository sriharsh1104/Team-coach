import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  Pressable,
  RefreshControl,
  Linking,
  Alert,
  StyleSheet,
  Modal,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../../ui/AppIcon';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import * as mediaApi from '../../api/media';
import * as scrimsApi from '../../api/scrims';
import * as statsApi from '../../api/stats';
import { confirmAsync } from '../../ui/confirmAsync';
import { useAuth } from '../../auth/AuthContext';
import { useCanManageMatchData } from '../../hooks/useCanManageMatchData';
import {
  ModeHistoryEntry,
  ScrimEvent,
  ScrimEventType,
  StatExtraction,
  StatMode,
} from '../../api/types';
import { MainStackParamList } from '../../navigation/types';
import { SoftPressable } from '../../ui/SoftPressable';
import { IconActionButton } from '../../ui/IconActionButton';
import { ThemeColors } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { useDateTimeFormat } from '../../datetime/DateTimeFormatContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { resolveMediaUrl } from '../../api/client';
import {
  cacheGet,
  cacheSet,
  CacheKeys,
  cacheInvalidate,
} from '../../api/queryCache';
import { useOrgRealtimeOptional } from '../../realtime/OrgRealtimeProvider';

type ListView = 'upcoming' | 'past';

function lastRelevantDate(event: ScrimEvent): number {
  const last = event.rounds[event.rounds.length - 1];
  return new Date(last ? last.scheduledAt : event.scheduledAt).getTime();
}

function isHistorical(event: ScrimEvent): boolean {
  const last = event.rounds[event.rounds.length - 1];
  if (last?.result === 'ELIMINATED') return true;
  return lastRelevantDate(event) < Date.now();
}

/** Schedule + per-match result upload for Scrims or Tournament (inside Stats). */
export function MatchSchedulePanel({
  eventType,
}: {
  /** Omit to list scrims and tournaments together. */
  eventType?: ScrimEventType;
}) {
  const navigation =
    useNavigation<NativeStackNavigationProp<MainStackParamList>>();
  const { colors } = useTheme();
  const { formatDateTime } = useDateTimeFormat();
  const styles = useThemedStyles(matchScheduleStyles);
  const insets = useSafeAreaInsets();
  const { user, org } = useAuth();
  const canManageMatchData = useCanManageMatchData();
  const realtime = useOrgRealtimeOptional();
  const [events, setEvents] = useState<ScrimEvent[]>([]);
  const [resultHistory, setResultHistory] = useState<ModeHistoryEntry[]>([]);
  const [extractions, setExtractions] = useState<StatExtraction[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [uploadingEventId, setUploadingEventId] = useState<string | null>(null);
  const [listView, setListView] = useState<ListView>('upcoming');
  const [viewOpen, setViewOpen] = useState(false);
  const [viewingUrl, setViewingUrl] = useState<string | null>(null);

  const typeLabel =
    eventType === 'TOURNAMENT' ? 'Tournament' : eventType === 'SCRIM' ? 'Scrim' : 'match';

  const resultByEventId = useMemo(() => {
    const map = new Map<string, StatExtraction>();
    for (const ex of extractions) {
      if (!ex.scrimEventId || !ex.mediaUrl) continue;
      if (ex.status !== 'CONFIRMED' && ex.status !== 'PENDING') continue;
      const prev = map.get(ex.scrimEventId);
      if (!prev || new Date(ex.createdAt) > new Date(prev.createdAt)) {
        map.set(ex.scrimEventId, ex);
      }
    }
    return map;
  }, [extractions]);

  const load = useCallback(
    async (opts?: { force?: boolean }) => {
      const key = `${CacheKeys.scrimsList()}:${eventType ?? 'ALL'}`;
      if (!opts?.force) {
        const cached = cacheGet<{
          events: ScrimEvent[];
          history: ModeHistoryEntry[];
          extractions: StatExtraction[];
        }>(key);
        if (cached) {
          setEvents(cached.events);
          setResultHistory(cached.history);
          setExtractions(cached.extractions ?? []);
          return;
        }
      }
      const modes: StatMode[] = eventType
        ? [eventType === 'TOURNAMENT' ? 'TOURNAMENT' : 'SCRIM']
        : ['SCRIM', 'TOURNAMENT'];
      const [data, histories, extractionLists] = await Promise.all([
        scrimsApi.listScrims(),
        Promise.all(
          modes.map((m) =>
            statsApi
              .getModeHistory(m)
              .catch(() => ({ entries: [] as ModeHistoryEntry[] })),
          ),
        ),
        Promise.all(
          modes.map((m) =>
            statsApi.listExtractions(m).catch(() => [] as StatExtraction[]),
          ),
        ),
      ]);
      const filtered = eventType
        ? data.filter((e) => e.type === eventType)
        : data;
      const historyEntries = histories.flatMap((h) => h.entries);
      const extractionList = extractionLists.flat();
      cacheSet(key, {
        events: filtered,
        history: historyEntries,
        extractions: extractionList,
      });
      setEvents(filtered);
      setResultHistory(historyEntries);
      setExtractions(extractionList);
    },
    [eventType],
  );

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  useEffect(() => {
    if (!realtime) return;
    return realtime.subscribe((event) => {
      if (
        event.type !== 'scrims.changed' &&
        event.type !== 'stats.changed'
      ) {
        return;
      }
      void load({ force: true });
    });
  }, [realtime, load]);

  const onRefresh = async () => {
    setIsRefreshing(true);
    cacheInvalidate(`${CacheKeys.scrimsList()}:${eventType ?? 'ALL'}`);
    await load({ force: true });
    setIsRefreshing(false);
  };

  const onDelete = async (event: ScrimEvent) => {
    const confirmed = await confirmAsync(
      'Delete entry',
      `Remove "${event.title}"?`,
      'Delete',
    );
    if (!confirmed) return;
    try {
      await scrimsApi.deleteScrim(event.id);
      await load({ force: true });
    } catch {
      /* toasted by interceptor */
    }
  };

  const canEdit = (event: ScrimEvent) =>
    event.createdById === user?.id ||
    org?.role === 'COACH' ||
    org?.isOwner === true;

  const uploadResultForEvent = async (event: ScrimEvent) => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Permission Needed', 'Allow gallery access to upload a result.');
      return;
    }
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 1,
    });
    if (picked.canceled || !picked.assets[0]) return;

    const asset = picked.assets[0];
    setUploadingEventId(event.id);
    try {
      const post = await mediaApi.uploadMedia({
        uri: asset.uri,
        fileName: asset.fileName ?? `result-${event.id}.jpg`,
        mimeType: asset.mimeType ?? 'image/jpeg',
        caption: `${event.type} result: ${event.title}`,
        width: asset.width,
        height: asset.height,
      });
      const { created } = await statsApi.requestExtractions({
        mode: event.type === 'TOURNAMENT' ? 'TOURNAMENT' : 'SCRIM',
        mediaPostIds: [post.id],
        scrimEventId: event.id,
      });
      await load({ force: true });
      navigation.navigate('ExtractionReview', {
        extraction: created[0],
        scrimEvent: event,
      });
    } catch {
      /* toasted by interceptor */
    } finally {
      setUploadingEventId(null);
    }
  };

  const upcoming = events
    .filter((e) => !isHistorical(e))
    .sort((a, b) => lastRelevantDate(a) - lastRelevantDate(b));
  const past = events
    .filter(isHistorical)
    .sort((a, b) => lastRelevantDate(b) - lastRelevantDate(a));
  const resultSummary = useMemo(() => {
    const tally = (mode: StatMode) =>
      resultHistory
        .filter((entry) => entry.mode === mode)
        .reduce(
          (acc, entry) => ({
            kills: acc.kills + entry.kills,
            assists: acc.assists + entry.assists,
            damage: acc.damage + entry.damage,
          }),
          { kills: 0, assists: 0, damage: 0 },
        );
    return {
      tournamentsPlayed: events.filter(
        (event) => event.type === 'TOURNAMENT' && isHistorical(event),
      ).length,
      scrimsPlayed: events.filter(
        (event) => event.type === 'SCRIM' && isHistorical(event),
      ).length,
      tournament: tally('TOURNAMENT'),
      scrim: tally('SCRIM'),
    };
  }, [events, resultHistory]);

  const renderMatchCard = (item: ScrimEvent) => {
    const linked = resultByEventId.get(item.id);
    const viewUrl = linked?.mediaUrl
      ? resolveMediaUrl(linked.mediaUrl)
      : null;
    return (
      <View style={staticStyles.card}>
        <Text style={styles.cardTitle}>{item.title}</Text>
        <Text style={styles.meta}>
          {item.type === 'TOURNAMENT' ? 'Tournament' : 'Scrim'} ·{' '}
          {formatDateTime(item.scheduledAt)} · by{' '}
          {item.createdByName}
          {item.rounds?.length ? ` · ${item.rounds.length} Round(s)` : ''}
        </Text>
        {item.platform ? (
          <Pressable onPress={() => Linking.openURL(item.platform!)}>
            <Text style={styles.link}>{item.platform}</Text>
          </Pressable>
        ) : null}
        {item.notes ? <Text style={styles.notes}>{item.notes}</Text> : null}

        <View style={staticStyles.actionsRow}>
          {canManageMatchData ? (
            <IconActionButton
              icon="cloud-upload-outline"
              label="Upload Result"
              color={colors.link}
              loading={uploadingEventId === item.id}
              onPress={() => uploadResultForEvent(item)}
            />
          ) : null}
          {viewUrl ? (
            <IconActionButton
              icon="eye-outline"
              label="View uploaded result"
              tooltip="View Result"
              color={colors.link}
              onPress={() => setViewingUrl(viewUrl)}
            />
          ) : null}
          {canEdit(item) && (
            <>
              <IconActionButton
                icon="pencil-outline"
                label="Edit"
                color={colors.link}
                onPress={() =>
                  navigation.navigate('AddEditScrim', { scrim: item })
                }
              />
              <IconActionButton
                icon="trash-outline"
                label="Delete"
                danger
                onPress={() => onDelete(item)}
              />
            </>
          )}
        </View>
        {uploadingEventId === item.id ? (
          <Text style={styles.uploadHint}>Uploading scoreboard…</Text>
        ) : linked ? (
          <Text style={styles.uploadHint}>
            Result image saved
            {linked.status === 'PENDING' ? ' · review pending' : ''}
          </Text>
        ) : null}
      </View>
    );
  };

  return (
    <View style={staticStyles.root}>
      <Text style={styles.hint}>
        {canManageMatchData
          ? 'Pick Scrim or Tournament, add the date, then upload that match’s scoreboard when the result is in. BR and CS records stay separate.'
          : 'Scrim and tournament schedule is visible to everyone. Only the IGL (or coach/owner) can add entries or upload results.'}
      </Text>

      <View style={staticStyles.summaryRow}>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Tournaments played</Text>
          <Text style={styles.summaryValue}>{resultSummary.tournamentsPlayed}</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Scrims played</Text>
          <Text style={styles.summaryValue}>{resultSummary.scrimsPlayed}</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Tournament results</Text>
          <Text style={styles.summaryValue}>
            {resultSummary.tournament.kills}K
          </Text>
          <Text style={styles.summaryMeta}>
            {resultSummary.tournament.assists}A · {resultSummary.tournament.damage} DMG
          </Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Scrim results</Text>
          <Text style={styles.summaryValue}>{resultSummary.scrim.kills}K</Text>
          <Text style={styles.summaryMeta}>
            {resultSummary.scrim.assists}A · {resultSummary.scrim.damage} DMG
          </Text>
        </View>
      </View>

      <View style={staticStyles.viewRow}>
        <Text style={styles.viewTitle}>
          {listView === 'upcoming' ? 'Upcoming' : 'Past'}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Show"
          accessibilityState={{ expanded: viewOpen }}
          style={styles.viewSelect}
          onPress={() => setViewOpen((open) => !open)}
        >
          <Text style={styles.viewSelectText}>
            {listView === 'upcoming' ? 'Upcoming' : 'Past'}
          </Text>
          <Text style={styles.viewSelectText}>{viewOpen ? '▴' : '▾'}</Text>
        </Pressable>
      </View>
      {viewOpen ? (
        <View style={styles.viewMenu}>
          {(
            [
              ['upcoming', 'Upcoming'],
              ['past', 'Past'],
            ] as const
          ).map(([id, label]) => (
            <Pressable
              key={id}
              accessibilityRole="button"
              accessibilityState={{ selected: listView === id }}
              style={[styles.viewOption, listView === id && styles.viewOptionOn]}
              onPress={() => {
                setListView(id);
                setViewOpen(false);
              }}
            >
              <Text
                style={listView === id ? styles.viewOptionTextOn : styles.viewOptionText}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      <FlatList
        style={staticStyles.list}
        data={listView === 'upcoming' ? upcoming : past}
        keyExtractor={(item) => item.id}
        contentContainerStyle={staticStyles.listContent}
        refreshControl={
          <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />
        }
        ListEmptyComponent={
          <Text style={styles.empty}>
            {listView === 'upcoming'
              ? canManageMatchData
                ? eventType
                  ? `No upcoming ${typeLabel.toLowerCase()}s. Add one below.`
                  : 'No upcoming matches. Add a schedule below.'
                : eventType
                  ? `No upcoming ${typeLabel.toLowerCase()}s yet.`
                  : 'No upcoming matches yet.'
              : eventType
                ? `No past ${typeLabel.toLowerCase()}s yet.`
                : 'No past matches yet.'}
          </Text>
        }
        renderItem={({ item }) => renderMatchCard(item)}
      />

      {canManageMatchData ? (
        <View style={staticStyles.bottomBar}>
          <SoftPressable
            style={styles.addBtn}
            onPress={() => navigation.navigate('AddEditScrim', {})}
            accessibilityRole="button"
            accessibilityLabel="Add schedule"
            pressScale={0.97}
          >
            <Text style={styles.addBtnText}>+ Add schedule</Text>
          </SoftPressable>
        </View>
      ) : null}

      <Modal
        visible={!!viewingUrl}
        animationType="fade"
        presentationStyle="fullScreen"
        onRequestClose={() => setViewingUrl(null)}
      >
        <View style={staticStyles.viewerRoot}>
          <View style={[styles.viewerBar, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
            <Text style={styles.viewerTitle}>Uploaded Result</Text>
            <Pressable
              style={styles.viewerClose}
              onPress={() => setViewingUrl(null)}
              accessibilityLabel="Close"
            >
              <AppIcon name="close" size={22} color={colors.chromeInk} />
            </Pressable>
          </View>
          {viewingUrl ? (
            <Image
              source={{ uri: viewingUrl }}
              style={staticStyles.viewerImage}
              contentFit="contain"
              cachePolicy="memory-disk"
              transition={150}
              placeholder={{ color: 'rgba(128,128,128,0.15)' }}
            />
          ) : null}
        </View>
      </Modal>
    </View>
  );
}

/** Layout-only — identical across every theme, safe as a static StyleSheet. */
const staticStyles = StyleSheet.create({
  root: { flex: 1 },
  tabPad: { paddingHorizontal: 16 },
  summaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  viewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  list: { flex: 1 },
  listContent: { paddingHorizontal: 16, paddingBottom: 12 },
  card: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    borderRadius: 14,
    padding: 14,
    marginTop: 10,
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
  },
  dayCard: {
    marginTop: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 12,
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  dayRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  dayName: { color: '#e8eaed' },
  bottomBar: {
    alignItems: 'center',
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#2a2d33',
    backgroundColor: 'rgba(10,10,12,0.94)',
  },
  viewerRoot: { flex: 1, backgroundColor: '#050507' },
  viewerImage: { flex: 1, width: '100%' },
});

/** Theme-dependent — rebuilt live by useThemedStyles() on every theme change. */
function matchScheduleStyles(c: ThemeColors) {
  return {
    hint: {
      color: c.textMuted,
      fontSize: 13,
      marginBottom: 12,
      lineHeight: 18,
      paddingHorizontal: 16,
    },
    empty: { textAlign: 'center' as const, color: c.textMuted, marginTop: 28 },
    summaryCard: {
      flexGrow: 1,
      flexBasis: '46%',
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      paddingVertical: 10,
      paddingHorizontal: 12,
      backgroundColor: c.surface,
    },
    summaryLabel: {
      color: c.textMuted,
      fontSize: 11,
      fontWeight: '700' as const,
    },
    summaryValue: {
      color: c.text,
      fontSize: 20,
      fontWeight: '700' as const,
      marginTop: 2,
    },
    summaryMeta: { color: c.textMuted, fontSize: 12, marginTop: 2 },
    viewTitle: { color: c.text, fontSize: 16, fontWeight: '700' as const },
    viewSelect: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 8,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingVertical: 8,
      paddingHorizontal: 12,
      backgroundColor: c.surface,
    },
    viewSelectText: { color: c.text, fontWeight: '600' as const },
    viewMenu: {
      marginHorizontal: 16,
      marginBottom: 8,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      overflow: 'hidden' as const,
      backgroundColor: c.surface,
    },
    viewOption: { paddingVertical: 12, paddingHorizontal: 14 },
    viewOptionOn: { backgroundColor: c.chrome },
    viewOptionText: { color: c.text, fontWeight: '600' as const },
    viewOptionTextOn: { color: c.chromeInk, fontWeight: '700' as const },
    cardTitle: { fontSize: 16, fontWeight: '600' as const, color: c.text },
    meta: { color: c.textMuted, fontSize: 12, marginTop: 6 },
    link: { color: c.link, marginTop: 4 },
    notes: { color: c.textMuted, marginTop: 4 },
    uploadHint: {
      marginTop: 8,
      color: c.textMuted,
      fontSize: 12,
    },
    dayHeader: {
      flexDirection: 'row' as const,
      justifyContent: 'space-between' as const,
      marginBottom: 8,
      paddingBottom: 8,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.border,
    },
    dayTitle: { color: c.text, fontWeight: '700' as const },
    dayTotals: { color: c.chrome, fontWeight: '600' as const, fontSize: 12 },
    dayStats: { color: c.textMuted, fontWeight: '600' as const },
    addBtn: {
      backgroundColor: c.chrome,
      borderRadius: 14,
      paddingVertical: 12,
      paddingHorizontal: 24,
      minWidth: 140,
      alignItems: 'center' as const,
    },
    addBtnText: { color: c.chromeInk, fontWeight: '700' as const, fontSize: 14 },
    viewerBar: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 12,
      paddingHorizontal: 14,
      paddingBottom: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.border,
    },
    viewerTitle: {
      flex: 1,
      color: c.text,
      fontWeight: '800' as const,
      fontSize: 17,
    },
    viewerClose: {
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      backgroundColor: c.chrome,
    },
  };
}
