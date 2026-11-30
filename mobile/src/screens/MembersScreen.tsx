import React, { useCallback, useEffect, useState } from 'react';
import { Text, View, FlatList, RefreshControl, StyleSheet } from 'react-native';
import { AppIcon } from '../ui/AppIcon';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as orgApi from '../api/org';
import { CacheKeys, revalidate } from '../api/queryCache';
import { useAuth } from '../auth/AuthContext';
import { MembershipRole, OrgDetail, OrgMember } from '../api/types';
import { roleLabel } from '../api/roles';
import { MainStackParamList } from '../navigation/types';
import { useOrgRealtimeOptional } from '../realtime/OrgRealtimeProvider';
import { Screen } from '../brand/Screen';
import { ThemeColors } from '../theme';
import { useTheme } from '../theme/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { SoftPressable } from '../ui/SoftPressable';
import { SkeletonList } from '../ui/Skeleton';
import { IconActionButton } from '../ui/IconActionButton';
import { InviteQr } from '../ui/InviteQr';
import { ListSearchField } from '../ui/ListSearchField';
import {
  matchesPersonQuery,
  usePagedSearch,
} from '../ui/usePagedSearch';
import { CopyButton } from './profile/CopyButton';
import { RoleSelector } from './RoleSelector';
import { GameSelector } from './GameSelector';
import { ProfileGameId } from '../api/profileGames';
import { ChannelAvatar } from './chat/ChannelAvatar';
import { emitToast } from '../ui/toastBus';
import { confirmAsync } from '../ui/confirmAsync';
import { apiErrorMessage } from '../api/apiErrorMessage';

function formatInGameRoles(roles: string[]): string | null {
  if (roles.length === 0) return null;
  return roles.map(roleLabel).join(', ');
}

type Props = NativeStackScreenProps<MainStackParamList, 'Members'>;

