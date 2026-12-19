import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ImageSourcePropType,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as orgApi from '../api/org';
import { OrgSocialHandles } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { MainStackParamList } from '../navigation/types';
import { Screen } from '../brand/Screen';
import { SoftPressable } from '../ui/SoftPressable';
import { MarqueeText } from '../ui/MarqueeText';
import { AppIcon } from '../ui/AppIcon';
import { CopyButton } from './profile/CopyButton';
import { ThemeColors } from '../theme';
import { useTheme } from '../theme/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { emitToast } from '../ui/toastBus';
import {
  openSocialUrl,
  SocialOpenPlatform,
} from '../lib/openSocialUrl';

const DISCORD_QR = require('../../assets/sacred-discord-qr.jpg');
const INSTAGRAM_QR = require('../../assets/sacred-instagram-qr.jpg');

/** Sacred QR assets only apply when the org still uses these exact links. */
const SACRED_IG = 'https://www.instagram.com/sacredesportss';
const SACRED_DISCORD = 'https://discord.gg/mUES4kcAE';

type Props = NativeStackScreenProps<MainStackParamList, 'SocialHandles'>;

type FieldKey = keyof OrgSocialHandles;

type SocialContact = {
  key: SocialOpenPlatform;
  field: FieldKey;
  label: string;
  placeholder: string;
};

const SOCIAL_FIELDS: SocialContact[] = [
  {
    key: 'email',
    field: 'contactEmail',
    label: 'Email',
    placeholder: 'org@example.com',
  },
  {
    key: 'instagram',
    field: 'instagramUrl',
    label: 'Instagram',
    placeholder: 'https://instagram.com/username',
  },
  {
    key: 'discord',
    field: 'discordUrl',
    label: 'Discord',
    placeholder: 'https://discord.gg/invite',
  },
  {
    key: 'youtube',
    field: 'youtubeUrl',
    label: 'YouTube',
    placeholder: 'https://youtube.com/@channel',
  },
  {
    key: 'kick',
    field: 'kickUrl',
    label: 'Kick',
    placeholder: 'https://kick.com/username',
  },
  {
    key: 'telegram',
    field: 'telegramUrl',
    label: 'Telegram',
    placeholder: 'https://t.me/username',
  },
];

const EMPTY_HANDLES: OrgSocialHandles = {
  contactEmail: null,
  instagramUrl: null,
  discordUrl: null,
  youtubeUrl: null,
  kickUrl: null,
  telegramUrl: null,
};

function hrefFor(contact: SocialContact, value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  if (contact.key === 'email') return `mailto:${v}`;
  if (v.includes('http')) return v;
  return null;
}

async function openContact(contact: SocialContact, value: string) {
  const url = hrefFor(contact, value);
  if (!url) return;
  await openSocialUrl(url, contact.key);
}

type FullscreenQr = {
  label: string;
  title: string;
  source: ImageSourcePropType;
  href: string;
  linkLabel: string;
  platform: SocialOpenPlatform;
};

