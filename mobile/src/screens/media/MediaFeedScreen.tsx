import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  RefreshControl,
  StyleSheet,
  Modal,
  Pressable,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../../ui/AppIcon';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as mediaApi from '../../api/media';
import * as orgApi from '../../api/org';
import { resolveMediaUrl } from '../../api/client';
import { MediaPost, OrgMember } from '../../api/types';
import { MainStackParamList } from '../../navigation/types';
import { Screen } from '../../brand/Screen';
import { SoftPressable } from '../../ui/SoftPressable';
import { SkeletonList } from '../../ui/Skeleton';
import { Image } from 'expo-image';
import { ThemeColors } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { useDateTimeFormat } from '../../datetime/DateTimeFormatContext';
import {
  CacheKeys,
  cacheInvalidate,
  hasFreshEnough,
  revalidate,
} from '../../api/queryCache';
import { useOrgRealtimeOptional } from '../../realtime/OrgRealtimeProvider';
import { MediaViewerModal } from '../chat/MediaViewerModal';
import { ChatVideoThumb } from '../chat/ChatVideoThumb';
import { ListSearchField } from '../../ui/ListSearchField';
import { opaqueDialogColor } from '../../ui/dialogSurface';
import { useDebouncedValue } from '../../ui/useDebouncedValue';
import {
  bloomFilterMembers,
  buildMemberBloomIndex,
} from '../../ui/memberBloomSearch';
import { setFloatingTabModalHide } from '../../navigation/floatingTabVisibility';

type Props = NativeStackScreenProps<MainStackParamList, 'MediaFeed'>;

type FilterRow = { userId: string | null; name: string };

