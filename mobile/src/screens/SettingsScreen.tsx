import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Constants from 'expo-constants';
import * as Application from 'expo-application';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useAuth } from '../auth/AuthContext';
import { MainStackParamList } from '../navigation/types';
import { Screen } from '../brand/Screen';
import { ChannelAvatar } from './chat/ChannelAvatar';
import {
  THEME_PREFERENCE_OPTIONS,
  ThemeColors,
  ThemePreference,
} from '../theme';
import { useTheme } from '../theme/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { AppIcon, AppIconName } from '../ui/AppIcon';
import { SoftPressable } from '../ui/SoftPressable';
import {
  DATE_FORMAT_OPTIONS,
  TIME_FORMAT_OPTIONS,
  DateFormatId,
  TimeFormatId,
} from '../datetime/formats';
import { useDateTimeFormat } from '../datetime/DateTimeFormatContext';
import {
  exportLocalBackup,
  importLocalBackup,
} from '../chat/localDb';
import {
  parseChatBackupJson,
  pickChatBackupJson,
  saveChatBackupFile,
} from '../chat/chatBackupFile';
import { DEFERRED_CHAT_FEATURES } from '../chat/statusStories';
import { emitToast } from '../ui/toastBus';
import { apiErrorMessage } from '../api/apiErrorMessage';
import { opaqueDialogColor } from '../ui/dialogSurface';
import { useSectionLayout } from '../layout/SectionLayoutContext';
import {
  SECTION_LAYOUT_OPTIONS,
  SectionLayoutId,
} from '../layout/sectionLayout';

type Props = NativeStackScreenProps<MainStackParamList, 'Settings'>;

type RowProps = {
  icon: AppIconName;
  label: string;
  subtitle?: string;
  value?: string;
  onPress: () => void;
  last?: boolean;
};

function SettingsRow({
  icon,
  label,
  subtitle,
  value,
  onPress,
  last,
}: RowProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <SoftPressable
      style={[styles.row, last ? null : styles.rowBorder]}
      onPress={onPress}
      pressScale={0.98}
    >
      <View style={[styles.iconWrap, { backgroundColor: colors.surface }]}>
        <AppIcon name={icon} size={20} color={colors.icon} />
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.rowLabel}>{label}</Text>
        {subtitle ? <Text style={styles.rowSub}>{subtitle}</Text> : null}
      </View>
      {value ? <Text style={styles.rowValue}>{value}</Text> : null}
      <Text style={styles.chevron}>›</Text>
    </SoftPressable>
  );
}

function appVersion(): string {
  return (
    Application.nativeApplicationVersion ??
    Constants.expoConfig?.version ??
    '1.0.0'
  );
}

/**
 * Unified Settings hub — profile card + Account / Preferences / Support
 * groups. Gear opens this instead of the old dropdown.
 */