export function SocialHandlesScreen(_props: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(socialHandlesStyles);
  const { org } = useAuth();
  const [handles, setHandles] = useState<OrgSocialHandles>(EMPTY_HANDLES);
  const [isOwner, setIsOwner] = useState(false);
  const [orgName, setOrgName] = useState(org?.name ?? 'Your org');
  const [loading, setLoading] = useState(true);
  const [fullscreenQr, setFullscreenQr] = useState<FullscreenQr | null>(null);
  const [editing, setEditing] = useState<SocialContact | null>(null);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const detail = await orgApi.getMyOrg();
      setHandles(detail.socialHandles ?? EMPTY_HANDLES);
      setIsOwner(detail.isOwner);
      setOrgName(detail.name);
    } catch {
      emitToast('Could not load social handles');
      setHandles(EMPTY_HANDLES);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const openEdit = (contact: SocialContact) => {
    if (!isOwner) {
      emitToast('Only the org owner can edit social handles');
      return;
    }
    setEditing(contact);
    setDraft(handles[contact.field] ?? '');
  };

  const saveEdit = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      const next = await orgApi.updateOrgSocialHandles({
        [editing.field]: draft.trim(),
      });
      setHandles(next);
      setEditing(null);
      emitToast('Saved');
    } catch {
      emitToast('Could not save');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <Screen>
        <View style={staticStyles.center}>
          <ActivityIndicator color={colors.chrome} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <ScrollView
        style={staticStyles.scroll}
        contentContainerStyle={staticStyles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.subtitle}>
          {orgName} · org links for every member
          {isOwner ? ' · tap a row to edit' : ' · open or copy'}
        </Text>
        <View style={staticStyles.contactList}>
          {SOCIAL_FIELDS.map((contact) => {
            const value = (handles[contact.field] ?? '').trim();
            const filled = !!value;
            const igQr =
              contact.field === 'instagramUrl' && value === SACRED_IG
                ? {
                    title: '@SACREDESPORTSS',
                    source: INSTAGRAM_QR,
                    linkLabel: 'instagram.com/sacredesportss',
                  }
                : null;
            const discordQr =
              contact.field === 'discordUrl' && value === SACRED_DISCORD
                ? {
                    title: 'SACRED ESPORTS',
                    source: DISCORD_QR,
                    linkLabel: 'discord.gg/mUES4kcAE',
                  }
                : null;
            const qr = igQr ?? discordQr;

            return (
              <View key={contact.field} style={staticStyles.contactRow}>
                <View style={staticStyles.contactMain}>
                  <SoftPressable
                    onPress={() => {
                      if (filled) void openContact(contact, value);
                      else if (isOwner) openEdit(contact);
                    }}
                    disabled={!filled && !isOwner}
                    accessibilityRole="button"
                    accessibilityLabel={`${contact.label}${filled ? `: ${value}` : ' not set yet'}`}
                    pressScale={0.99}
                  >
                    <Text style={styles.contactLabel}>{contact.label}</Text>
                    <MarqueeText
                      style={
                        filled ? styles.contactValue : styles.contactEmpty
                      }
                      lineHeight={20}
                      autoPlay={filled && value.length > 28}
                    >
                      {filled
                        ? value
                        : isOwner
                          ? 'Add your link here'
                          : 'Not set'}
                    </MarqueeText>
                  </SoftPressable>
                </View>
                {qr ? (
                  <SoftPressable
                    onPress={() =>
                      setFullscreenQr({
                        label: contact.label,
                        title: qr.title,
                        source: qr.source,
                        href: value,
                        linkLabel: qr.linkLabel,
                        platform: contact.key,
                      })
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`View ${contact.label} QR full screen`}
                    pressScale={0.94}
                    style={staticStyles.qrChip}
                  >
                    <Image
                      source={qr.source}
                      style={staticStyles.qrChipImage}
                      resizeMode="cover"
                      accessibilityLabel={`${contact.label} QR preview`}
                    />
                  </SoftPressable>
                ) : null}
                {isOwner ? (
                  <Pressable
                    onPress={() => openEdit(contact)}
                    hitSlop={10}
                    accessibilityLabel={`Edit ${contact.label}`}
                    style={staticStyles.editSlot}
                  >
                    <AppIcon
                      name="pencil-outline"
                      size={18}
                      color={colors.icon}
                    />
                  </Pressable>
                ) : null}
                <View style={staticStyles.copySlot}>
                  <CopyButton value={value} />
                </View>
              </View>
            );
          })}
        </View>
      </ScrollView>

      <Modal
        visible={!!editing}
        transparent
        animationType="fade"
        onRequestClose={() => setEditing(null)}
      >
        <Pressable
          style={staticStyles.modalBackdrop}
          onPress={() => setEditing(null)}
        >
          <Pressable
            style={styles.modalCard}
            onPress={(e) => e.stopPropagation()}
          >
            <Text style={styles.modalTitle}>
              {editing ? `Edit ${editing.label}` : ''}
            </Text>
            <TextInput
              style={styles.input}
              value={draft}
              onChangeText={setDraft}
              placeholder={editing?.placeholder}
              placeholderTextColor={colors.textDim}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType={
                editing?.key === 'email' ? 'email-address' : 'url'
              }
            />
            <View style={staticStyles.modalActions}>
              <SoftPressable
                style={styles.cancelBtn}
                onPress={() => setEditing(null)}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </SoftPressable>
              <SoftPressable
                style={[styles.saveBtn, saving && { opacity: 0.6 }]}
                onPress={() => void saveEdit()}
                disabled={saving}
              >
                <Text style={styles.saveText}>
                  {saving ? 'Saving…' : 'Save'}
                </Text>
              </SoftPressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={!!fullscreenQr}
        transparent
        animationType="fade"
        onRequestClose={() => setFullscreenQr(null)}
      >
        <Pressable
          style={staticStyles.qrModalBackdrop}
          onPress={() => setFullscreenQr(null)}
          accessibilityRole="button"
          accessibilityLabel="Close QR"
        >
          <Pressable style={staticStyles.qrModalSheet} onPress={() => undefined}>
            {fullscreenQr ? (
              <>
                <Text style={styles.qrModalLabel}>{fullscreenQr.label}</Text>
                <Text style={styles.qrModalTitle}>{fullscreenQr.title}</Text>
                <View style={staticStyles.qrModalFrame}>
                  <Image
                    source={fullscreenQr.source}
                    style={staticStyles.qrModalImage}
                    resizeMode="contain"
                    accessibilityLabel={`${fullscreenQr.label} QR full screen`}
                  />
                </View>
                <SoftPressable
                  onPress={() =>
                    openSocialUrl(fullscreenQr.href, fullscreenQr.platform)
                  }
                  accessibilityRole="link"
                  accessibilityLabel={`Open ${fullscreenQr.label}`}
                  pressScale={0.99}
                >
                  <Text style={styles.qrModalLink}>{fullscreenQr.linkLabel}</Text>
                </SoftPressable>
                <SoftPressable
                  onPress={() => setFullscreenQr(null)}
                  style={staticStyles.qrModalClose}
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  pressScale={0.97}
                >
                  <Text style={styles.qrModalCloseText}>Close</Text>
                </SoftPressable>
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}

const staticStyles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: { flex: 1 },
  content: { padding: 20, paddingBottom: 48 },
  contactList: { gap: 10 },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingLeft: 14,
    paddingRight: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    overflow: 'hidden',
  },
  contactMain: {
    flex: 1,
    minWidth: 0,
    maxWidth: '100%',
    overflow: 'hidden',
    marginRight: 4,
  },
  qrChip: {
    width: 36,
    height: 36,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: 'rgba(201,204,209,0.4)',
    flexShrink: 0,
  },
  qrChipImage: { width: '100%', height: '100%' },
  editSlot: {
    width: 36,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copySlot: {
    width: 44,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    padding: 24,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 16,
  },
  qrModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.88)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  qrModalSheet: {
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
  },
  qrModalFrame: {
    width: '100%',
    aspectRatio: 1,
    maxWidth: 320,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#fff',
    padding: 16,
  },
  qrModalImage: { width: '100%', height: '100%' },
  qrModalClose: {
    marginTop: 12,
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
});

