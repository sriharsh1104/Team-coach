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
import * as orgApi from '../api/org';
import * as staffApi from '../api/staff';
import { StaffRole, StaffRow } from '../api/staff';
import { useAuth } from '../auth/AuthContext';
import { Screen } from '../brand/Screen';
import { ChannelAvatar } from './chat/ChannelAvatar';
import { ThemeColors } from '../theme';
import { useTheme } from '../theme/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { SoftPressable } from '../ui/SoftPressable';
import { EditorBadge, ManagerBadge } from '../ui/GameBadge';
import { visibleNameBadges } from '../ui/nameBadges';
import { SkeletonList } from '../ui/Skeleton';
import { emitToast } from '../ui/toastBus';
import { apiErrorMessage } from '../api/apiErrorMessage';
import { confirmAsync } from '../ui/confirmAsync';

type PickableMember = { userId: string; name: string; avatarUrl: string | null };

function initials(name: string): string {
  return (name.trim()[0] ?? '?').toUpperCase();
}

/**
 * Org employees — everyone can see who is Manager or Editor.
 * Only the owner assigns or removes a role. One role per person.
 */
export function EmployeesScreen() {
  const { org } = useAuth();
  const isOwner = !!org?.isOwner;
  const styles = useThemedStyles(screenStyles);
  const [rows, setRows] = useState<StaffRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showAdd, setShowAdd] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await staffApi.listStaff());
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not load employees'));
    }
  }, []);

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

  const onRemove = async (row: StaffRow) => {
    const label = row.role === 'MANAGER' ? 'manager' : 'editor';
    const ok = await confirmAsync(
      'Remove role?',
      `${row.name} will no longer be a ${label}.`,
      'Remove',
      'Cancel',
      true,
    );
    if (!ok) return;
    try {
      await staffApi.removeStaff(row.userId);
      setRows((prev) => prev?.filter((r) => r.userId !== row.userId) ?? prev);
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not remove role'));
    }
  };

  const managers = rows?.filter((r) => r.role === 'MANAGER') ?? [];
  const editors = rows?.filter((r) => r.role === 'EDITOR') ?? [];

  return (
    <Screen>
      <View style={staticStyles.root}>
        {isOwner ? (
          <View style={staticStyles.addRow}>
            <SoftPressable
              onPress={() => setShowAdd(true)}
              pressScale={0.98}
              accessibilityRole="button"
              accessibilityLabel="Assign role"
            >
              <Text style={styles.addText}>+ Assign Role</Text>
            </SoftPressable>
          </View>
        ) : null}

        {loading && !rows ? (
          <SkeletonList count={6} />
        ) : (
          <ScrollView
            contentContainerStyle={staticStyles.content}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
            }
          >
            <StaffSection
              title="Managers"
              rows={managers}
              isOwner={isOwner}
              onRemove={onRemove}
            />
            <StaffSection
              title="Editors"
              rows={editors}
              isOwner={isOwner}
              onRemove={onRemove}
            />
            {rows && rows.length === 0 ? (
              <Text style={styles.empty}>
                {isOwner
                  ? 'No employees yet. Assign a manager or editor.'
                  : 'No employees yet.'}
              </Text>
            ) : null}
          </ScrollView>
        )}

        {isOwner ? (
          <AssignRoleSheet
            visible={showAdd}
            onClose={() => setShowAdd(false)}
            onAssigned={(row) => {
              setShowAdd(false);
              setRows((prev) => {
                const rest = (prev ?? []).filter((r) => r.userId !== row.userId);
                return [...rest, row];
              });
            }}
          />
        ) : null}
      </View>
    </Screen>
  );
}

