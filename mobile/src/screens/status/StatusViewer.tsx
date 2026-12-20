import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { ResizeMode, Video } from 'expo-av';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import {
  deleteStatusItem,
  listStatusReactions,
  listStatusViewers,
  markStatusViewed,
  muteStatusUser,
  reactToStatus,
  replyToStatus,
  reportStatus,
  unreactStatus,
  unmuteStatusUser,
  type StatusBundle,
  type StatusItem,
} from '../../api/status';
import { resolveMediaUrl } from '../../api/client';
import { apiErrorMessage } from '../../api/apiErrorMessage';
import { ChannelAvatar } from '../chat/ChannelAvatar';
import { AppIcon } from '../../ui/AppIcon';
import { SoftPressable } from '../../ui/SoftPressable';
import { confirmAsync } from '../../ui/confirmAsync';
import { emitToast } from '../../ui/toastBus';

function statusAge(createdAt: string) {
  const created = new Date(createdAt).getTime();
  if (!Number.isFinite(created)) return '';
  const min = Math.max(0, Math.round((Date.now() - created) / 60000));
  if (min < 1) return 'Just now';
  if (min < 60) return `${min}m`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

const IMAGE_MS = 5000;

type Overlay = {
  strokes?: Array<{ color: string; d: string }>;
  texts?: Array<{ text: string; x: number; y: number; color: string }>;
  stickers?: Array<{ emoji: string; x: number; y: number }>;
};

type Props = {
  bundles: StatusBundle[];
  startUserId: string;
  muted: boolean;
  onClose: () => void;
  onChanged: () => void;
  onReplyOpened: (channelKey: string) => void;
};

function parseOverlay(raw: string | null): Overlay {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Overlay;
  } catch {
    return {};
  }
}