export function SettingsScreen({ navigation }: Props) {
  const { user, logout } = useAuth();
  const { colors, preference, setTheme, themeId } = useTheme();
  const { dateFormat, timeFormat, setDateFormat, setTimeFormat } =
    useDateTimeFormat();
  const { layout, setLayout } = useSectionLayout();
  const styles = useThemedStyles(makeStyles);
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [dateTimePickerOpen, setDateTimePickerOpen] = useState(false);
  const [layoutPickerOpen, setLayoutPickerOpen] = useState(false);
  const [infoDialog, setInfoDialog] = useState<{
    title: string;
    message: string;
  } | null>(null);
  const [chatBackupBusy, setChatBackupBusy] = useState(false);

  const themeLabel =
    THEME_PREFERENCE_OPTIONS.find((o) => o.id === preference)?.label ??
    'Black';
  const dateLabel =
    DATE_FORMAT_OPTIONS.find((o) => o.id === dateFormat)?.label ?? 'DD/MM/YYYY';
  const timeLabel =
    TIME_FORMAT_OPTIONS.find((o) => o.id === timeFormat)?.label ?? '12-Hour';
  const layoutLabel =
    SECTION_LAYOUT_OPTIONS.find((o) => o.id === layout)?.label ?? 'Icon Rail';

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.profileCard}>
          <ChannelAvatar
            uri={user?.avatarUrl}
            size={64}
            fallback={(user?.name?.trim()?.[0] ?? '?').toUpperCase()}
            previewable={false}
          />
          <View style={styles.profileText}>
            <Text style={styles.profileName} numberOfLines={1}>
              {user?.name ?? 'Player'}
            </Text>
            <Text style={styles.profileEmail} numberOfLines={1}>
              {user?.email ?? ''}
            </Text>
          </View>
          <SoftPressable
            style={styles.editBtn}
            onPress={() => navigation.navigate('Profile', { edit: true })}
            pressScale={0.97}
            accessibilityLabel="Edit Profile"
          >
            <AppIcon name="pencil-outline" size={16} color={colors.chromeInk} />
            <Text style={styles.editBtnText}>Edit</Text>
          </SoftPressable>
        </View>

        <Text style={styles.sectionLabel}>Account</Text>
        <View style={styles.group}>
          <SettingsRow
            icon="shield-outline"
            label="Account Settings"
            onPress={() => navigation.navigate('AccountSettings')}
          />
          <SettingsRow
            icon="phone-portrait-outline"
            label="Permissions"
            onPress={() => navigation.navigate('Permissions')}
          />
          <SettingsRow
            icon="share-social-outline"
            label="My Social Handles"
            subtitle="WhatsApp, Instagram, Discord, and more"
            onPress={() =>
              navigation.navigate('Profile', { edit: true, tab: 'social' })
            }
          />
          <SettingsRow
            icon="globe-outline"
            label="Personal Space"
            subtitle="Save your own links, privately"
            onPress={() => navigation.navigate('PersonalSpace')}
          />
          <SettingsRow
            icon="ban"
            label="Blocked users"
            subtitle="Unblock people you blocked from DMs"
            onPress={() => navigation.navigate('BlockedUsers')}
            last
          />
        </View>

        <Text style={styles.sectionLabel}>Preferences</Text>
        <View style={styles.group}>
          <SettingsRow
            icon="settings-outline"
            label="Theme"
            value={themeLabel}
            onPress={() => setThemePickerOpen(true)}
          />
          <SettingsRow
            icon="alarm-outline"
            label="Date & Time Format"
            value={`${dateLabel} · ${timeLabel}`}
            onPress={() => setDateTimePickerOpen(true)}
          />
          <SettingsRow
            icon="home-outline"
            label="Section Layout"
            subtitle="Icon Rail or Classic Sidebar"
            value={layoutLabel}
            onPress={() => setLayoutPickerOpen(true)}
            last
          />
        </View>

        <Text style={styles.sectionLabel}>Chats</Text>
        <View style={styles.group}>
          <SettingsRow
            icon="download-outline"
            label="Export chat backup"
            subtitle="Save a JSON file you can restore later"
            onPress={() => {
              if (chatBackupBusy) return;
              void (async () => {
                setChatBackupBusy(true);
                try {
                  const backup = await exportLocalBackup();
                  if (!backup) {
                    emitToast('Backup not available on this device');
                    return;
                  }
                  const saved = await saveChatBackupFile(JSON.stringify(backup));
                  if (saved.status !== 'saved') return;
                  emitToast(
                    backup.messages.length === 1
                      ? 'Saved 1 message'
                      : `Saved ${backup.messages.length} messages`,
                  );
                } catch (err) {
                  emitToast(apiErrorMessage(err, 'Could not save chat backup'));
                } finally {
                  setChatBackupBusy(false);
                }
              })();
            }}
          />
          <SettingsRow
            icon="cloud-upload-outline"
            label="Restore chat backup"
            subtitle="Pick the exported JSON file"
            onPress={() => {
              if (chatBackupBusy) return;
              void (async () => {
                setChatBackupBusy(true);
                try {
                  const raw = await pickChatBackupJson();
                  if (raw == null) return;
                  const parsed = parseChatBackupJson(raw);
                  const result = await importLocalBackup(
                    parsed as Parameters<typeof importLocalBackup>[0],
                  );
                  emitToast(`Restored ${result.imported} messages`);
                } catch (err) {
                  emitToast(apiErrorMessage(err, 'Restore failed'));
                } finally {
                  setChatBackupBusy(false);
                }
              })();
            }}
            last
          />
        </View>

        <Text style={styles.sectionLabel}>Coming later</Text>
        <View style={styles.group}>
          {DEFERRED_CHAT_FEATURES.map((feat, idx) => (
            <SettingsRow
              key={feat.id}
              icon="information-circle-outline"
              label={feat.title}
              subtitle={feat.blurb}
              onPress={() =>
                setInfoDialog({
                  title: feat.title,
                  message: `${feat.blurb}\n\nNot shipping yet.`,
                })
              }
              last={idx === DEFERRED_CHAT_FEATURES.length - 1}
            />
          ))}
        </View>

        <Text style={styles.sectionLabel}>Support</Text>
        <View style={styles.group}>
          <SettingsRow
            icon="book-outline"
            label="Help & Support"
            onPress={() => navigation.navigate('HelpSupport')}
          />
          <SettingsRow
            icon="information-circle-outline"
            label="About"
            subtitle="Version, legal & publisher"
            value={`v${appVersion()}`}
            onPress={() => navigation.navigate('About')}
            last
          />
        </View>

        <SoftPressable
          style={styles.logoutBtn}
          onPress={() => logout()}
          pressScale={0.97}
          accessibilityLabel="Logout"
        >
          <AppIcon name="log-out" size={18} color={colors.danger} />
          <Text style={styles.logoutText}>Log Out</Text>
        </SoftPressable>
      </ScrollView>

      <Modal
        visible={infoDialog !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setInfoDialog(null)}
        statusBarTranslucent
      >
        <View style={styles.infoBackdrop}>
          <View
            style={[
              styles.infoCard,
              {
                backgroundColor: opaqueDialogColor(themeId),
                borderColor: colors.glassBorder,
              },
            ]}
            accessibilityViewIsModal
          >
            <Text style={[styles.infoTitle, { color: colors.text }]}>
              {infoDialog?.title}
            </Text>
            <Text style={[styles.infoMessage, { color: colors.textMuted }]}>
              {infoDialog?.message}
            </Text>
            <Pressable
              style={({ pressed }) => [
                styles.infoButton,
                { backgroundColor: colors.chrome },
                pressed && { opacity: 0.75 },
              ]}
              onPress={() => setInfoDialog(null)}
              accessibilityRole="button"
              accessibilityLabel="OK"
            >
              <Text style={[styles.infoButtonText, { color: colors.chromeInk }]}>
                OK
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal
        visible={themePickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setThemePickerOpen(false)}
      >
        <View style={styles.modalRoot}>
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => setThemePickerOpen(false)}
            accessibilityLabel="Close Theme Picker"
          />
          <View style={styles.modalPanel}>
            <Text style={styles.modalHeading}>Theme</Text>
            {THEME_PREFERENCE_OPTIONS.map((opt) => {
              const active = preference === opt.id;
              return (
                <SoftPressable
                  key={opt.id}
                  style={styles.themeRow}
                  onPress={() => {
                    setTheme(opt.id as ThemePreference);
                    setThemePickerOpen(false);
                  }}
                  pressScale={0.97}
                >
                  <View
                    style={[
                      styles.themeSwatch,
                      {
                        backgroundColor: opt.swatch,
                        borderColor: colors.border,
                      },
                    ]}
                  />
                  <Text style={styles.themeLabel}>{opt.label}</Text>
                  {active ? (
                    <Text style={[styles.themeCheck, { color: colors.link }]}>
                      ✓
                    </Text>
                  ) : null}
                </SoftPressable>
              );
            })}
          </View>
        </View>
      </Modal>

      <Modal
        visible={layoutPickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setLayoutPickerOpen(false)}
      >
        <View style={styles.modalRoot}>
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => setLayoutPickerOpen(false)}
            accessibilityLabel="Close Section Layout Picker"
          />
          <View style={styles.modalPanel}>
            <Text style={styles.modalHeading}>Section Layout</Text>
            {SECTION_LAYOUT_OPTIONS.map((opt) => {
              const active = layout === opt.id;
              return (
                <SoftPressable
                  key={opt.id}
                  style={styles.themeRow}
                  onPress={() => {
                    setLayout(opt.id as SectionLayoutId);
                    setLayoutPickerOpen(false);
                  }}
                  pressScale={0.97}
                >
                  <View style={styles.rowBody}>
                    <Text style={styles.themeLabel}>{opt.label}</Text>
                    <Text style={styles.rowSub}>{opt.detail}</Text>
                  </View>
                  {active ? (
                    <Text style={[styles.themeCheck, { color: colors.link }]}>
                      ✓
                    </Text>
                  ) : null}
                </SoftPressable>
              );
            })}
          </View>
        </View>
      </Modal>

      <Modal
        visible={dateTimePickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setDateTimePickerOpen(false)}
      >
        <View style={styles.modalRoot}>
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => setDateTimePickerOpen(false)}
            accessibilityLabel="Close Date Time Picker"
          />
          <View style={styles.modalPanel}>
            <Text style={styles.modalHeading}>Date Format</Text>
            {DATE_FORMAT_OPTIONS.map((opt) => {
              const active = dateFormat === opt.id;
              return (
                <SoftPressable
                  key={opt.id}
                  style={styles.themeRow}
                  onPress={() => setDateFormat(opt.id as DateFormatId)}
                  pressScale={0.97}
                >
                  <Text style={styles.themeLabel}>{opt.label}</Text>
                  {active ? (
                    <Text style={[styles.themeCheck, { color: colors.link }]}>
                      ✓
                    </Text>
                  ) : null}
                </SoftPressable>
              );
            })}
            <Text style={[styles.modalHeading, { marginTop: 8 }]}>
              Time Format
            </Text>
            {TIME_FORMAT_OPTIONS.map((opt) => {
              const active = timeFormat === opt.id;
              return (
                <SoftPressable
                  key={opt.id}
                  style={styles.themeRow}
                  onPress={() => setTimeFormat(opt.id as TimeFormatId)}
                  pressScale={0.97}
                >
                  <Text style={styles.themeLabel}>{opt.label}</Text>
                  {active ? (
                    <Text style={[styles.themeCheck, { color: colors.link }]}>
                      ✓
                    </Text>
                  ) : null}
                </SoftPressable>
              );
            })}
            <SoftPressable
              style={styles.doneRow}
              onPress={() => setDateTimePickerOpen(false)}
              pressScale={0.97}
            >
              <Text style={[styles.themeLabel, { color: colors.link }]}>
                Done
              </Text>
            </SoftPressable>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

