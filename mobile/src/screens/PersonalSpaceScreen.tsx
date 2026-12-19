import React, { useCallback, useEffect, useState } from 'react';
import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as usersApi from '../api/users';
import { PersonalLink } from '../api/types';
import { apiErrorMessage } from '../api/apiErrorMessage';
import { Screen } from '../brand/Screen';
import { ButtonLabel } from '../ui/ButtonLabel';
import { IconActionButton } from '../ui/IconActionButton';
import { SkeletonList } from '../ui/Skeleton';
import { SoftPressable } from '../ui/SoftPressable';
import { AppIcon } from '../ui/AppIcon';
import { emitToast } from '../ui/toastBus';
import { ThemeColors } from '../theme';
import { useTheme } from '../theme/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';

function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/**
 * Personal Space — a private list of links each user keeps for themselves
 * (notes, drive folders, socials, whatever). Settings → Account → Personal Space.
 */
export function PersonalSpaceScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [links, setLinks] = useState<PersonalLink[] | null>(null);
  const [editing, setEditing] = useState<PersonalLink | 'new' | null>(null);
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await usersApi.listPersonalLinks();
      setLinks(data);
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not load your links'));
      setLinks([]);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openAdd = () => {
    setLabel('');
    setUrl('');
    setEditing('new');
  };

  const openEdit = (link: PersonalLink) => {
    setLabel(link.label);
    setUrl(link.url);
    setEditing(link);
  };

  const onSave = async () => {
    const trimmedLabel = label.trim();
    const normalizedUrl = normalizeUrl(url);
    if (!trimmedLabel || !normalizedUrl) return;
    setBusy(true);
    try {
      if (editing === 'new') {
        await usersApi.addPersonalLink(trimmedLabel, normalizedUrl);
      } else if (editing) {
        await usersApi.updatePersonalLink(editing.id, trimmedLabel, normalizedUrl);
      }
      setEditing(null);
      await load();
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not save this link'));
    } finally {
      setBusy(false);
    }
  };

  const onRemove = async (link: PersonalLink) => {
    try {
      await usersApi.removePersonalLink(link.id);
      setLinks((prev) => prev?.filter((l) => l.id !== link.id) ?? prev);
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not remove this link'));
    }
  };

  const onOpen = (link: PersonalLink) => {
    void Linking.openURL(link.url).catch(() => emitToast('Could not open that link'));
  };

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.sectionLabel}>Your Links</Text>
        {links === null ? (
          <SkeletonList count={3} avatar={false} />
        ) : links.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyHint}>
              Nothing saved yet — add a link below.
            </Text>
          </View>
        ) : (
          <View style={styles.group}>
            {links.map((link, i) => (
              <View
                key={link.id}
                style={[
                  styles.row,
                  i === links.length - 1 ? null : styles.rowBorder,
                ]}
              >
                <Pressable
                  style={styles.rowTap}
                  onPress={() => onOpen(link)}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${link.label}`}
                >
                  <View style={styles.iconWrap}>
                    <AppIcon name="globe-outline" size={18} color={colors.icon} />
                  </View>
                  <View style={styles.rowBody}>
                    <Text style={styles.rowLabel} numberOfLines={1}>
                      {link.label}
                    </Text>
                    <Text style={styles.rowSub} numberOfLines={1}>
                      {link.url}
                    </Text>
                  </View>
                </Pressable>
                <IconActionButton
                  icon="pencil-outline"
                  label={`Edit ${link.label}`}
                  tooltip="Edit"
                  onPress={() => openEdit(link)}
                />
                <IconActionButton
                  icon="trash-outline"
                  label={`Remove ${link.label}`}
                  tooltip="Remove"
                  danger
                  onPress={() => void onRemove(link)}
                />
              </View>
            ))}
          </View>
        )}

        <SoftPressable
          style={styles.addBtn}
          onPress={openAdd}
          pressScale={0.98}
          accessibilityLabel="Add a link"
        >
          <ButtonLabel icon="add-circle" color={colors.chromeInk}>
            Add Link
          </ButtonLabel>
        </SoftPressable>
      </ScrollView>

      <Modal
        visible={editing !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setEditing(null)}
      >
        <View style={styles.modalRoot}>
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => setEditing(null)}
            accessibilityLabel="Close"
          />
          <View style={styles.modalPanel}>
            <Text style={styles.modalHeading}>
              {editing === 'new' ? 'Add Link' : 'Edit Link'}
            </Text>
            <TextInput
              style={styles.field}
              placeholder="Label (e.g. My Drive)"
              placeholderTextColor={colors.textDim}
              value={label}
              onChangeText={setLabel}
              autoCapitalize="words"
              editable={!busy}
            />
            <TextInput
              style={styles.field}
              placeholder="https://…"
              placeholderTextColor={colors.textDim}
              value={url}
              onChangeText={setUrl}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              editable={!busy}
            />
            <SoftPressable
              style={[
                styles.saveBtn,
                (!label.trim() || !url.trim() || busy) ? styles.btnDisabled : null,
              ]}
              disabled={!label.trim() || !url.trim() || busy}
              onPress={onSave}
              pressScale={0.98}
            >
              <ButtonLabel icon="save">{busy ? 'Saving…' : 'Save'}</ButtonLabel>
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
    sectionLabel: {
      color: c.textMuted,
      fontSize: 12,
      fontWeight: '700' as const,
      letterSpacing: 0.6,
      textTransform: 'uppercase' as const,
      marginBottom: 8,
      marginLeft: 4,
    },
    emptyWrap: {
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 14,
      padding: 20,
      alignItems: 'center' as const,
    },
    emptyHint: {
      color: c.textMuted,
      fontSize: 14,
      textAlign: 'center' as const,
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
      gap: 6,
      paddingVertical: 10,
      paddingHorizontal: 10,
    },
    rowTap: {
      flex: 1,
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 12,
      minWidth: 0,
    },
    rowBorder: {
      borderBottomWidth: 1,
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
      backgroundColor: c.surface,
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
    addBtn: {
      marginTop: 16,
      backgroundColor: c.chrome,
      borderRadius: 12,
      paddingVertical: 14,
      alignItems: 'center' as const,
    },
    modalRoot: {
      flex: 1,
      justifyContent: 'center' as const,
      padding: 24,
    },
    modalBackdrop: {
      position: 'absolute' as const,
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      backgroundColor: 'rgba(0,0,0,0.55)',
    },
    modalPanel: {
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.glassFillStrong,
      padding: 16,
    },
    modalHeading: {
      color: c.text,
      fontSize: 16,
      fontWeight: '700' as const,
      marginBottom: 12,
    },
    field: {
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: c.text,
      fontSize: 15,
      marginBottom: 12,
    },
    saveBtn: {
      backgroundColor: c.chrome,
      borderRadius: 12,
      paddingVertical: 12,
      alignItems: 'center' as const,
    },
    btnDisabled: {
      opacity: 0.5,
    },
  };
}
