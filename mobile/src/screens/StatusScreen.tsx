import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Screen } from '../brand/Screen';
import { GlassBackdrop } from '../ui/glass';
import {
  clearMyStatusRemote,
  listOrgStatuses,
  saveMyStatus,
  type OrgStatus,
} from '../api/status';
import { resolveMediaUrl } from '../api/client';
import { apiErrorMessage } from '../api/apiErrorMessage';
import { statusTimeLeft, STATUS_MAX_TEXT } from '../chat/statusStories';
import { useAuth } from '../auth/AuthContext';
import { ChannelAvatar } from './chat/ChannelAvatar';
import { ThemeColors } from '../theme';
import { useTheme } from '../theme/ThemeContext';
import { useThemedStyles } from '../theme/useThemedStyles';
import { AppIcon } from '../ui/AppIcon';
import { confirmAsync } from '../ui/confirmAsync';
import { setFloatingTabModalHide } from '../navigation/floatingTabVisibility';
import { SoftPressable } from '../ui/SoftPressable';
import { emitToast } from '../ui/toastBus';

type DraftImage = {
  uri: string;
  fileName: string;
  mimeType: string;
};

/**
 * Org-only 24h Status hub. Members of the same org (roster + guild) see
 * each other's live statuses. Media is image-only for now.
 *
 * Compose lives behind the + on "You" — the hub itself stays a feed.
 */
