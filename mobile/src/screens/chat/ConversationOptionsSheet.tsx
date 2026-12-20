import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  Pressable,
  StyleSheet,
  TextInput,
  ScrollView,
} from 'react-native';
import { ThemeColors } from '../../theme';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { useTheme } from '../../theme/ThemeContext';
import { AppIcon, AppIconName } from '../../ui/AppIcon';
import { runAfterModalDismiss } from '../../ui/runAfterModalDismiss';

type Props = {
  visible: boolean;
  title: string;
  muted: boolean;
  favourite?: boolean;
  onToggleFavourite?: () => void;
  /** DM peer — when set, nickname + delete-for-me are available. */
  peerUserId?: string | null;
  nickname?: string | null;
  onClose: () => void;
  onToggleMute: () => void;
  onSaveNickname?: (nickname: string | null) => void;
  /** 1:1 only — clears history for the caller, not the peer. */
  onDeleteChat?: () => void;
  /** Group (guild / team / org) — empties history for the caller only. */
  onClearChat?: () => void;
  /** DM peer block — hides their messages / stops DMs both ways server-side. */
  onBlockPeer?: () => void;
  /** Report peer (opens reason prompt upstream). */
  onReportPeer?: () => void;
};

function MenuRow({
  icon,
  label,
  onPress,
  colors,
  styles,
  danger,
}: {
  icon: AppIconName;
  label: string;
  onPress: () => void;
  colors: ThemeColors;
  styles: ReturnType<typeof sheetStyles>;
  danger?: boolean;
}) {
  return (
    <Pressable
      style={styles.menuRow}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <AppIcon
        name={icon}
        size={20}
        color={danger ? colors.danger : colors.icon}
      />
      <Text
        style={[styles.menuLabel, danger ? { color: colors.danger } : null]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Inbox long-press sheet: Mute + optional personal nickname / delete for a DM.
 */
export function ConversationOptionsSheet({
  visible,
  title,
  muted,
  favourite = false,
  onToggleFavourite,
  peerUserId,
  nickname,
  onClose,
  onToggleMute,
  onSaveNickname,
  onDeleteChat,
  onClearChat,
  onBlockPeer,
  onReportPeer,
}: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(sheetStyles);
  const [editingNick, setEditingNick] = useState(false);
  const [draft, setDraft] = useState(nickname ?? '');

  useEffect(() => {
    if (!visible) {
      setEditingNick(false);
      return;
    }
    setDraft(nickname ?? '');
  }, [visible, nickname]);

  const canNickname = !!peerUserId && !!onSaveNickname;
  const canDelete = !!peerUserId && !!onDeleteChat;
  const canClear = !peerUserId && !!onClearChat;
  const canBlock = !!peerUserId && !!onBlockPeer;
  const canReport = !!peerUserId && !!onReportPeer;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          style={[styles.sheet, { backgroundColor: colors.glassFillStrong }]}
          onPress={(e) => e.stopPropagation()}
        >
          <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
            {title}
          </Text>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {!editingNick ? (
              <>
                <MenuRow
                  icon={muted ? 'notifications-off' : 'notifications'}
                  label={muted ? 'Unmute' : 'Mute'}
                  onPress={() => {
                    onToggleMute();
                    onClose();
                  }}
                  colors={colors}
                  styles={styles}
                />
                {onToggleFavourite ? (
                  <MenuRow
                    icon="heart-outline"
                    label={
                      favourite ? 'Remove From Favourites' : 'Add To Favourites'
                    }
                    onPress={() => {
                      onToggleFavourite();
                      onClose();
                    }}
                    colors={colors}
                    styles={styles}
                  />
                ) : null}
                {canNickname ? (
                  <MenuRow
                    icon="pencil-outline"
                    label={nickname ? 'Edit Nickname' : 'Set Nickname'}
                    onPress={() => setEditingNick(true)}
                    colors={colors}
                    styles={styles}
                  />
                ) : null}
                {canBlock ? (
                  <MenuRow
                    icon="ban"
                    label="Block"
                    danger
                    onPress={() => {
                      onClose();
                      // Let this sheet's Modal finish closing before the
                      // themed confirm Modal opens (Android APK stacking).
                      runAfterModalDismiss(() => onBlockPeer?.());
                    }}
                    colors={colors}
                    styles={styles}
                  />
                ) : null}
                {canReport ? (
                  <MenuRow
                    icon="flag-outline"
                    label="Report"
                    danger
                    onPress={() => {
                      onClose();
                      runAfterModalDismiss(() => onReportPeer?.());
                    }}
                    colors={colors}
                    styles={styles}
                  />
                ) : null}
                {canDelete ? (
                  <MenuRow
                    icon="trash-outline"
                    label="Delete chat"
                    danger
                    onPress={() => {
                      onClose();
                      runAfterModalDismiss(() => onDeleteChat?.());
                    }}
                    colors={colors}
                    styles={styles}
                  />
                ) : null}
                {canClear ? (
                  <MenuRow
                    icon="trash-outline"
                    label="Clear chat"
                    danger
                    onPress={() => {
                      onClose();
                      runAfterModalDismiss(() => onClearChat?.());
                    }}
                    colors={colors}
                    styles={styles}
                  />
                ) : null}
              </>
            ) : (
              <View style={styles.nickBlock}>
                <Text style={[styles.nickHint, { color: colors.textMuted }]}>
                  Only you see this name. Use #Ace or any label you like.
                </Text>
                <TextInput
                  value={draft}
                  onChangeText={setDraft}
                  placeholder="#Nickname"
                  placeholderTextColor={colors.textMuted}
                  maxLength={32}
                  autoFocus
                  style={[
                    styles.nickInput,
                    {
                      color: colors.text,
                      borderColor: colors.border,
                      backgroundColor: colors.surface,
                    },
                  ]}
                />
                <View style={styles.nickActions}>
                  {nickname ? (
                    <Pressable
                      onPress={() => {
                        onSaveNickname?.(null);
                        onClose();
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="Clear nickname"
                    >
                      <Text style={[styles.nickAction, { color: '#e57373' }]}>
                        Clear
                      </Text>
                    </Pressable>
                  ) : (
                    <View />
                  )}
                  <View style={styles.nickActionsRight}>
                    <Pressable
                      onPress={() => setEditingNick(false)}
                      accessibilityRole="button"
                      accessibilityLabel="Cancel"
                    >
                      <Text
                        style={[styles.nickAction, { color: colors.textMuted }]}
                      >
                        Cancel
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        const next = draft.trim();
                        onSaveNickname?.(next || null);
                        onClose();
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="Save nickname"
                    >
                      <Text style={[styles.nickAction, { color: colors.link }]}>
                        Save
                      </Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function sheetStyles(colors: ThemeColors) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.55)',
      justifyContent: 'flex-end',
    },
    sheet: {
      borderTopLeftRadius: 16,
      borderTopRightRadius: 16,
      paddingTop: 16,
      paddingBottom: 28,
      paddingHorizontal: 8,
      maxHeight: '70%',
    },
    title: {
      fontWeight: '700',
      fontSize: 16,
      paddingHorizontal: 16,
      paddingBottom: 8,
    },
    menuRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      paddingHorizontal: 16,
      paddingVertical: 14,
    },
    menuLabel: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '600',
    },
    nickBlock: {
      paddingHorizontal: 16,
      paddingVertical: 8,
      gap: 10,
    },
    nickHint: {
      fontSize: 13,
      lineHeight: 18,
    },
    nickInput: {
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 15,
    },
    nickActions: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 4,
    },
    nickActionsRight: {
      flexDirection: 'row',
      gap: 18,
    },
    nickAction: {
      fontWeight: '700',
      fontSize: 15,
    },
  });
}
