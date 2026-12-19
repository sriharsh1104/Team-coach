import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as ccApi from '../api/contentCreators';
import * as orgApi from '../api/org';
import { ContentCreatorRow } from '../api/contentCreators';
import { GAME_OPTIONS, gameLabel, ProfileGameId } from '../api/profileGames';
import { useAuth } from '../auth/AuthContext';
import { Screen } from '../brand/Screen';
import { ChannelAvatar } from './chat/ChannelAvatar';
import { MainStackParamList } from '../navigation/types';
import { ThemeColors } from '../theme';
import { useTheme } from '../theme/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { SoftPressable } from '../ui/SoftPressable';
import { AppIcon } from '../ui/AppIcon';
import { CreatorBadge, EditorBadge, GameBadgeRow, ManagerBadge, OwnerBadge, ProBadge } from '../ui/GameBadge';
import { visibleNameBadges } from '../ui/nameBadges';
import { SkeletonList } from '../ui/Skeleton';
import { emitToast } from '../ui/toastBus';
import { apiErrorMessage } from '../api/apiErrorMessage';
import { confirmAsync } from '../ui/confirmAsync';

type Props = NativeStackScreenProps<MainStackParamList, 'ContentCreators'>;
type Filter = 'all' | ProfileGameId;

type PickableMember = { userId: string; name: string; avatarUrl: string | null };

function initials(name: string): string {
  return (name.trim()[0] ?? '?').toUpperCase();
}