/** Esports roster list. Owner/coach see invite + add/remove controls. */
export function MembersScreen({ navigation }: Props) {
  const { user, refreshOrg } = useAuth();
  const { colors } = useTheme();
  const styles = useThemedStyles(membersStyles);
  const [detail, setDetail] = useState<OrgDetail | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const realtime = useOrgRealtimeOptional();

  const load = useCallback(async (opts?: { force?: boolean }) => {
    await revalidate(
      CacheKeys.orgDetail(),
      () => orgApi.getMyOrg(),
      setDetail,
      opts,
    );
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    // Re-entering the roster shows the last known list instantly; the
    // refetch behind it only re-renders if something actually changed.
    const unsub = navigation.addListener('focus', () => {
      void load();
    });
    return unsub;
  }, [navigation, load]);

  useEffect(() => {
    if (!realtime) return;
    return realtime.subscribe((event) => {
      if (event.type === 'members.changed') void load({ force: true });
    });
  }, [realtime, load]);

  const onRefresh = async () => {
    setIsRefreshing(true);
    await load({ force: true });
    setIsRefreshing(false);
  };

  const canManage =
    !!detail?.canInviteRoster || !!detail?.isOwner;
  const canChangeRoles = !!detail?.isOwner;
  // Removal is owner-only — canInviteRoster (shared with the invite-codes
  // section above) also covers coaches, which used to let a coach's remove
  // button through too even though the backend now rejects it with 403.
  const canRemove = !!detail?.isOwner;

  const onChangeRole = async (member: OrgMember, role: MembershipRole) => {
    if (role === member.role) return;
    setBusyId(member.userId);
    try {
      await orgApi.changeMemberRole(member.userId, role);
      emitToast(
        `${member.name} is now ${role.charAt(0)}${role.slice(1).toLowerCase()}`,
      );
      await refreshOrg();
      await load({ force: true });
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not change role'));
    } finally {
      setBusyId(null);
    }
  };

  const onChangeGame = async (member: OrgMember, game: ProfileGameId) => {
    if (game === member.game) return;
    setBusyId(member.userId);
    try {
      await orgApi.changeMemberGame(member.userId, game);
      emitToast(`${member.name} moved to ${game.replace(/_/g, ' ')}`);
      await refreshOrg();
      await load({ force: true });
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not change game'));
    } finally {
      setBusyId(null);
    }
  };

  const onRemove = async (member: OrgMember) => {
    const confirmed = await confirmAsync(
      'Remove Member',
      `Remove ${member.name} from the roster? They will need a new invite to rejoin.`,
      'Remove',
    );
    if (!confirmed) return;
    setBusyId(member.userId);
    try {
      await orgApi.removeMember(member.userId);
      emitToast(`${member.name} removed`);
      await load({ force: true });
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not remove member'));
    } finally {
      setBusyId(null);
    }
  };

  const canInviteRoster =
    !!detail?.canInviteRoster &&
    !!detail.rosterReferralLink &&
    !!detail.rosterCode;

  const matchMember = useCallback(
    (item: OrgMember, q: string) =>
      matchesPersonQuery(q, {
        name: item.name,
        email: item.email,
        inGameName: item.inGameName,
      }),
    [],
  );
  const {
    draft: listDraft,
    setDraft: setListDraft,
    query: listQuery,
    visible: visibleMembers,
    hasMore: listHasMore,
    loadMore: loadMoreList,
    total: listTotal,
  } = usePagedSearch({
    items: detail?.members ?? [],
    match: matchMember,
  });

  return (
    <Screen>
      <FlatList
        style={staticStyles.list}
        data={visibleMembers}
        keyExtractor={(item) => item.userId}
        onEndReached={() => {
          if (listHasMore) loadMoreList();
        }}
        onEndReachedThreshold={0.4}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={colors.chrome}
          />
        }
        ListHeaderComponent={
          detail ? (
            <View>
              {canInviteRoster ? (
                <View style={staticStyles.inviteCard}>
                  <Text style={styles.inviteTitle}>Esports Roster Invite</Text>
                  <Text style={styles.inviteHint}>
                    Owner/coach only. Share this to add someone to the roster.
                    Already registered users can open the link and join without
                    a new signup.
                  </Text>
                  <InviteQr value={detail.rosterReferralLink!} label="Scan to join roster" />
                  <View style={styles.inviteRow}>
                    <View style={staticStyles.inviteTextCol}>
                      <Text style={styles.inviteLabel}>Roster Code</Text>
                      <Text style={styles.inviteValue}>{detail.rosterCode}</Text>
                    </View>
                    <CopyButton value={detail.rosterCode!} />
                  </View>
                  <View style={styles.inviteRow}>
                    <View style={staticStyles.inviteTextCol}>
                      <Text style={styles.inviteLabel}>Roster Invite Link</Text>
                      <Text style={styles.inviteValue} numberOfLines={1}>
                        {detail.rosterReferralLink}
                      </Text>
                    </View>
                    <CopyButton value={detail.rosterReferralLink!} />
                  </View>
                </View>
              ) : (
                <Text style={styles.rosterHint}>
                  {detail.members.length} roster member
                  {detail.members.length === 1 ? '' : 's'}. Only the owner can
                  share roster invites or remove members. Anyone with a code or
                  invite link can still join.
                </Text>
              )}
              <ListSearchField
                value={listDraft}
                onChangeText={setListDraft}
                placeholder="Search by name or email"
                accessibilityLabel="Search roster"
              />
              {canRemove ? (
                <Text style={styles.manageHint}>
                  Tap − to remove someone
                  {canChangeRoles ? ', or change their role below' : ''}.
                </Text>
              ) : null}
            </View>
          ) : null
        }
        contentContainerStyle={staticStyles.listContent}
        ListEmptyComponent={
          // `detail` is null until the first roster fetch lands — without
          // this the screen is simply blank, which reads as "no members".
          !detail ? (
            <SkeletonList count={8} avatarSize={32} />
          ) : listQuery ? (
            <Text style={styles.rosterHint}>No matches.</Text>
          ) : null
        }
        ListFooterComponent={
          listHasMore ? (
            <SoftPressable
              style={{ paddingVertical: 14, alignItems: 'center' }}
              onPress={loadMoreList}
              pressScale={0.98}
              accessibilityRole="button"
              accessibilityLabel="Load more"
            >
              <Text style={{ color: colors.link, fontWeight: '700' }}>
                Load more · {visibleMembers.length} of {listTotal}
              </Text>
            </SoftPressable>
          ) : null
        }
        renderItem={({ item, index }) => {
          const inGameRoles = formatInGameRoles(item.inGameRoles);
          const showRemove =
            canRemove && !item.isOwner && item.userId !== user?.id;
          return (
            <View style={staticStyles.memberRow}>
              <SoftPressable
                style={staticStyles.memberMain}
                onPress={() =>
                  navigation.push('MemberProfile', {
                    userId: item.userId,
                    name: item.name,
                  })
                }
                pressScale={0.985}
                haptic={false}
              >
                <ChannelAvatar
                  uri={item.avatarUrl}
                  size={32}
                  fallback={(item.name[0] ?? '?').toUpperCase()}
                  previewable={false}
                />
                <View style={staticStyles.memberInfo}>
                  <Text style={styles.memberName} numberOfLines={1}>
                    {index + 1}. {item.name}
                    {item.isOwner ? ' (Owner)' : ''}
                  </Text>
                  {inGameRoles ? (
                    <Text style={styles.memberInGameRoles} numberOfLines={1}>
                      {inGameRoles}
                    </Text>
                  ) : item.role && !(canChangeRoles && !item.isOwner) ? (
                    <Text style={styles.memberInGameRoles} numberOfLines={1}>
                      {item.role.charAt(0) + item.role.slice(1).toLowerCase()}
                    </Text>
                  ) : null}
                </View>
              </SoftPressable>
              <View style={staticStyles.memberActions}>
                {canChangeRoles && !item.isOwner ? (
                  <GameSelector
                    value={item.game}
                    memberName={item.name}
                    onChange={(game) => void onChangeGame(item, game)}
                  />
                ) : null}
                {canChangeRoles && !item.isOwner ? (
                  <RoleSelector
                    value={item.role}
                    memberName={item.name}
                    onChange={(role) => void onChangeRole(item, role)}
                  />
                ) : null}
                {showRemove ? (
                  <IconActionButton
                    icon="person-remove-outline"
                    label={`Remove ${item.name}`}
                    tooltip="Remove"
                    danger
                    plain
                    iconSize={18}
                    disabled={busyId === item.userId}
                    onPress={() => void onRemove(item)}
                  />
                ) : null}
              </View>
            </View>
          );
        }}
      />
    </Screen>
  );
}