export function StatusScreen() {
  const { user } = useAuth();
  const { colors } = useTheme();
  const styles = useThemedStyles(statusStyles);
  const insets = useSafeAreaInsets();
  const [mine, setMine] = useState<OrgStatus | null>(null);
  const [others, setOthers] = useState<OrgStatus[]>([]);
  const [composerOpen, setComposerOpen] = useState(false);
  const [text, setText] = useState('');
  const [localImage, setLocalImage] = useState<DraftImage | null>(null);
  const [keepRemoteImage, setKeepRemoteImage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [viewer, setViewer] = useState<OrgStatus | null>(null);

  const previewUri = localImage?.uri
    ?? (keepRemoteImage ? resolveMediaUrl(mine?.imageUrl) : null);

  const applyFeed = useCallback((feed: { mine: OrgStatus | null; others: OrgStatus[] }) => {
    setMine(feed.mine);
    setOthers(feed.others);
    setNow(Date.now());
  }, []);

  const reload = useCallback(async () => {
    try {
      const feed = await listOrgStatuses();
      applyFeed(feed);
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not load status'));
    }
  }, [applyFeed]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
      void listOrgStatuses()
        .then(applyFeed)
        .catch(() => undefined);
    }, 30_000);
    return () => clearInterval(timer);
  }, [applyFeed]);

  useEffect(() => {
    setFloatingTabModalHide(composerOpen || !!viewer);
    return () => setFloatingTabModalHide(false);
  }, [composerOpen, viewer]);

  const openComposer = () => {
    setText(mine?.text ?? '');
    setLocalImage(null);
    setKeepRemoteImage(!!mine?.imageUrl);
    setComposerOpen(true);
  };

  const closeComposer = () => {
    if (busy) return;
    setComposerOpen(false);
    setText('');
    setLocalImage(null);
    setKeepRemoteImage(false);
  };

  const pickImage = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Permission needed', 'Allow gallery access to add a status photo.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.85,
    });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    const mime = (asset.mimeType ?? 'image/jpeg').toLowerCase();
    if (!mime.startsWith('image/')) {
      emitToast('Status photos only — no video or audio');
      return;
    }
    setLocalImage({
      uri: asset.uri,
      fileName: asset.fileName ?? `status-${Date.now()}.jpg`,
      mimeType: mime,
    });
    setKeepRemoteImage(false);
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await saveMyStatus({
        text,
        image: localImage,
        keepImage: !localImage && keepRemoteImage,
      });
      emitToast('Status live for 24 hours');
      setComposerOpen(false);
      setText('');
      setLocalImage(null);
      setKeepRemoteImage(false);
      await reload();
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not set status'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const ok = await confirmAsync(
      'Delete Status?',
      'This removes your status for everyone in the org right now.',
      'Delete',
      'Cancel',
      true,
    );
    if (!ok) return;
    try {
      await clearMyStatusRemote();
      setMine(null);
      setComposerOpen(false);
      setText('');
      setLocalImage(null);
      setKeepRemoteImage(false);
      emitToast('Status deleted');
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not delete status'));
    }
  };

  const canSave = text.trim().length > 0 || !!previewUri;
  const rings = useMemo(() => others, [others]);

  return (
    <Screen padBottom={false}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.kicker}>ORG · 24H</Text>
        <Text style={styles.title}>Status</Text>
        <Text style={styles.blurb}>
          Only your org sees this. Photo or a short line — gone in a day.
        </Text>

        <ScrollView
          horizontal
          nestedScrollEnabled
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.rings}
        >
          <View style={styles.ringItem}>
            <View>
              <SoftPressable
                onPress={() => (mine ? setViewer(mine) : openComposer())}
                pressScale={0.96}
                accessibilityRole="button"
                accessibilityLabel="My status"
              >
                <View
                  style={[
                    styles.ring,
                    { borderColor: mine ? colors.chrome : colors.border },
                  ]}
                >
                  <ChannelAvatar
                    uri={user?.avatarUrl}
                    size={58}
                    fallback={(user?.name?.trim()?.[0] ?? '?').toUpperCase()}
                    previewable={false}
                  />
                </View>
              </SoftPressable>
              <SoftPressable
                style={[styles.plus, { backgroundColor: colors.chrome }]}
                onPress={openComposer}
                pressScale={0.92}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Add status"
              >
                <AppIcon name="add-circle" size={16} color={colors.chromeInk} />
              </SoftPressable>
            </View>
            <Text style={styles.ringName} numberOfLines={1}>
              You
            </Text>
          </View>

          {rings.map((row) => (
            <SoftPressable
              key={row.userId}
              style={styles.ringItem}
              onPress={() => setViewer(row)}
              pressScale={0.96}
              accessibilityRole="button"
              accessibilityLabel={`${row.name} status`}
            >
              <View style={[styles.ring, { borderColor: colors.link }]}>
                <ChannelAvatar
                  uri={row.avatarUrl}
                  size={58}
                  fallback={(row.name.trim()[0] ?? '?').toUpperCase()}
                  previewable={false}
                />
              </View>
              <Text style={styles.ringName} numberOfLines={1}>
                {row.name}
              </Text>
            </SoftPressable>
          ))}
        </ScrollView>

        {mine ? (
          <SoftPressable
            style={styles.liveCard}
            onPress={() => setViewer(mine)}
            pressScale={0.99}
          >
            <View style={styles.liveHead}>
              <Text style={styles.liveLabel}>Your Status</Text>
              <Text style={styles.liveTime}>{statusTimeLeft(mine.expiresAt, now)}</Text>
            </View>
            {mine.imageUrl ? (
              <Image
                source={{ uri: resolveMediaUrl(mine.imageUrl) ?? undefined }}
                style={styles.liveImage}
                contentFit="cover"
              />
            ) : null}
            {mine.text ? <Text style={styles.liveText}>{mine.text}</Text> : null}
          </SoftPressable>
        ) : (
          <SoftPressable
            style={styles.emptyCard}
            onPress={openComposer}
            pressScale={0.99}
            accessibilityRole="button"
            accessibilityLabel="Add your status"
          >
            <AppIcon name="status-outline" size={26} color={colors.icon} />
            <Text style={styles.emptyText}>Tap + To Add Your Status</Text>
          </SoftPressable>
        )}

        {mine ? (
          <SoftPressable
            style={styles.deleteBtn}
            onPress={() => void remove()}
            pressScale={0.98}
            accessibilityRole="button"
            accessibilityLabel="Delete status"
          >
            <AppIcon name="trash-outline" size={18} color={colors.danger} />
            <Text style={styles.deleteLabel}>Delete Status</Text>
          </SoftPressable>
        ) : null}

        <Text style={styles.section}>Org Updates</Text>
        {others.length ? (
          others.map((row) => (
            <SoftPressable
              key={row.userId}
              style={styles.otherCard}
              onPress={() => setViewer(row)}
              pressScale={0.99}
              accessibilityRole="button"
              accessibilityLabel={`${row.name} status`}
            >
              <ChannelAvatar
                uri={row.avatarUrl}
                size={44}
                fallback={(row.name.trim()[0] ?? '?').toUpperCase()}
                previewable={false}
              />
              <View style={styles.otherCopy}>
                <View style={styles.liveHead}>
                  <Text style={styles.liveLabel} numberOfLines={1}>
                    {row.name}
                  </Text>
                  <Text style={styles.liveTime}>{statusTimeLeft(row.expiresAt, now)}</Text>
                </View>
                {row.text ? (
                  <Text style={styles.otherText} numberOfLines={2}>
                    {row.text}
                  </Text>
                ) : (
                  <Text style={styles.otherHint}>Photo status</Text>
                )}
              </View>
              {row.imageUrl ? (
                <Image
                  source={{ uri: resolveMediaUrl(row.imageUrl) ?? undefined }}
                  style={styles.otherThumb}
                  contentFit="cover"
                />
              ) : null}
            </SoftPressable>
          ))
        ) : (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>No Org Status Yet</Text>
          </View>
        )}
      </ScrollView>

      <Modal
        visible={composerOpen}
        animationType="slide"
        onRequestClose={closeComposer}
      >
        <KeyboardAvoidingView
          style={[
            styles.composer,
            { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12 },
          ]}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <GlassBackdrop />
          <View style={styles.composerHead}>
            <SoftPressable
              onPress={closeComposer}
              pressScale={0.94}
              accessibilityRole="button"
              accessibilityLabel="Close status composer"
            >
              <AppIcon name="close" size={22} color={colors.text} />
            </SoftPressable>
            <Text style={styles.composerTitle}>
              {mine ? 'Update Status' : 'Add Status'}
            </Text>
            <View style={{ width: 22 }} />
          </View>

          <ScrollView
            contentContainerStyle={styles.composerBody}
            keyboardShouldPersistTaps="handled"
          >
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Leave a line for the squad"
              placeholderTextColor={colors.textMuted}
              maxLength={STATUS_MAX_TEXT}
              multiline
              autoFocus
              style={styles.input}
              accessibilityLabel="Status text"
            />
            <Text style={styles.counter}>
              {text.trim().length}/{STATUS_MAX_TEXT}
            </Text>

            {previewUri ? (
              <View style={styles.previewWrap}>
                <Image source={{ uri: previewUri }} style={styles.preview} contentFit="cover" />
                <SoftPressable
                  style={styles.removePhoto}
                  onPress={() => {
                    setLocalImage(null);
                    setKeepRemoteImage(false);
                  }}
                  pressScale={0.96}
                  accessibilityRole="button"
                  accessibilityLabel="Remove photo"
                >
                  <AppIcon name="close" size={16} color="#fff" />
                </SoftPressable>
              </View>
            ) : (
              <SoftPressable
                style={styles.pickBtn}
                onPress={() => void pickImage()}
                pressScale={0.98}
                accessibilityRole="button"
                accessibilityLabel="Add photo"
              >
                <AppIcon name="image-outline" size={20} color={colors.icon} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.pickLabel}>Add Photo</Text>
                  <Text style={styles.pickHint}>Image only · no video or audio</Text>
                </View>
              </SoftPressable>
            )}

            <SoftPressable
              style={[styles.saveBtn, !canSave || busy ? styles.saveBtnDisabled : null]}
              onPress={() => void save()}
              pressScale={0.98}
              disabled={!canSave || busy}
              accessibilityRole="button"
              accessibilityLabel={mine ? 'Update status' : 'Set status'}
            >
              <Text style={styles.saveLabel}>
                {busy ? 'Sharing…' : mine ? 'Update Status' : 'Share Status'}
              </Text>
            </SoftPressable>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={!!viewer}
        animationType="fade"
        onRequestClose={() => setViewer(null)}
      >
        <View style={[styles.viewer, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
          <View style={styles.viewerTop}>
            <ChannelAvatar
              uri={viewer?.avatarUrl}
              size={36}
              fallback={(viewer?.name?.trim()?.[0] ?? '?').toUpperCase()}
              previewable={false}
            />
            <View style={{ flex: 1 }}>
              <Text style={styles.viewerName}>
                {viewer?.mine ? 'You' : viewer?.name}
              </Text>
              <Text style={styles.viewerTime}>
                {viewer ? statusTimeLeft(viewer.expiresAt, now) : ''}
              </Text>
            </View>
            <SoftPressable
              onPress={() => setViewer(null)}
              pressScale={0.94}
              accessibilityRole="button"
              accessibilityLabel="Close status"
            >
              <AppIcon name="close" size={22} color="#fff" />
            </SoftPressable>
          </View>
          {viewer?.imageUrl ? (
            <Image
              source={{ uri: resolveMediaUrl(viewer.imageUrl) ?? undefined }}
              style={styles.viewerImage}
              contentFit="contain"
            />
          ) : (
            <View style={styles.viewerTextOnly}>
              <Text style={styles.viewerBigText}>{viewer?.text}</Text>
            </View>
          )}
          {viewer?.imageUrl && viewer.text ? (
            <Text style={styles.viewerCaption}>{viewer.text}</Text>
          ) : null}
        </View>
      </Modal>
    </Screen>
  );
}