function socialHandlesStyles(c: ThemeColors) {
  return {
    subtitle: {
      color: c.textMuted,
      fontSize: 13,
      marginBottom: 14,
      lineHeight: 18,
    },
    contactLabel: {
      color: c.textDim,
      fontWeight: '700' as const,
      fontSize: 11,
      letterSpacing: 0.6,
      textTransform: 'uppercase' as const,
      marginBottom: 4,
    },
    contactValue: {
      color: c.text,
      fontWeight: '600' as const,
      fontSize: 14,
    },
    contactEmpty: {
      color: c.textDim,
      fontStyle: 'italic' as const,
      fontSize: 13,
    },
    // Opaque `bg` — `surface` is a glass tint and lets the list bleed through.
    modalCard: {
      backgroundColor: c.glassFillStrong,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      padding: 16,
    },
    modalTitle: {
      color: c.text,
      fontSize: 17,
      fontWeight: '700' as const,
      marginBottom: 12,
    },
    input: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: c.text,
      fontSize: 15,
      backgroundColor: c.surface,
    },
    cancelBtn: {
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
    },
    cancelText: {
      color: c.textMuted,
      fontWeight: '600' as const,
    },
    saveBtn: {
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 10,
      backgroundColor: c.chrome,
    },
    saveText: {
      color: c.chromeInk,
      fontWeight: '700' as const,
    },
    qrModalLabel: {
      color: c.textDim,
      fontWeight: '700' as const,
      fontSize: 12,
      letterSpacing: 0.8,
      textTransform: 'uppercase' as const,
      marginBottom: 4,
    },
    qrModalTitle: {
      color: c.text,
      fontWeight: '800' as const,
      fontSize: 20,
      marginBottom: 16,
      textAlign: 'center' as const,
    },
    qrModalLink: {
      marginTop: 14,
      color: c.link,
      fontWeight: '600' as const,
      fontSize: 13,
      textAlign: 'center' as const,
    },
    qrModalCloseText: {
      color: c.link,
      fontWeight: '700' as const,
      fontSize: 16,
    },
  };
}