function makeStyles(c: ThemeColors) {
  return {
    content: {
      padding: 16,
      paddingBottom: 40,
    },
    profileCard: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 12,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 14,
      padding: 14,
      marginBottom: 8,
    },
    profileText: {
      flex: 1,
      gap: 2,
      minWidth: 0,
    },
    profileName: {
      color: c.text,
      fontSize: 17,
      fontWeight: '700' as const,
    },
    profileEmail: {
      color: c.textMuted,
      fontSize: 13,
    },
    editBtn: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 6,
      backgroundColor: c.chrome,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 10,
    },
    editBtnText: {
      color: c.chromeInk,
      fontWeight: '700' as const,
      fontSize: 13,
    },
    sectionLabel: {
      color: c.textMuted,
      fontSize: 12,
      fontWeight: '700' as const,
      letterSpacing: 0.6,
      textTransform: 'uppercase' as const,
      marginTop: 18,
      marginBottom: 8,
      marginLeft: 4,
    },
    group: {
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 14,
      overflow: 'hidden' as const,
    },
    row: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 12,
      paddingVertical: 14,
      paddingHorizontal: 12,
    },
    rowBorder: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.border,
    },
    iconWrap: {
      width: 36,
      height: 36,
      borderRadius: 10,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      borderWidth: 1,
      borderColor: c.border,
    },
    rowBody: {
      flex: 1,
      gap: 2,
      minWidth: 0,
    },
    rowLabel: {
      color: c.text,
      fontSize: 15,
      fontWeight: '600' as const,
    },
    rowSub: {
      color: c.textDim,
      fontSize: 12,
    },
    rowValue: {
      color: c.textMuted,
      fontSize: 13,
      marginRight: 2,
    },
    chevron: {
      color: c.textDim,
      fontSize: 22,
      fontWeight: '300' as const,
      lineHeight: 24,
    },
    logoutBtn: {
      marginTop: 28,
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      gap: 8,
      paddingVertical: 14,
    },
    logoutText: {
      color: c.danger,
      fontSize: 16,
      fontWeight: '700' as const,
    },
    infoBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.72)',
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      padding: 28,
    },
    infoCard: {
      width: '100%' as const,
      maxWidth: 340,
      borderRadius: 20,
      borderWidth: 1,
      padding: 24,
      gap: 12,
    },
    infoTitle: {
      fontSize: 20,
      fontWeight: '800' as const,
    },
    infoMessage: {
      fontSize: 14,
      lineHeight: 21,
      fontWeight: '500' as const,
    },
    infoButton: {
      marginTop: 8,
      alignSelf: 'flex-end' as const,
      minWidth: 88,
      paddingVertical: 11,
      paddingHorizontal: 20,
      borderRadius: 12,
      alignItems: 'center' as const,
    },
    infoButtonText: {
      fontSize: 15,
      fontWeight: '700' as const,
    },
    modalRoot: {
      flex: 1,
      justifyContent: 'center' as const,
      padding: 24,
    },
    modalBackdrop: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: 'rgba(0,0,0,0.55)',
    },
    modalPanel: {
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.glassFillStrong,
      paddingVertical: 8,
      overflow: 'hidden' as const,
    },
    modalHeading: {
      color: c.textMuted,
      fontSize: 12,
      fontWeight: '700' as const,
      letterSpacing: 0.6,
      textTransform: 'uppercase' as const,
      paddingHorizontal: 16,
      paddingTop: 10,
      paddingBottom: 6,
    },
    themeRow: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 12,
      paddingVertical: 12,
      paddingHorizontal: 16,
    },
    themeSwatch: {
      width: 22,
      height: 22,
      borderRadius: 8,
      borderWidth: 1,
    },
    themeLabel: {
      color: c.text,
      fontSize: 15,
      fontWeight: '600' as const,
      flex: 1,
    },
    themeCheck: {
      fontSize: 15,
      fontWeight: '800' as const,
    },
    doneRow: {
      paddingVertical: 14,
      paddingHorizontal: 16,
      alignItems: 'center' as const,
    },
  };
}