export function StatusViewer({
  bundles,
  startUserId,
  muted,
  onClose,
  onChanged,
  onReplyOpened,
}: Props) {
  const insets = useSafeAreaInsets();
  const queue = bundles;
  const startIndex = Math.max(
    0,
    queue.findIndex((b) => b.userId === startUserId),
  );
  const [userIndex, setUserIndex] = useState(startIndex);
  const bundle = queue[userIndex];
  const firstUnseen = bundle?.items.findIndex((item) => !item.viewed) ?? 0;
  const [itemIndex, setItemIndex] = useState(
    firstUnseen >= 0 ? firstUnseen : 0,
  );
  const item: StatusItem | undefined = bundle?.items[itemIndex];
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [videoMuted, setVideoMuted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [showViewers, setShowViewers] = useState(false);
  const [viewers, setViewers] = useState<
    Array<{ userId: string; name: string; avatarUrl: string | null; viewedAt: string }>
  >([]);
  const [reactions, setReactions] = useState<
    Array<{ userId: string; name: string; emoji: string }>
  >([]);
  const videoRef = useRef<Video>(null);
  const startedAt = useRef(Date.now());
  const elapsed = useRef(0);
  const duration = useRef(IMAGE_MS);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const width = Dimensions.get('window').width;

  const goNext = useCallback(() => {
    if (!bundle) {
      onClose();
      return;
    }
    if (itemIndex < bundle.items.length - 1) {
      setItemIndex((n) => n + 1);
      return;
    }
    if (userIndex < queue.length - 1) {
      setUserIndex((n) => n + 1);
      setItemIndex(0);
      return;
    }
    onClose();
  }, [bundle, itemIndex, onClose, queue.length, userIndex]);

  const goPrev = useCallback(() => {
    if (itemIndex > 0) {
      setItemIndex((n) => n - 1);
      return;
    }
    if (userIndex > 0) {
      const prev = queue[userIndex - 1];
      setUserIndex((n) => n - 1);
      setItemIndex(Math.max(0, (prev?.items.length ?? 1) - 1));
    }
  }, [itemIndex, queue, userIndex]);

  useEffect(() => {
    if (!item) return;
    setProgress(0);
    setLoading(true);
    setLoadError(null);
    elapsed.current = 0;
    startedAt.current = Date.now();
    duration.current = item.kind === 'VIDEO' ? 15000 : IMAGE_MS;
    if (!item.mine) {
      void markStatusViewed(item.id).catch(() => undefined);
    }
  }, [item?.id]);

  useEffect(() => {
    if (!item || paused) return;
    const tick = setInterval(() => {
      const now = Date.now();
      elapsed.current += now - startedAt.current;
      startedAt.current = now;
      const ratio = Math.min(1, elapsed.current / duration.current);
      setProgress(ratio);
      if (ratio >= 1) goNext();
    }, 50);
    return () => clearInterval(tick);
  }, [goNext, item, paused]);

  useEffect(() => {
    if (paused) {
      void videoRef.current?.pauseAsync().catch(() => undefined);
    } else {
      startedAt.current = Date.now();
      void videoRef.current?.playAsync().catch(() => undefined);
    }
  }, [paused]);

  const overlay = useMemo(() => parseOverlay(item?.overlaysJson ?? null), [item]);

  const sendReply = async () => {
    if (!item || !reply.trim()) return;
    try {
      const result = await replyToStatus(item.id, reply.trim());
      setReply('');
      emitToast('Reply sent');
      onReplyOpened(result.channelKey);
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not send reply'));
    }
  };

  const react = async (emoji: string) => {
    if (!item) return;
    try {
      if (item.myReaction === emoji) await unreactStatus(item.id);
      else await reactToStatus(item.id, emoji);
      onChanged();
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not react'));
    }
  };

  const openInsights = async () => {
    if (!item?.mine) return;
    setShowViewers(true);
    try {
      const [viewData, reactData] = await Promise.all([
        listStatusViewers(item.id),
        listStatusReactions(item.id),
      ]);
      setViewers(viewData.viewers);
      setReactions(reactData);
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not load viewers'));
    }
  };

  if (!bundle || !item) {
    return null;
  }

  const mediaUri =
    item.kind === 'GIF'
      ? item.gifUrl
      : resolveMediaUrl(item.mediaUrl);

  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <View style={[styles.root, { paddingTop: insets.top + 6, paddingBottom: insets.bottom + 8 }]}>
        <View style={styles.progressRow}>
          {bundle.items.map((entry, i) => (
            <View key={entry.id} style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width:
                      i < itemIndex
                        ? '100%'
                        : i === itemIndex
                          ? `${Math.round(progress * 100)}%`
                          : '0%',
                  },
                ]}
              />
            </View>
          ))}
        </View>

        <View style={styles.top}>
          <SoftPressable onPress={onClose} accessibilityLabel="Back">
            <AppIcon name="chevron-back" size={26} color="#fff" />
          </SoftPressable>
          <ChannelAvatar
            uri={bundle.avatarUrl}
            size={36}
            fallback={(bundle.name.trim()[0] ?? '?').toUpperCase()}
            previewable={false}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{bundle.mine ? 'You' : bundle.name}</Text>
            <Text style={styles.time}>{statusAge(item.createdAt)}</Text>
          </View>
          {item.kind === 'VIDEO' ? (
            <SoftPressable
              onPress={() => setVideoMuted((v) => !v)}
              accessibilityLabel={videoMuted ? 'Unmute video' : 'Mute video'}
            >
              <AppIcon
                name={videoMuted ? 'volume-mute' : 'volume-high'}
                size={22}
                color="#fff"
              />
            </SoftPressable>
          ) : null}
        </View>

        <View style={styles.stage}>
          {item.kind === 'TEXT' ? (
            <View
              style={[
                styles.textStage,
                { backgroundColor: item.backgroundColor || '#1f2a44' },
              ]}
            >
              <Text
                style={[
                  styles.bigText,
                  {
                    textAlign: (item.textAlign as 'left' | 'center' | 'right') || 'center',
                    fontWeight: item.fontStyle === 'light' ? '400' : '800',
                    fontStyle: item.fontStyle === 'italic' ? 'italic' : 'normal',
                  },
                ]}
              >
                {item.text}
              </Text>
            </View>
          ) : item.kind === 'VIDEO' && mediaUri ? (
            <Video
              ref={videoRef}
              source={{ uri: mediaUri }}
              style={styles.media}
              resizeMode={ResizeMode.CONTAIN}
              shouldPlay={!paused}
              isMuted={videoMuted}
              onLoad={(status) => {
                setLoading(false);
                if (status.isLoaded && status.durationMillis) {
                  duration.current = Math.min(status.durationMillis, 30000);
                }
              }}
              onError={() => {
                setLoading(false);
                setLoadError('This status is unavailable');
              }}
            />
          ) : mediaUri ? (
            <Image
              source={{ uri: mediaUri }}
              style={styles.media}
              contentFit="contain"
              onLoad={() => setLoading(false)}
              onError={() => {
                setLoading(false);
                setLoadError('This status is unavailable');
              }}
            />
          ) : (
            <Text style={styles.bigText}>Status unavailable</Text>
          )}

          {(overlay.strokes || overlay.texts || overlay.stickers) && (
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <Svg width="100%" height="100%">
                {(overlay.strokes ?? []).map((stroke, i) => (
                  <Path
                    key={i}
                    d={stroke.d}
                    stroke={stroke.color}
                    strokeWidth={4}
                    fill="none"
                  />
                ))}
              </Svg>
              {(overlay.texts ?? []).map((entry, i) => (
                <Text
                  key={`t${i}`}
                  style={[
                    styles.overlayText,
                    { left: `${entry.x * 100}%`, top: `${entry.y * 100}%`, color: entry.color },
                  ]}
                >
                  {entry.text}
                </Text>
              ))}
              {(overlay.stickers ?? []).map((entry, i) => (
                <Text
                  key={`s${i}`}
                  style={[
                    styles.sticker,
                    { left: `${entry.x * 100}%`, top: `${entry.y * 100}%` },
                  ]}
                >
                  {entry.emoji}
                </Text>
              ))}
            </View>
          )}

          {item.caption && item.kind !== 'TEXT' ? (
            <Text style={styles.caption}>{item.caption}</Text>
          ) : null}
          {item.mentions.length ? (
            <Text style={styles.mentions}>
              {item.mentions.map((m) => `@${m.name}`).join(' ')}
            </Text>
          ) : null}

          {loading ? (
            <ActivityIndicator color="#fff" style={styles.loader} />
          ) : null}
          {loadError ? <Text style={styles.error}>{loadError}</Text> : null}

          <Pressable
            style={[styles.tap, { width: width * 0.32, left: 0 }]}
            onPress={() => {
              if (held.current) {
                held.current = false;
                return;
              }
              goPrev();
            }}
            onPressIn={() => {
              held.current = false;
              holdTimer.current = setTimeout(() => {
                held.current = true;
                setPaused(true);
              }, 180);
            }}
            onPressOut={() => {
              if (holdTimer.current) clearTimeout(holdTimer.current);
              setPaused(false);
            }}
          />
          <Pressable
            style={[styles.tap, { width: width * 0.68, right: 0 }]}
            onPress={() => {
              if (held.current) {
                held.current = false;
                return;
              }
              goNext();
            }}
            onPressIn={() => {
              held.current = false;
              holdTimer.current = setTimeout(() => {
                held.current = true;
                setPaused(true);
              }, 180);
            }}
            onPressOut={() => {
              if (holdTimer.current) clearTimeout(holdTimer.current);
              setPaused(false);
            }}
          />
        </View>

        {item.mine ? (
          <View style={styles.ownerBar}>
            <SoftPressable onPress={() => void openInsights()} accessibilityLabel="Viewers">
              <Text style={styles.ownerLabel}>
                {item.viewCount ?? 0} views
              </Text>
            </SoftPressable>
            <SoftPressable
              onPress={async () => {
                const ok = await confirmAsync(
                  'Delete Status?',
                  'This removes the update for everyone who could see it.',
                  'Delete',
                  'Cancel',
                  true,
                );
                if (!ok) return;
                try {
                  await deleteStatusItem(item.id);
                  onChanged();
                  onClose();
                } catch (err) {
                  emitToast(apiErrorMessage(err, 'Could not delete status'));
                }
              }}
              accessibilityLabel="Delete status"
            >
              <AppIcon name="trash-outline" size={20} color="#f87171" />
            </SoftPressable>
          </View>
        ) : (
          <View style={styles.replyBar}>
            <View style={styles.replyRow}>
              <TextInput
                value={reply}
                onChangeText={setReply}
                placeholder="Reply"
                placeholderTextColor="#d0d4da"
                style={styles.replyInput}
                onFocus={() => setPaused(true)}
                onBlur={() => setPaused(false)}
                onSubmitEditing={() => void sendReply()}
                returnKeyType="send"
              />
              <SoftPressable
                onPress={() => void react('😂')}
                accessibilityLabel="React with laugh"
              >
                <Text style={styles.reactEmoji}>😂</Text>
              </SoftPressable>
              <SoftPressable
                onPress={() => void react('❤️')}
                accessibilityLabel="React with heart"
              >
                <Text style={styles.reactEmoji}>❤️</Text>
              </SoftPressable>
              {reply.trim() ? (
                <SoftPressable onPress={() => void sendReply()} accessibilityLabel="Send reply">
                  <AppIcon name="send" size={20} color="#fff" />
                </SoftPressable>
              ) : null}
            </View>
            <View style={styles.moreRow}>
              <SoftPressable
                onPress={async () => {
                  try {
                    if (muted) await unmuteStatusUser(bundle.userId);
                    else await muteStatusUser(bundle.userId);
                    onChanged();
                    emitToast(muted ? 'Status unmuted' : 'Status muted');
                  } catch (err) {
                    emitToast(apiErrorMessage(err, 'Could not update mute'));
                  }
                }}
              >
                <Text style={styles.moreLabel}>{muted ? 'Unmute' : 'Mute'}</Text>
              </SoftPressable>
              <SoftPressable
                onPress={async () => {
                  try {
                    await reportStatus(item.id, 'Inappropriate status');
                    emitToast('Report sent');
                  } catch (err) {
                    emitToast(apiErrorMessage(err, 'Could not report'));
                  }
                }}
              >
                <Text style={styles.moreLabel}>Report</Text>
              </SoftPressable>
            </View>
          </View>
        )}

        {showViewers ? (
          <View style={styles.sheet}>
            <SoftPressable onPress={() => setShowViewers(false)}>
              <Text style={styles.sheetTitle}>Viewed by</Text>
            </SoftPressable>
            {viewers.length === 0 ? (
              <Text style={styles.time}>No views yet</Text>
            ) : (
              viewers.map((row) => (
                <View key={row.userId} style={styles.viewerRow}>
                  <ChannelAvatar
                    uri={row.avatarUrl}
                    size={32}
                    fallback={(row.name[0] ?? '?').toUpperCase()}
                    previewable={false}
                  />
                  <Text style={styles.viewerName}>{row.name}</Text>
                  <Text style={styles.time}>
                    {new Date(row.viewedAt).toLocaleTimeString()}
                  </Text>
                </View>
              ))
            )}
            {reactions.length ? (
              <Text style={[styles.sheetTitle, { marginTop: 12 }]}>Reactions</Text>
            ) : null}
            {reactions.map((row) => (
              <Text key={`${row.userId}-${row.emoji}`} style={styles.viewerName}>
                {row.emoji} {row.name}
              </Text>
            ))}
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#050507' },
  progressRow: { flexDirection: 'row', gap: 4, paddingHorizontal: 10 },
  progressTrack: {
    flex: 1,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.25)',
    overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: '#fff' },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  name: { color: '#f2f3f5', fontWeight: '800', fontSize: 15 },
  time: { color: '#9aa0a6', fontSize: 12, marginTop: 2 },
  stage: { flex: 1, justifyContent: 'center' },
  media: { width: '100%', height: '100%' },
  textStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  bigText: { color: '#fff', fontSize: 28, lineHeight: 36, width: '100%' },
  caption: {
    position: 'absolute',
    bottom: 24,
    left: 20,
    right: 20,
    color: '#fff',
    textAlign: 'center',
    fontWeight: '700',
    fontSize: 16,
  },
  mentions: {
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
    color: '#fff',
    fontWeight: '700',
  },
  overlayText: { position: 'absolute', fontSize: 22, fontWeight: '800' },
  sticker: { position: 'absolute', fontSize: 36 },
  loader: { position: 'absolute', alignSelf: 'center' },
  error: { position: 'absolute', alignSelf: 'center', color: '#f87171' },
  tap: { position: 'absolute', top: 0, bottom: 0 },
  replyBar: { paddingHorizontal: 12, gap: 6, paddingBottom: 4 },
  reactRow: { flexDirection: 'row', justifyContent: 'space-around' },
  reactEmoji: { fontSize: 26 },
  replyRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  replyInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    borderRadius: 24,
    paddingHorizontal: 16,
    paddingVertical: 10,
    color: '#fff',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  moreRow: { flexDirection: 'row', justifyContent: 'space-around', paddingBottom: 4 },
  moreLabel: { color: '#c9ccd1', fontWeight: '700' },
  ownerBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  ownerLabel: { color: '#fff', fontWeight: '800' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '55%',
    backgroundColor: '#121216',
    padding: 16,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
  },
  sheetTitle: { color: '#fff', fontWeight: '800', fontSize: 16, marginBottom: 8 },
  viewerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  viewerName: { color: '#f2f3f5', flex: 1, fontWeight: '700' },
});