export function MediaFeedScreen({ navigation }: Props) {
  const realtime = useOrgRealtimeOptional();
  const { colors, themeId } = useTheme();
  const { formatDateTime } = useDateTimeFormat();
  const styles = useThemedStyles(mediaFeedStyles);
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [selectedUploaderId, setSelectedUploaderId] = useState<string | null>(
    null,
  );
  const [posts, setPosts] = useState<MediaPost[]>([]);
  /** False until the first fetch for the current filter resolves — otherwise
   * the list shows "No uploads yet" while the request is still in flight. */
  const [postsReady, setPostsReady] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [viewer, setViewer] = useState<{
    type: 'IMAGE' | 'VIDEO';
    uri: string;
  } | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [memberQueryDraft, setMemberQueryDraft] = useState('');
  const memberQuery = useDebouncedValue(memberQueryDraft.trim(), 150);

  const filterLabel = useMemo(() => {
    if (!selectedUploaderId) return 'All members';
    return (
      members.find((m) => m.userId === selectedUploaderId)?.name ?? 'Member'
    );
  }, [members, selectedUploaderId]);

  const memberBloom = useMemo(
    () =>
      buildMemberBloomIndex(members, (m) => ({
        name: m.name,
        email: m.email,
        inGameName: m.inGameName,
      })),
    [members],
  );

  const filterRows = useMemo((): FilterRow[] => {
    const matched = bloomFilterMembers(memberBloom, memberQuery).map((m) => ({
      userId: m.userId as string | null,
      name: m.name,
    }));
    if (!memberQuery) {
      return [{ userId: null, name: 'All members' }, ...matched];
    }
    return matched;
  }, [memberBloom, memberQuery]);

  useEffect(() => {
    setFloatingTabModalHide(filterOpen);
    return () => setFloatingTabModalHide(false);
  }, [filterOpen]);

  useEffect(() => {
    if (!filterOpen) setMemberQueryDraft('');
  }, [filterOpen]);

  const loadMembers = useCallback(async (opts?: { force?: boolean }) => {
    await revalidate(
      CacheKeys.orgMembers(),
      async () => (await orgApi.getMyOrg()).members,
      setMembers,
      opts,
    );
  }, []);

  const loadPosts = useCallback(
    async (uploaderId: string | null, opts?: { force?: boolean }) => {
      const key = CacheKeys.mediaList(uploaderId);
      // Only an uncached filter gets skeletons; switching back to one we've
      // already seen paints from cache and refreshes behind the content.
      if (!opts?.force && !hasFreshEnough(key)) setPostsReady(false);
      try {
        await revalidate(
          key,
          () => mediaApi.listMedia(uploaderId ?? undefined),
          setPosts,
          opts,
        );
      } finally {
        // A failed fetch still ends the loading state — the axios
        // interceptor toasts the error; the list shouldn't pulse forever.
        setPostsReady(true);
      }
    },
    [],
  );

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  useEffect(() => {
    void loadPosts(selectedUploaderId);
  }, [selectedUploaderId, loadPosts]);

  useEffect(() => {
    if (!realtime) return;
    return realtime.subscribe((event) => {
      if (event.type !== 'media.changed') return;
      void loadPosts(selectedUploaderId, { force: true });
    });
  }, [realtime, loadPosts, selectedUploaderId]);

  const onRefresh = async () => {
    setIsRefreshing(true);
    cacheInvalidate('media:');
    cacheInvalidate('org:members');
    await Promise.all([
      loadMembers({ force: true }),
      loadPosts(selectedUploaderId, { force: true }),
    ]);
    setIsRefreshing(false);
  };

  return (
    <Screen>
      <View style={staticStyles.root}>
        <View style={styles.filterBar}>
          <SoftPressable
            style={[styles.filterSelect, { borderColor: colors.border }]}
            onPress={() => setFilterOpen(true)}
            pressScale={0.98}
            accessibilityRole="button"
            accessibilityLabel={`Filter by member, ${filterLabel}`}
          >
            <Text style={[styles.filterSelectText, { color: colors.text }]}>
              {filterLabel}
            </Text>
            <View style={{ transform: [{ rotate: '-90deg' }] }}>
              <AppIcon name="chevron-back" size={14} color={colors.textMuted} />
            </View>
          </SoftPressable>
        </View>
        <Modal
          visible={filterOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setFilterOpen(false)}
          statusBarTranslucent
          {...(Platform.OS === 'ios'
            ? { presentationStyle: 'overFullScreen' as const }
            : null)}
        >
          <View style={staticStyles.filterBackdrop} pointerEvents="box-none">
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setFilterOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="Dismiss member filter"
            />
            <View
              style={[
                staticStyles.filterSheet,
                {
                  backgroundColor: opaqueDialogColor(themeId),
                  borderColor: colors.border,
                  maxHeight: Math.min(windowHeight * 0.72, 560),
                  paddingBottom: Math.max(insets.bottom, 12) + 8,
                },
              ]}
            >
              <Text style={[styles.filterSheetTitle, { color: colors.text }]}>
                Filter by member
              </Text>
              <View style={staticStyles.filterSearch}>
                <ListSearchField
                  value={memberQueryDraft}
                  onChangeText={setMemberQueryDraft}
                  placeholder="Search members"
                  accessibilityLabel="Search members"
                />
              </View>
              <FlatList
                data={filterRows}
                keyExtractor={(item) => item.userId ?? 'all'}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled
                style={[
                  staticStyles.filterList,
                  {
                    // Title + search + padding leave the rest of the sheet
                    // for a scrollable list (otherwise rows trap under the dock).
                    maxHeight: Math.min(windowHeight * 0.72, 560) - 150,
                  },
                ]}
                contentContainerStyle={staticStyles.filterListContent}
                ListEmptyComponent={
                  <Text style={[styles.empty, { marginTop: 12 }]}>
                    No members match that search.
                  </Text>
                }
                renderItem={({ item }) => {
                  const active = selectedUploaderId === item.userId;
                  return (
                    <SoftPressable
                      style={[
                        staticStyles.filterRow,
                        { borderBottomColor: colors.border },
                      ]}
                      onPress={() => {
                        setSelectedUploaderId(item.userId);
                        setFilterOpen(false);
                      }}
                      pressScale={0.98}
                      accessibilityRole="button"
                      accessibilityLabel={
                        item.userId
                          ? `Filter uploads by ${item.name}`
                          : 'Filter uploads by all members'
                      }
                    >
                      <Text
                        style={{
                          color: colors.text,
                          fontWeight: active ? '700' : '500',
                          flex: 1,
                        }}
                      >
                        {item.name}
                      </Text>
                      {active ? (
                        <AppIcon
                          name="checkmark"
                          size={16}
                          color={colors.link}
                        />
                      ) : null}
                    </SoftPressable>
                  );
                }}
              />
            </View>
          </View>
        </Modal>

        <FlatList
          style={staticStyles.list}
          data={posts}
          keyExtractor={(item) => item.id}
          contentContainerStyle={staticStyles.listContent}
          refreshControl={
            <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />
          }
          ListEmptyComponent={
            postsReady ? (
              <Text style={styles.empty}>No uploads yet.</Text>
            ) : (
              <SkeletonList count={5} avatarSize={56} />
            )
          }
          renderItem={({ item }) => {
            const uri = resolveMediaUrl(item.url) ?? '';
            return (
              <SoftPressable
                style={staticStyles.postRow}
                onPress={() => setViewer({ type: item.type, uri })}
                accessibilityRole="button"
                accessibilityLabel={
                  item.type === 'IMAGE' ? 'View image' : 'View video'
                }
                pressScale={0.985}
                haptic={false}
              >
                {item.type === 'IMAGE' ? (
                  <Image
                    source={{ uri }}
                    style={staticStyles.thumb}
                    contentFit="cover"
                    // Thumbnails re-download on every scroll back without this.
                    cachePolicy="memory-disk"
                    recyclingKey={item.id}
                    transition={150}
                    placeholder={{ color: 'rgba(128,128,128,0.15)' }}
                  />
                ) : (
                  <ChatVideoThumb
                    uri={uri}
                    compact
                    style={staticStyles.thumb}
                  />
                )}
                <View style={staticStyles.postMeta}>
                  <SoftPressable
                    onPress={() =>
                      navigation.push('MemberProfile', {
                        userId: item.uploaderId,
                        name: item.uploaderName,
                      })
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`${item.uploaderName} profile`}
                    pressScale={0.97}
                    haptic={false}
                  >
                    <Text style={styles.uploader}>{item.uploaderName}</Text>
                  </SoftPressable>
                  {item.caption ? (
                    <Text numberOfLines={2} style={styles.caption}>
                      {item.caption}
                    </Text>
                  ) : null}
                  <Text style={styles.time}>
                    {formatDateTime(item.createdAt)}
                  </Text>
                </View>
              </SoftPressable>
            );
          }}
        />
        <MediaViewerModal
          visible={!!viewer}
          type={viewer?.type ?? null}
          uri={viewer?.uri ?? null}
          onClose={() => setViewer(null)}
        />
      </View>
    </Screen>
  );
}