function StaffSection({
  title,
  rows,
  isOwner,
  onRemove,
}: {
  title: string;
  rows: StaffRow[];
  isOwner: boolean;
  onRemove: (row: StaffRow) => void;
}) {
  const styles = useThemedStyles(screenStyles);
  if (rows.length === 0) return null;
  return (
    <View style={staticStyles.sectionBlock}>
      <Text style={styles.section}>{title}</Text>
      {rows.map((row) => {
        const badges = visibleNameBadges({
          staffRole: row.role,
          showManagerBadge: row.showManagerBadge,
          showEditorBadge: row.showEditorBadge,
        });
        return (
          <Pressable
            key={row.userId}
            style={styles.row}
            onLongPress={isOwner ? () => void onRemove(row) : undefined}
            accessibilityRole="button"
            accessibilityLabel={row.name}
          >
            <ChannelAvatar
              uri={row.avatarUrl}
              size={40}
              fallback={initials(row.name)}
              previewable={false}
            />
            <View style={staticStyles.flex}>
              <View style={staticStyles.nameRow}>
                {badges.manager ? <ManagerBadge /> : null}
                {badges.editor ? <EditorBadge /> : null}
                <Text style={styles.rowName} numberOfLines={1}>
                  {row.name}
                </Text>
              </View>
              <Text style={styles.rowSub}>
                {row.role === 'MANAGER' ? 'Manager' : 'Editor'}
                {isOwner ? ' · hold to remove' : ''}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

function AssignRoleSheet({
  visible,
  onClose,
  onAssigned,
}: {
  visible: boolean;
  onClose: () => void;
  onAssigned: (row: StaffRow) => void;
}) {
  const styles = useThemedStyles(screenStyles);
  const { colors } = useTheme();
  const [members, setMembers] = useState<PickableMember[] | null>(null);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<PickableMember | null>(null);
  const [role, setRole] = useState<StaffRole>('MANAGER');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) {
      setMembers(null);
      setQuery('');
      setPicked(null);
      setRole('MANAGER');
      return;
    }
    (async () => {
      const found = new Map<string, PickableMember>();
      await Promise.all([
        orgApi
          .getMyOrg()
          .then((detail) =>
            detail.members?.forEach((m) =>
              found.set(m.userId, {
                userId: m.userId,
                name: m.name,
                avatarUrl: m.avatarUrl,
              }),
            ),
          )
          .catch(() => {}),
        orgApi
          .getMyGuild()
          .then((detail) =>
            detail.members?.forEach((m) =>
              found.set(m.userId, {
                userId: m.userId,
                name: m.name,
                avatarUrl: m.avatarUrl ?? null,
              }),
            ),
          )
          .catch(() => {}),
      ]);
      setMembers([...found.values()]);
    })();
  }, [visible]);

  const filtered = useMemo(() => {
    if (!members) return [];
    const q = query.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) => m.name.toLowerCase().includes(q));
  }, [members, query]);

  const onSave = async () => {
    if (!picked) return;
    setSaving(true);
    try {
      const row = await staffApi.assignStaff(picked.userId, role);
      onAssigned(row);
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not assign role'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={staticStyles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.sheetTitle}>Assign Role</Text>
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
                      <ChannelAvatar
                        uri={m.avatarUrl}
                        size={32}
                        fallback={initials(m.name)}
                        previewable={false}
                      />
                      <Text style={styles.rowName}>{m.name}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              )}
            </>
          ) : (
            <>
              <View style={staticStyles.pickedRow}>
                <ChannelAvatar
                  uri={picked.avatarUrl}
                  size={36}
                  fallback={initials(picked.name)}
                  previewable={false}
                />
                <Text style={styles.rowName}>{picked.name}</Text>
                <Pressable onPress={() => setPicked(null)} hitSlop={8}>
                  <Text style={styles.changeLink}>Change</Text>
                </Pressable>
              </View>
              <Text style={styles.section}>Role</Text>
              <View style={staticStyles.roleChips}>
                {(['MANAGER', 'EDITOR'] as const).map((value) => {
                  const active = role === value;
                  return (
                    <SoftPressable
                      key={value}
                      onPress={() => setRole(value)}
                      style={[styles.chip, active && styles.chipActive]}
                      pressScale={0.96}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.chipText, active && styles.chipTextActive]}>
                        {value === 'MANAGER' ? 'Manager' : 'Editor'}
                      </Text>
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
                <Text style={styles.saveBtnText}>{saving ? 'Saving…' : 'Save'}</Text>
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
  addRow: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4 },
  content: { paddingHorizontal: 16, paddingBottom: 24 },
  sectionBlock: { marginTop: 8 },
  flex: { flex: 1, minWidth: 0 },
  nameRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 6,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end' as const,
  },
  memberList: { maxHeight: 280 },
  pickedRow: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 10,
    marginBottom: 12,
  },
  roleChips: {
    flexDirection: 'row' as const,
    gap: 8,
    marginBottom: 16,
  },
  closeRow: { alignItems: 'center' as const, marginTop: 12 },
  disabled: { opacity: 0.6 },
};

function screenStyles(c: ThemeColors) {
  return {
    addText: { color: c.link, fontWeight: '700' as const, fontSize: 14 },
    section: {
      color: c.textMuted,
      fontSize: 11,
      fontWeight: '700' as const,
      textTransform: 'uppercase' as const,
      letterSpacing: 0.6,
      marginBottom: 8,
      marginTop: 8,
    },
    row: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 10,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    rowName: { color: c.text, fontSize: 14, fontWeight: '700' as const, flexShrink: 1 },
    rowSub: { color: c.textMuted, fontSize: 12, marginTop: 1 },
    empty: {
      color: c.textMuted,
      fontSize: 13,
      textAlign: 'center' as const,
      paddingVertical: 24,
    },
    sheet: {
      backgroundColor: c.glassFillStrong,
      borderTopLeftRadius: 20,
      borderTopRightRadius: 20,
      padding: 20,
      maxHeight: '80%' as const,
    },
    sheetTitle: {
      color: c.text,
      fontSize: 17,
      fontWeight: '800' as const,
      marginBottom: 12,
    },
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
    saveBtn: {
      backgroundColor: c.chrome,
      borderRadius: 12,
      paddingVertical: 12,
      alignItems: 'center' as const,
    },
    saveBtnText: { color: c.chromeInk, fontWeight: '800' as const, fontSize: 15 },
  };
}