/** Layout-only — identical across every theme, safe as a static StyleSheet. */
const staticStyles = StyleSheet.create({
  list: { flex: 1, backgroundColor: 'transparent' },
  listContent: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 40 },
  inviteCard: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    backgroundColor: 'rgba(255,255,255,0.045)',
  },
  inviteTextCol: { flex: 1 },
  /** One compact line: identity left, role dropdown + remove on the right. */
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  memberMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  memberInfo: { flex: 1, minWidth: 0 },
  memberActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
});

/** Theme-dependent — rebuilt live by useThemedStyles() on every theme change. */
function membersStyles(c: ThemeColors) {
  return {
    rosterHint: {
      color: c.textMuted,
      fontSize: 13,
      lineHeight: 18,
      marginBottom: 16,
    },
    manageHint: {
      color: c.textMuted,
      fontSize: 12,
      marginBottom: 12,
      lineHeight: 16,
    },
    inviteTitle: {
      color: c.text,
      fontWeight: '700' as const,
      fontSize: 16,
      marginBottom: 4,
    },
    inviteHint: {
      color: c.textMuted,
      fontSize: 12,
      marginBottom: 12,
      lineHeight: 16,
    },
    inviteRow: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 8,
      paddingVertical: 8,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: c.border,
    },
    inviteLabel: { color: c.textMuted, fontSize: 12 },
    inviteValue: { color: c.text, fontWeight: '600' as const, marginTop: 2 },
    memberName: { fontSize: 14, color: c.text, fontWeight: '600' as const },
    memberInGameRoles: { fontSize: 11, color: c.textMuted, marginTop: 1 },
  };
}