/** Layout-only — identical across every theme, safe as a static StyleSheet. */
const staticStyles = StyleSheet.create({
  root: { flex: 1 },
  filterBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'flex-end',
    zIndex: 1000,
    elevation: 40,
  },
  filterSheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    paddingTop: 14,
    zIndex: 1001,
    elevation: 48,
  },
  filterSearch: {
    paddingHorizontal: 12,
    marginBottom: 4,
  },
  filterList: {
    flexGrow: 0,
  },
  filterListContent: {
    paddingBottom: 8,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  list: { flex: 1, zIndex: 1 },
  listContent: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 24 },
  postRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    marginBottom: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(18,18,22,0.92)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  thumb: {
    width: 64,
    height: 64,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  videoThumb: { alignItems: 'center', justifyContent: 'center' },
  postMeta: { flex: 1, marginLeft: 12, minWidth: 0 },
});

/** Theme-dependent — rebuilt live by useThemedStyles() on every theme change. */
function mediaFeedStyles(c: ThemeColors) {
  return {
    filterBar: {
      zIndex: 2,
      elevation: 4,
      backgroundColor: c.glassFill,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.glassBorder,
      paddingTop: 8,
      paddingBottom: 10,
      paddingHorizontal: 16,
    },
    filterSelect: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'space-between' as const,
      gap: 10,
      minHeight: 42,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 12,
      borderWidth: 1,
      backgroundColor: 'rgba(255,255,255,0.04)',
    },
    filterSelectText: { fontSize: 14, fontWeight: '600' as const, flex: 1 },
    filterSheetTitle: {
      fontSize: 16,
      fontWeight: '800' as const,
      paddingHorizontal: 16,
      marginBottom: 8,
    },
    empty: {
      textAlign: 'center' as const,
      color: c.textMuted,
      marginTop: 24,
    },
    uploader: {
      fontWeight: '700' as const,
      color: c.text,
      fontSize: 15,
    },
    caption: {
      color: c.textMuted,
      fontSize: 13,
      marginTop: 2,
      lineHeight: 18,
    },
    time: {
      color: c.textDim,
      fontSize: 11,
      marginTop: 4,
    },
  };
}
