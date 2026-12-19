import React, { useEffect, useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  listStatusContacts,
  saveStatusPrivacy,
  type StatusAudienceMode,
  type StatusContact,
  type StatusPrivacy,
} from '../../api/status';
import { apiErrorMessage } from '../../api/apiErrorMessage';
import { ThemeColors } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { AppIcon } from '../../ui/AppIcon';
import { SoftPressable } from '../../ui/SoftPressable';
import { emitToast } from '../../ui/toastBus';

type Props = {
  visible: boolean;
  privacy: StatusPrivacy;
  onClose: () => void;
  onSaved: (privacy: StatusPrivacy) => void;
};

export function StatusPrivacyModal({ visible, privacy, onClose, onSaved }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(privacyStyles);
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState(privacy);
  const [contacts, setContacts] = useState<StatusContact[]>([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setDraft(privacy);
    void listStatusContacts()
      .then(setContacts)
      .catch((err) => emitToast(apiErrorMessage(err, 'Could not load contacts')));
  }, [privacy, visible]);

  const save = async () => {
    setBusy(true);
    try {
      const next = await saveStatusPrivacy(draft);
      onSaved(next);
      emitToast('Privacy saved for new statuses');
      onClose();
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not save privacy'));
    } finally {
      setBusy(false);
    }
  };

  const filtered = contacts.filter((c) =>
    `${c.name} ${c.inGameName ?? ''}`.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.root, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.head}>
          <SoftPressable onPress={onClose} accessibilityLabel="Close privacy">
            <AppIcon name="close" size={22} color={colors.text} />
          </SoftPressable>
          <Text style={styles.title}>Status Privacy</Text>
          <View style={{ width: 22 }} />
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          <Text style={styles.hint}>
            These defaults apply to new statuses. Existing updates keep the audience they were posted with.
          </Text>
          {(
            [
              ['CONTACTS', 'My Contacts'],
              ['CONTACTS_EXCEPT', 'My Contacts Except'],
              ['ONLY_SHARE_WITH', 'Only Share With'],
            ] as Array<[StatusAudienceMode, string]>
          ).map(([mode, label]) => (
            <SoftPressable
              key={mode}
              style={styles.option}
              onPress={() => setDraft((cur) => ({ ...cur, mode }))}
            >
              <Text style={styles.optionLabel}>{label}</Text>
              <Text style={styles.check}>{draft.mode === mode ? '✓' : ''}</Text>
            </SoftPressable>
          ))}
          {draft.mode !== 'CONTACTS' ? (
            <>
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search contacts"
                placeholderTextColor={colors.textMuted}
                style={styles.search}
              />
              {filtered.map((contact) => {
                const selected = draft.audienceUserIds.includes(contact.userId);
                return (
                  <SoftPressable
                    key={contact.userId}
                    style={styles.option}
                    onPress={() =>
                      setDraft((cur) => ({
                        ...cur,
                        audienceUserIds: selected
                          ? cur.audienceUserIds.filter((id) => id !== contact.userId)
                          : [...cur.audienceUserIds, contact.userId],
                      }))
                    }
                  >
                    <Text style={styles.optionLabel}>{contact.name}</Text>
                    <Text style={styles.check}>{selected ? '✓' : ''}</Text>
                  </SoftPressable>
                );
              })}
            </>
          ) : null}

          {(
            [
              ['hideReadReceipts', 'Hide read receipts'],
              ['notifyNewStatus', 'New status notifications'],
              ['notifyMentions', 'Mention notifications'],
              ['notifyReactions', 'Reaction notifications'],
              ['notifyReplies', 'Reply notifications'],
            ] as Array<[keyof StatusPrivacy, string]>
          ).map(([key, label]) => (
            <View key={key} style={styles.option}>
              <Text style={styles.optionLabel}>{label}</Text>
              <Switch
                value={Boolean(draft[key])}
                onValueChange={(value) =>
                  setDraft((cur) => ({ ...cur, [key]: value }))
                }
              />
            </View>
          ))}

          <SoftPressable style={styles.save} onPress={() => void save()} disabled={busy}>
            <Text style={styles.saveLabel}>{busy ? 'Saving…' : 'Save'}</Text>
          </SoftPressable>
        </ScrollView>
      </View>
    </Modal>
  );
}

function privacyStyles(c: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: c.bg },
    head: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingBottom: 12,
    },
    title: { color: c.text, fontWeight: '800', fontSize: 17 },
    body: { paddingHorizontal: 18, paddingBottom: 24, gap: 8 },
    hint: { color: c.textMuted, lineHeight: 20, marginBottom: 8 },
    option: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 14,
      paddingHorizontal: 12,
      paddingVertical: 12,
    },
    optionLabel: { color: c.text, fontWeight: '700', flex: 1 },
    check: { color: c.link, fontWeight: '800', width: 20 },
    search: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: c.text,
    },
    save: {
      marginTop: 8,
      backgroundColor: c.chrome,
      borderRadius: 16,
      paddingVertical: 14,
      alignItems: 'center',
    },
    saveLabel: { color: c.chromeInk, fontWeight: '800' },
  });
}
