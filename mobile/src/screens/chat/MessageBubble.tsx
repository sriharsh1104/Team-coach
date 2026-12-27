import React from 'react';
import { ActivityIndicator, Linking, Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { ResizeMode, Video } from 'expo-av';
import * as chatApi from '../../api/chat';
import { ChatMessage } from '../../api/types';
import { ThemeColors } from '../../theme';
import { AppIcon } from '../../ui/AppIcon';
import { ParsedSummary, parsePointsSummary } from '../../data/pointsCalculator';
import { ChannelAvatar } from './ChannelAvatar';
import { ChatStyles } from './chatStyles';
import { LinkPreviewCard } from './LinkPreviewCard';
import { MessageReactionPills } from './MessageReactionPills';
import { MessageText } from './MessageText';
import { CreatorBadge, EditorBadge, ManagerBadge, OwnerBadge, ProBadge } from '../../ui/GameBadge';
import { visibleMessageBadges } from '../../ui/nameBadges';
import { formatMessageTime, formatSenderLabel, gameTagColor, senderGameTag } from './messageFormat';
import { PendingMediaOverlay } from './PendingMediaOverlay';
import { ChatImageBubble } from './ChatImageBubble';
import { PendingUpload } from './pendingUpload';
import { VoiceNoteBubble } from './VoiceNoteBubble';
import { PollMessageCard } from './PollMessageCard';

type Props = {
  message: ChatMessage;
  /** Themed sheet from the screen — stable per theme, so memo still holds. */
  styles: ChatStyles;
  colors: ThemeColors;
  isMine: boolean;
  isSelected: boolean;
  selectMode: boolean;
  /** Set while this bubble's media is still uploading. */
  pending?: PendingUpload;
  /** Cancel an upload that is still in flight (the ✕ on the progress ring). */
  onCancelPending?: (message: ChatMessage) => void;
  avatarUri?: string | null;
  knownIgns: string[];
  /** Only the newest of my messages carries the delivery/seen ticks. */
  showSeen: boolean;
  tickState: 'sent' | 'delivered' | 'seen';
  tickLabel: string;
  /** This bubble is the latest points table, so it offers "Add match". */
  showAddMatch: boolean;
  onPress: (message: ChatMessage) => void;
  onLongPress: (message: ChatMessage) => void;
  onOpenMedia: (media: { type: 'IMAGE' | 'VIDEO'; uri: string }) => void;
  onOpenViewOnce?: (message: ChatMessage) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onShowInfo: (messageId: string) => void;
  onAddMatch: (parsed: ParsedSummary) => void;
  onVotePoll?: (optionId: string) => Promise<void>;
};

/**
 * One chat bubble.
 *
 * Extracted from ChatScreen's inline `renderItem` and memoized: that closure
 * was rebuilt on every keystroke in the composer, so every mounted bubble
 * re-rendered while typing. Everything it needs now arrives as a prop, and
 * each one is either a primitive or a value the screen already memoizes.
 */
function MessageBubbleInner({
  message,
  styles,
  colors,
  isMine,
  isSelected,
  selectMode,
  pending,
  onCancelPending,
  avatarUri,
  knownIgns,
  showSeen,
  tickState,
  tickLabel,
  showAddMatch,
  onPress,
  onLongPress,
  onOpenMedia,
  onOpenViewOnce,
  onToggleReaction,
  onShowInfo,
  onAddMatch,
  onVotePoll,
}: Props) {
  const isDeleted = !!(message.deleted || message.deletedAt);
  const mediaUri = isDeleted
    ? null
    : chatApi.resolveChatMediaUrl(message.mediaUrl);
  // Chip stands in for the photo until it can actually be shown. Keep the
  // timestamp in normal flow so it stays clear of "View once photo".
  const showViewOnceChip =
    !!message.viewOnce &&
    !isDeleted &&
    (!mediaUri || !!message.viewOnceOpened);
  const showImage =
    message.mediaType === 'IMAGE' &&
    !!mediaUri &&
    !(message.viewOnce && message.viewOnceOpened && !isMine);
  const showVideo = message.mediaType === 'VIDEO' && !!mediaUri;
  const mediaOnly =
    !isDeleted &&
    (showImage || showVideo) &&
    !message.text?.trim() &&
    !message.replyTo &&
    !message.forwarded;
  // One rule, one place: the label used to be spelled out at both render
  // sites below and they drifted apart — a refactor dropped `isMine` from
  // one of them and your own role started showing on your own messages.
  const senderLabel = isDeleted ? null : formatSenderLabel(message, isMine);
  const badgeFlags = visibleMessageBadges(message);
  const showCreator = !isDeleted && !isMine && badgeFlags.creator;
  const showPro = !isDeleted && !isMine && badgeFlags.pro;
  const showOwner = !isDeleted && !isMine && badgeFlags.owner;
  const showManager = !isDeleted && !isMine && badgeFlags.manager;
  const showEditor = !isDeleted && !isMine && badgeFlags.editor;
  const gameTag = isDeleted ? null : senderGameTag(message, isMine);
  // Multi-select checkboxes are for your own messages (delete batch).
  // A single peer message can still be selected via long-press for reply/star,
  // and shows a check while it is the active selection.
  const canSelect =
    selectMode && !isDeleted && (isMine || isSelected);
  return (
      <Pressable
        onPress={() => onPress(message)}
        onLongPress={() => onLongPress(message)}
        delayLongPress={350}
        style={[
          styles.bubbleRow,
          isMine ? styles.bubbleRowMine : styles.bubbleRowTheirs,
        ]}
        accessibilityRole="button"
        accessibilityState={{ selected: isSelected }}
        accessibilityLabel={
          isDeleted
            ? 'Deleted message'
            : isMine
              ? 'Your message'
              : `Message from ${message.senderName}`
        }
      >
        {!isMine ? (
          <View style={styles.bubbleAvatar}>
            <ChannelAvatar
              uri={avatarUri}
              size={28}
              fallback={(message.senderName[0] ?? '?').toUpperCase()}
              previewable={false}
            />
          </View>
        ) : null}
        {canSelect ? (
          <View
            style={[
              styles.selectCheck,
              isSelected && styles.selectCheckOn,
            ]}
          >
            {isSelected ? (
              <Text style={styles.selectCheckMark}>✓</Text>
            ) : null}
          </View>
        ) : null}
        <View style={styles.bubbleCol}>
          {mediaOnly && senderLabel ? (
            <View style={styles.senderRow}>
              {showCreator ? <CreatorBadge size={14} /> : null}
              {showPro ? <ProBadge size={14} /> : null}
              {showOwner ? <OwnerBadge size={14} /> : null}
              {showManager ? <ManagerBadge size={14} /> : null}
              {showEditor ? <EditorBadge size={14} /> : null}
              <Text style={styles.sender}>{senderLabel}</Text>
              {gameTag ? (
                <View
                  style={[styles.gameTag, { backgroundColor: gameTagColor(gameTag) }]}
                  accessibilityLabel={`Game: ${gameTag === 'F' ? 'Free Fire' : gameTag === 'B' ? 'BGMI' : gameTag}`}
                >
                  <Text style={styles.gameTagText}>{gameTag}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
          <View
            style={[
              styles.bubble,
              isMine && styles.bubbleMine,
              mediaOnly && styles.bubbleMediaOnly,
            ]}
          >
            {!mediaOnly && senderLabel ? (
              <View style={styles.senderRow}>
                {showCreator ? <CreatorBadge size={14} /> : null}
                {showPro ? <ProBadge size={14} /> : null}
                {showOwner ? <OwnerBadge size={14} /> : null}
              {showManager ? <ManagerBadge size={14} /> : null}
              {showEditor ? <EditorBadge size={14} /> : null}
                <Text style={styles.sender}>{senderLabel}</Text>
                {gameTag ? (
                  <View
                    style={[styles.gameTag, { backgroundColor: gameTagColor(gameTag) }]}
                    accessibilityLabel={`Game: ${gameTag === 'F' ? 'Free Fire' : gameTag === 'B' ? 'BGMI' : gameTag}`}
                  >
                    <Text style={styles.gameTagText}>{gameTag}</Text>
                  </View>
                ) : null}
              </View>
            ) : null}
            {isDeleted ? (
              <Text
                style={[
                  styles.deletedLabel,
                  isMine && styles.deletedLabelMine,
                ]}
              >
                This message has been deleted
              </Text>
            ) : null}
            {!isDeleted && message.forwarded ? (
              <Text style={[styles.forwardedLabel, isMine && styles.forwardedLabelMine]}>
                ↪ Forwarded
              </Text>
            ) : null}
            {!isDeleted && message.replyTo ? (
              <View
                style={[
                  styles.replyQuote,
                  isMine && styles.replyQuoteMine,
                ]}
              >
                <Text
                  style={[
                    styles.replyQuoteName,
                    isMine && styles.replyQuoteNameMine,
                  ]}
                  numberOfLines={1}
                >
                  {message.replyTo.senderName}
                </Text>
                <Text
                  style={[
                    styles.replyQuoteText,
                    isMine && styles.replyQuoteTextMine,
                  ]}
                  numberOfLines={2}
                >
                  {message.replyTo.deleted
                    ? 'This message has been deleted'
                    : message.replyTo.text?.trim() ||
                      (message.replyTo.mediaType === 'VIDEO'
                        ? 'Video'
                        : message.replyTo.mediaType === 'AUDIO'
                          ? 'Voice note'
                          : message.replyTo.mediaType === 'FILE'
                            ? 'Document'
                            : 'Photo')}
                </Text>
              </View>
            ) : null}
            {showViewOnceChip ? (
              <Pressable
                onPress={() => {
                  if (pending || selectMode) {
                    onPress(message);
                    return;
                  }
                  if (message.viewOnceOpened && !isMine) return;
                  onOpenViewOnce?.(message);
                }}
                accessibilityLabel={
                  message.viewOnceOpened && !isMine
                    ? 'Opened view once photo'
                    : 'Open view once photo'
                }
                style={styles.viewOnceChip}
              >
                <AppIcon
                  name="eye-off-outline"
                  size={18}
                  color={isMine ? colors.chromeInk : colors.chrome}
                />
                <Text
                  style={[
                    styles.viewOnceChipText,
                    isMine && styles.viewOnceChipTextMine,
                  ]}
                >
                  {message.viewOnceOpened && !isMine
                    ? 'Opened'
                    : 'View once photo'}
                </Text>
              </Pressable>
            ) : null}
            {showImage ? (
              <Pressable
                onPress={() => {
                  if (pending || selectMode) {
                    onPress(message);
                    return;
                  }
                  onOpenMedia({ type: 'IMAGE', uri: mediaUri });
                }}
                accessibilityLabel={
                  pending?.status === 'failed'
                    ? 'Upload failed, tap to try again'
                    : pending
                      ? 'Image upload in progress'
                      : 'View image'
                }
              >
                {pending ? (
                  <Image
                    source={{ uri: mediaUri }}
                    style={mediaOnly ? styles.mediaFlush : styles.media}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    recyclingKey={message.id}
                    placeholder={{ color: 'rgba(255,255,255,0.08)' }}
                    transition={0}
                  />
                ) : (
                  <ChatImageBubble
                    remoteUri={mediaUri}
                    localUri={/^(file|content|ph|assets-library|data|blob):/i.test(
                      mediaUri,
                    )}
                    style={mediaOnly ? styles.mediaFlush : styles.media}
                    recyclingKey={message.id}
                    accessibilityLabel="View image"
                    onOpen={() => onOpenMedia({ type: 'IMAGE', uri: mediaUri })}
                  />
                )}
                {pending ? (
                  <PendingMediaOverlay
                    status={pending.status}
                    progress={pending.progress}
                    label={pending.label}
                    onCancel={
                      onCancelPending
                        ? () => onCancelPending(message)
                        : undefined
                    }
                  />
                ) : null}
              </Pressable>
            ) : null}
            {showVideo ? (
              <Pressable
                style={mediaOnly ? styles.videoThumbFlush : styles.videoThumb}
                onPress={() => {
                  if (pending || selectMode) {
                    onPress(message);
                    return;
                  }
                  onOpenMedia({ type: 'VIDEO', uri: mediaUri });
                }}
                accessibilityLabel={
                  pending?.status === 'failed'
                    ? 'Upload failed, tap to try again'
                    : pending
                      ? 'Video upload in progress'
                      : 'Play video'
                }
              >
                {pending ? (
                  // First frame of the picked video as the thumbnail
                  // while it uploads (paused, muted, no controls).
                  <Video
                    source={{ uri: mediaUri }}
                    style={mediaOnly ? styles.videoFrameFlush : styles.videoFrame}
                    resizeMode={ResizeMode.COVER}
                    shouldPlay={false}
                    isMuted
                    useNativeControls={false}
                  />
                ) : (
                  <Text style={styles.playIcon}>▶</Text>
                )}
                {pending ? (
                  <PendingMediaOverlay
                    status={pending.status}
                    progress={pending.progress}
                    label={pending.label}
                    onCancel={
                      onCancelPending
                        ? () => onCancelPending(message)
                        : undefined
                    }
                  />
                ) : null}
              </Pressable>
            ) : null}
            {message.mediaType === 'AUDIO' && mediaUri ? (
              pending ? (
                <View style={styles.voiceUploading}>
                  <ActivityIndicator
                    color={isMine ? colors.chromeInk : colors.chrome}
                    size="small"
                  />
                  <Text
                    style={[
                      styles.voiceUploadingText,
                      isMine && styles.voiceUploadingTextMine,
                    ]}
                  >
                    {pending.label ?? 'Uploading…'}
                  </Text>
                </View>
              ) : (
                <VoiceNoteBubble uri={mediaUri} isMine={isMine} />
              )
            ) : null}
            {message.mediaType === 'FILE' && mediaUri ? (
              <Pressable
                style={styles.voiceUploading}
                onPress={() => {
                  if (pending || selectMode) {
                    onPress(message);
                    return;
                  }
                  void Linking.openURL(mediaUri).catch(() => undefined);
                }}
                accessibilityLabel={
                  pending?.status === 'failed'
                    ? 'Upload failed, tap to try again'
                    : pending
                      ? 'Document upload in progress'
                      : 'Open document'
                }
              >
                {pending ? (
                  <ActivityIndicator
                    color={isMine ? colors.chromeInk : colors.chrome}
                    size="small"
                  />
                ) : (
                  <AppIcon
                    name="book-outline"
                    size={18}
                    color={isMine ? colors.chromeInk : colors.chrome}
                  />
                )}
                <Text
                  style={[
                    styles.voiceUploadingText,
                    isMine && styles.voiceUploadingTextMine,
                  ]}
                  numberOfLines={2}
                >
                  {pending
                    ? (pending.label ?? 'Uploading…')
                    : message.text?.trim() || 'Document'}
                </Text>
              </Pressable>
            ) : null}
            {!isDeleted && message.poll && onVotePoll ? (
              <PollMessageCard
                poll={message.poll}
                isMine={isMine}
                onVote={onVotePoll}
              />
            ) : null}
            {message.text && !message.poll && message.mediaType !== 'FILE' ? (
              <MessageText
                text={message.text}
                knownIgns={knownIgns}
                mine={isMine}
              />
            ) : null}
            {!message.mediaType && message.text && !message.poll && !pending
              ? (() => {
                  const url = chatApi.extractFirstUrl(message.text);
                  return url ? <LinkPreviewCard url={url} isMine={isMine} /> : null;
                })()
              : null}
            {showAddMatch && !selectMode && !pending
              ? (() => {
                  const parsed = parsePointsSummary(message.text);
                  if (!parsed) return null;
                  return (
                    <Pressable
                      style={[styles.addMatchBtn, isMine && styles.addMatchBtnMine]}
                      onPress={() => onAddMatch(parsed)}
                      accessibilityRole="button"
                      accessibilityLabel="Add next match to this points table"
                    >
                      <AppIcon
                        name="add-circle-outline"
                        size={16}
                        color={isMine ? colors.chromeInk : colors.link}
                      />
                      <Text style={[styles.addMatchText, isMine && styles.addMatchTextMine]}>
                        Add match {parsed.matches.length + 1}
                      </Text>
                    </Pressable>
                  );
                })()
              : null}
            {!isDeleted && !selectMode ? (
              <MessageReactionPills
                reactions={message.reactions ?? []}
                onToggle={(emoji) => onToggleReaction(message.id, emoji)}
              />
            ) : null}
            <View
              testID="chat-message-meta"
              style={[styles.metaRow, mediaOnly && styles.metaRowOnMedia]}
            >
              {message.pinned ? (
                <AppIcon
                  name="pin"
                  size={12}
                  color={
                    mediaOnly
                      ? '#fff'
                      : isMine
                        ? colors.chromeInk
                        : colors.textDim
                  }
                />
              ) : null}
              {message.starred ? (
                <AppIcon
                  name="star"
                  size={12}
                  color={
                    mediaOnly
                      ? '#fff'
                      : isMine
                        ? colors.chromeInk
                        : colors.textDim
                  }
                />
              ) : null}
              {message.sendFailed ? (
                <Text
                  style={styles.sendFailedLabel}
                  accessibilityLabel="Not sent, tap to retry"
                >
                  Not sent · tap to retry
                </Text>
              ) : message.sendPending || message.id.startsWith('pending:') ? (
                <View accessibilityLabel="Pending">
                  <AppIcon
                    name="time-outline"
                    size={12}
                    color={mediaOnly ? '#fff' : colors.textDim}
                  />
                </View>
              ) : null}
              {message.editedAt ? (
                <Text
                  style={[
                    styles.editedLabel,
                    isMine && styles.editedLabelMine,
                    mediaOnly && styles.timeLabelOnMedia,
                  ]}
                >
                  edited
                </Text>
              ) : null}
              <Text
                style={[
                  styles.timeLabel,
                  isMine && styles.timeLabelMine,
                  mediaOnly && styles.timeLabelOnMedia,
                ]}
                accessibilityLabel={`Sent at ${formatMessageTime(message.createdAt)}`}
              >
                {formatMessageTime(message.createdAt)}
              </Text>
            </View>
          </View>
          {showSeen && !selectMode && (
            <Pressable
              onLongPress={() => onShowInfo(message.id)}
              delayLongPress={350}
              style={styles.seenRow}
              accessibilityLabel={tickLabel}
            >
              <Text
                style={[
                  styles.tick,
                  tickState === 'seen' && styles.tickSeen,
                ]}
              >
                {tickState === 'sent' ? '✓' : '✓✓'}
              </Text>
            </Pressable>
          )}
        </View>
      </Pressable>
    );
}

export const MessageBubble = React.memo(MessageBubbleInner);