function statusStyles(c: ThemeColors) {
  return StyleSheet.create({
    content: { paddingHorizontal: 18, paddingTop: 6, paddingBottom: 108, gap: 8 },
    kicker: {
      color: c.link,
      fontSize: 11,
      fontWeight: '800',
      letterSpacing: 1.4,
    },
    title: { color: c.text, fontSize: 28, fontWeight: '800' },
    blurb: { color: c.textMuted, fontSize: 14, lineHeight: 20, marginBottom: 6 },
    rings: { gap: 14, paddingVertical: 8, paddingRight: 8 },
    ringItem: { width: 72, alignItems: 'center', gap: 6 },
    ring: {
      width: 68,
      height: 68,
      borderRadius: 34,
      borderWidth: 2.5,
      alignItems: 'center',
      justifyContent: 'center',
    },
    plus: {
      position: 'absolute',
      right: -2,
      bottom: -2,
      width: 22,
      height: 22,
      borderRadius: 11,
      alignItems: 'center',
      justifyContent: 'center',
    },
    ringName: { color: c.textMuted, fontSize: 11, fontWeight: '700', width: 70, textAlign: 'center' },
    liveCard: {
      borderRadius: 18,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      padding: 14,
      gap: 10,
    },
    liveHead: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 8,
    },
    liveLabel: { color: c.text, fontWeight: '800', fontSize: 14, flexShrink: 1 },
    liveTime: { color: c.link, fontWeight: '700', fontSize: 13 },
    liveImage: { width: '100%', height: 188, borderRadius: 14 },
    liveText: { color: c.text, fontSize: 16, fontWeight: '600', lineHeight: 22 },
    emptyCard: {
      borderRadius: 18,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      paddingVertical: 26,
      alignItems: 'center',
      gap: 8,
    },
    emptyText: { color: c.textMuted, fontWeight: '600' },
    section: {
      color: c.textMuted,
      fontSize: 11,
      fontWeight: '800',
      letterSpacing: 0.8,
      textTransform: 'uppercase',
      marginTop: 14,
    },
    otherCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      padding: 12,
    },
    otherCopy: { flex: 1, gap: 4 },
    otherText: { color: c.text, fontSize: 14, fontWeight: '600', lineHeight: 19 },
    otherHint: { color: c.textMuted, fontSize: 13, fontWeight: '600' },
    otherThumb: { width: 52, height: 52, borderRadius: 12 },
    input: {
      minHeight: 84,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 16,
      paddingHorizontal: 14,
      paddingVertical: 12,
      color: c.text,
      fontSize: 16,
      textAlignVertical: 'top',
    },
    counter: { color: c.textDim, fontSize: 12, alignSelf: 'flex-end' },
    pickBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 16,
      paddingHorizontal: 14,
      paddingVertical: 14,
    },
    pickLabel: { color: c.text, fontWeight: '700', fontSize: 15 },
    pickHint: { color: c.textMuted, fontSize: 12, marginTop: 2 },
    previewWrap: { borderRadius: 16, overflow: 'hidden' },
    preview: { width: '100%', height: 188 },
    removePhoto: {
      position: 'absolute',
      top: 10,
      right: 10,
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: 'rgba(0,0,0,0.65)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    saveBtn: {
      marginTop: 8,
      backgroundColor: c.chrome,
      borderRadius: 16,
      paddingVertical: 14,
      alignItems: 'center',
    },
    saveBtnDisabled: { opacity: 0.45 },
    saveLabel: { color: c.chromeInk, fontWeight: '800', fontSize: 15 },
    deleteBtn: {
      marginTop: 2,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingVertical: 12,
    },
    deleteLabel: { color: c.danger, fontWeight: '800', fontSize: 15 },
    composer: { flex: 1, backgroundColor: c.bg },
    composerHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingBottom: 12,
    },
    composerTitle: { color: c.text, fontSize: 17, fontWeight: '800' },
    composerBody: { paddingHorizontal: 18, paddingBottom: 24, gap: 10 },
    viewer: { flex: 1, backgroundColor: '#050507' },
    viewerTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 16,
      paddingBottom: 12,
    },
    viewerName: { color: '#f2f3f5', fontWeight: '800', fontSize: 15 },
    viewerTime: { color: '#9aa0a6', fontSize: 12, marginTop: 2 },
    viewerImage: { flex: 1, width: '100%' },
    viewerTextOnly: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 28,
    },
    viewerBigText: {
      color: '#f2f3f5',
      fontSize: 26,
      fontWeight: '800',
      textAlign: 'center',
      lineHeight: 34,
    },
    viewerCaption: {
      color: '#f2f3f5',
      fontSize: 16,
      fontWeight: '600',
      textAlign: 'center',
      paddingHorizontal: 20,
      paddingVertical: 18,
    },
  });
}