function fmtMinutes(mins: number): string {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/**
 * Who creates content for this org, per game and all together — everyone can
 * view; only the owner adds/removes. Each row's stats come from their Go
 * Live history (times live, total/average minutes) — see ContentCreatorProfileScreen.
 */
export function ContentCreatorsScreen({ navigation }: Props) {
  const { org } = useAuth();
  const isOwner = !!org?.isOwner;
  const styles = useThemedStyles(screenStyles);
  const { colors } = useTheme();
  const [filter, setFilter] = useState<Filter>('all');
  const [rows, setRows] = useState<ContentCreatorRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);

  const load = useCallback(async (next: Filter) => {
    try {
      setRows(await ccApi.listContentCreators(next === 'all' ? undefined : next));
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not load content creators'));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load(filter).finally(() => setLoading(false));
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  useEffect(() => {
    if (loading) return;
    void load(filter);
  }, [filter]); // eslint-disable-line react-hooks/exhaustive-deps

  const onRefresh = async () => {
    setRefreshing(true);
    await load(filter);
    setRefreshing(false);
  };

  const onRemove = async (row: ContentCreatorRow) => {
    const ok = await confirmAsync(
      'Remove content creator?',
      `${row.name} will no longer be listed here. Their live-stream history stays recorded.`,
      'Remove',
      'Cancel',
      true,
    );
    if (!ok) return;
    try {
      await ccApi.removeContentCreator(row.userId);
      setRows((prev) => prev?.filter((r) => r.userId !== row.userId) ?? prev);
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not remove'));
    }
  };

  const filters: { value: Filter; label: string }[] = [
    { value: 'all', label: 'All' },
    ...GAME_OPTIONS.map((g) => ({ value: g.id, label: g.label })),
  ];
  const filterLabel =
    filters.find((f) => f.value === filter)?.label ?? 'All';

  return (
    <Screen>
      <View style={staticStyles.root}>
        <View style={staticStyles.filterBar}>
          <Text style={styles.filterLabel}>Game</Text>
          <Pressable
            style={[
              styles.filterDropdown,
              { borderColor: colors.border, backgroundColor: colors.surface },
            ]}
            onPress={() => setFilterOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={`Filter by game, currently ${filterLabel}`}
          >
            <Text style={[styles.filterDropdownText, { color: colors.text }]} numberOfLines={1}>
              {filterLabel}
            </Text>
            <AppIcon
              name="chevron-back"
              size={16}
              color={colors.textMuted}
              style={{ transform: [{ rotate: '-90deg' }] }}
            />
          </Pressable>
        </View>

        {isOwner ? (
          <Pressable
            onPress={() => setShowAdd(true)}
            style={staticStyles.addRow}
            accessibilityRole="button"
            accessibilityLabel="Add content creator"
          >
            <Text style={styles.addText}>+ Add Content Creator</Text>
          </Pressable>
        ) : null}

        <ScrollView
          contentContainerStyle={staticStyles.content}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.chrome} />
          }
        >
          {loading ? (
            <SkeletonList count={5} avatarSize={40} />
          ) : rows && rows.length > 0 ? (
            rows.map((row) => {
              const badges = visibleNameBadges({ ...row, isContentCreator: true });
              return (
              <Pressable
                key={row.id}
                style={styles.row}
                onPress={() =>
                  navigation.navigate('ContentCreatorProfile', {
                    userId: row.userId,
                    name: row.name,
                  })
                }
                onLongPress={isOwner ? () => void onRemove(row) : undefined}
                accessibilityRole="button"
                accessibilityLabel={`${row.name}'s content creator profile`}
              >
                <ChannelAvatar uri={row.avatarUrl} size={40} fallback={initials(row.name)} previewable={false} />
                <View style={staticStyles.flex}>
                  <View style={staticStyles.nameRow}>
                    <Text style={styles.rowName} numberOfLines={1}>
                      {row.name}
                    </Text>
                    {badges.creator ? <CreatorBadge /> : null}
                    {badges.pro ? <ProBadge /> : null}
                    {badges.owner ? <OwnerBadge /> : null}
                    {badges.manager ? <ManagerBadge /> : null}
                    {badges.editor ? <EditorBadge /> : null}
                  </View>
                  <Text style={styles.rowSub} numberOfLines={1}>
                    {row.games.length ? row.games.map(gameLabel).join(' · ') : 'All games'}
                  </Text>
                </View>
                <View style={staticStyles.statsCol}>
                  <Text style={styles.statValue}>
                    {row.stats?.totalSessions ?? 0}
                  </Text>
                  <Text style={styles.statLabel}>Lives</Text>
                </View>
                <View style={staticStyles.statsCol}>
                  <Text style={styles.statValue}>
                    {fmtMinutes(row.stats?.totalMinutes ?? 0)}
                  </Text>
                  <Text style={styles.statLabel}>Live</Text>
                </View>
              </Pressable>
              );
            })
          ) : (
            <Text style={styles.empty}>
              {isOwner
                ? 'No content creators yet — tap + Add to add one.'
                : 'No content creators here yet.'}
            </Text>
          )}
        </ScrollView>
      </View>

      <Modal
        visible={filterOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setFilterOpen(false)}
      >
        <Pressable
          style={staticStyles.filterBackdrop}
          onPress={() => setFilterOpen(false)}
        >
          <Pressable
            style={[
              styles.filterSheet,
              { backgroundColor: colors.glassFillStrong, borderColor: colors.glassBorder },
            ]}
            onPress={(e) => e.stopPropagation?.()}
          >
            <Text style={[styles.filterSheetTitle, { color: colors.text }]}>
              Filter by game
            </Text>
            {filters.map((f) => {
              const active = filter === f.value;
              return (
                <Pressable
                  key={f.value}
                  style={[
                    styles.filterOption,
                    active && { backgroundColor: 'rgba(201,204,209,0.12)' },
                  ]}
                  onPress={() => {
                    setFilter(f.value);
                    setFilterOpen(false);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={f.label}
                >
                  <Text
                    style={[
                      styles.filterOptionText,
                      { color: active ? colors.text : colors.textMuted },
                    ]}
                  >
                    {f.label}
                  </Text>
                  {active ? (
                    <AppIcon name="checkmark" size={18} color={colors.link} />
                  ) : null}
                </Pressable>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>

      {isOwner ? (
        <AddContentCreatorSheet
          visible={showAdd}
          existingUserIds={rows?.map((r) => r.userId) ?? []}
          onClose={() => setShowAdd(false)}
          onAdded={(row) => {
            setShowAdd(false);
            const safe = {
              ...row,
              stats: ccApi.normalizeCreatorStats(row.stats),
            };
            setRows((prev) => {
              if (!prev) return [safe];
              if (prev.some((r) => r.userId === safe.userId)) {
                return prev.map((r) => (r.userId === safe.userId ? safe : r));
              }
              return [...prev, safe];
            });
          }}
        />
      ) : null}
    </Screen>
  );
}

function AddContentCreatorSheet({
  visible,
  existingUserIds,
  onClose,
  onAdded,
}: {
  visible: boolean;
  existingUserIds: string[];
  onClose: () => void;
  onAdded: (row: ContentCreatorRow) => void;
}) {
  const styles = useThemedStyles(screenStyles);
  const { colors } = useTheme();
  const [members, setMembers] = useState<PickableMember[] | null>(null);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<PickableMember | null>(null);
  const [games, setGames] = useState<ProfileGameId[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) {
      setMembers(null);
      setQuery('');
      setPicked(null);
      setGames([]);
      return;
    }
    (async () => {
      const found = new Map<string, PickableMember>();
      // Both calls 404 for someone with no roster / no guild — collect
      // whichever side the owner actually has.
      await Promise.all([
        orgApi
          .getMyOrg()
          .then((detail) =>
            detail.members?.forEach((m) =>
              found.set(m.userId, { userId: m.userId, name: m.name, avatarUrl: m.avatarUrl }),
            ),
          )
          .catch(() => {}),
        orgApi
          .getMyGuild()
          .then((detail) =>
            detail.members?.forEach((m) =>
              found.set(m.userId, { userId: m.userId, name: m.name, avatarUrl: m.avatarUrl ?? null }),
            ),
          )
          .catch(() => {}),
      ]);
      setMembers([...found.values()].filter((m) => !existingUserIds.includes(m.userId)));
    })();
  }, [visible, existingUserIds]);

  const filtered = useMemo(() => {
    if (!members) return [];
    const q = query.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) => m.name.toLowerCase().includes(q));
  }, [members, query]);

  const toggleGame = (g: ProfileGameId) => {
    setGames((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]));
  };

  const onSave = async () => {
    if (!picked) return;
    setSaving(true);
    try {
      const row = await ccApi.addContentCreator(picked.userId, games);
      onAdded(row);
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not add content creator'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={staticStyles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.sheetTitle}>Add Content Creator</Text>

          {!picked ? (
            <>
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search members"
                placeholderTextColor={colors.textDim}
                style={styles.search}
                autoCorrect={false}
              />
              {members === null ? (
                <ActivityIndicator color={colors.chrome} style={{ marginVertical: 16 }} />
              ) : filtered.length === 0 ? (
                <Text style={styles.empty}>No members found.</Text>
              ) : (
                <ScrollView style={staticStyles.memberList}>
                  {filtered.map((m) => (
                    <Pressable
                      key={m.userId}
                      style={styles.memberRow}
                      onPress={() => setPicked(m)}
                      accessibilityRole="button"
                      accessibilityLabel={`Pick ${m.name}`}
                    >
                      <ChannelAvatar uri={m.avatarUrl} size={32} fallback={initials(m.name)} previewable={false} />
                      <Text style={styles.rowName}>{m.name}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              )}
            </>
          ) : (
            <>
              <View style={staticStyles.pickedRow}>
                <ChannelAvatar uri={picked.avatarUrl} size={36} fallback={initials(picked.name)} previewable={false} />
                <Text style={styles.rowName}>{picked.name}</Text>
                <Pressable onPress={() => setPicked(null)} hitSlop={8}>
                  <Text style={styles.changeLink}>Change</Text>
                </Pressable>
              </View>
              <Text style={styles.section}>Games (Optional — Blank Means All)</Text>
              <View style={staticStyles.gameChips}>
                {GAME_OPTIONS.map((g) => {
                  const active = games.includes(g.id);
                  return (
                    <SoftPressable
                      key={g.id}
                      onPress={() => toggleGame(g.id)}
                      style={[styles.chip, active && styles.chipActive]}
                      pressScale={0.96}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>{g.label}</Text>
                    </SoftPressable>
                  );
                })}
              </View>
              <SoftPressable
                style={[styles.saveBtn, saving && staticStyles.disabled]}
                onPress={() => void onSave()}
                disabled={saving}
                pressScale={0.98}
              >
                <Text style={styles.saveBtnText}>{saving ? 'Adding…' : 'Add'}</Text>
              </SoftPressable>
            </>
          )}

          <Pressable onPress={onClose} style={staticStyles.closeRow}>
            <Text style={styles.changeLink}>Close</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const staticStyles = {
  root: { flex: 1 },
  filterBar: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 10,
    gap: 6,
  },
  filterBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center' as const,
    padding: 24,
  },
  addRow: { paddingHorizontal: 16, paddingBottom: 8 },
  content: { paddingHorizontal: 16, paddingBottom: 24, gap: 4 },
  flex: { flex: 1, minWidth: 0 },
  nameRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    flexWrap: 'wrap' as const,
    gap: 6,
  },
  statsCol: { alignItems: 'center' as const, minWidth: 44 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' as const },
  memberList: { maxHeight: 280 },
  pickedRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10, marginBottom: 12 },
  gameChips: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8, marginBottom: 16 },
  closeRow: { alignItems: 'center' as const, marginTop: 12 },
  disabled: { opacity: 0.6 },
};

function screenStyles(c: ThemeColors) {
  return {
    filterLabel: {
      color: c.textMuted,
      fontSize: 11,
      fontWeight: '700' as const,
      textTransform: 'uppercase' as const,
      letterSpacing: 0.6,
    },
    filterDropdown: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 8,
      borderWidth: 1,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    filterDropdownText: { flex: 1, fontSize: 15, fontWeight: '700' as const },
    filterSheet: {
      borderRadius: 16,
      borderWidth: 1,
      paddingVertical: 8,
      maxHeight: '70%' as const,
    },
    filterSheetTitle: {
      fontSize: 15,
      fontWeight: '800' as const,
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    filterOption: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 10,
      paddingHorizontal: 16,
      paddingVertical: 14,
    },
    filterOptionText: { flex: 1, fontSize: 15, fontWeight: '600' as const },
    chip: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 18,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    chipActive: { backgroundColor: c.chrome, borderColor: c.chrome },
    chipText: { color: c.textMuted, fontSize: 13, fontWeight: '700' as const },
    chipTextActive: { color: c.chromeInk },
    addText: { color: c.link, fontWeight: '700' as const, fontSize: 14 },
    row: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 10,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    rowName: { color: c.text, fontSize: 14, fontWeight: '700' as const },
    rowSub: { color: c.textMuted, fontSize: 12, marginTop: 1 },
    statValue: { color: c.text, fontSize: 14, fontWeight: '800' as const },
    statLabel: { color: c.textDim, fontSize: 10, textTransform: 'uppercase' as const },
    empty: { color: c.textMuted, fontSize: 13, textAlign: 'center' as const, paddingVertical: 24 },
    sheet: {
      backgroundColor: c.glassFillStrong,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      padding: 20,
      maxHeight: '80%' as const,
    },
    sheetTitle: { color: c.text, fontSize: 17, fontWeight: '800' as const, marginBottom: 12 },
    search: {
      backgroundColor: c.surface,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 10,
      color: c.text,
      fontSize: 14,
      marginBottom: 12,
    },
    memberRow: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 10,
      paddingVertical: 8,
    },
    changeLink: { color: c.link, fontWeight: '700' as const, fontSize: 13 },
    section: {
      color: c.textMuted,
      fontSize: 11,
      fontWeight: '700' as const,
      textTransform: 'uppercase' as const,
      letterSpacing: 0.6,
      marginBottom: 8,
    },
    saveBtn: {
      backgroundColor: c.chrome,
      borderRadius: 12,
      paddingVertical: 12,
      alignItems: 'center' as const,
    },
    saveBtnText: { color: c.chromeInk, fontWeight: '800' as const, fontSize: 15 },
  };
}
