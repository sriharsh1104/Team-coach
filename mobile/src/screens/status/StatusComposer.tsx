import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as MediaLibrary from 'expo-media-library';
import * as ImageManipulator from 'expo-image-manipulator';
import { ResizeMode, Video } from 'expo-av';
import * as FileSystem from 'expo-file-system';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { randomUUID } from 'expo-crypto';
import {
  createStatus,
  listStatusContacts,
  type StatusAudienceMode,
  type StatusContact,
  type StatusPrivacy,
} from '../../api/status';
import { GifResult } from '../../api/types';
import { apiErrorMessage } from '../../api/apiErrorMessage';
import { STATUS_MAX_TEXT } from '../../chat/statusStories';
import { ThemeColors } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { AppIcon } from '../../ui/AppIcon';
import { SoftPressable } from '../../ui/SoftPressable';
import { emitToast } from '../../ui/toastBus';
import { VideoTrimModal } from '../live/VideoTrimModal';
import { GifPicker } from '../chat/GifPicker';

const BACKGROUNDS = ['#1f2a44', '#0f766e', '#9f1239', '#7c3aed', '#b45309', '#111827'];
const FONTS: Array<{ id: string; label: string }> = [
  { id: 'bold', label: 'Bold' },
  { id: 'light', label: 'Light' },
  { id: 'italic', label: 'Italic' },
];
const EMOJIS = ['😀', '😂', '😍', '🔥', '👏', '💪', '❤️', '🏆', '🎮', '✨'];
const STICKERS = ['🔥', '⭐', '🎯', '🏆', '💯', '😎'];

type DraftFile = {
  uri: string;
  fileName: string;
  mimeType: string;
  durationMs?: number | null;
};

type Props = {
  privacy: StatusPrivacy;
  onClose: () => void;
  onPosted: () => void;
};

export function StatusComposer({ privacy, onClose, onPosted }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(composerStyles);
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [caption, setCaption] = useState('');
  const [files, setFiles] = useState<DraftFile[]>([]);
  const [gifUrl, setGifUrl] = useState<string | null>(null);
  const [bg, setBg] = useState(BACKGROUNDS[0]);
  const [fontStyle, setFontStyle] = useState('bold');
  const [align, setAlign] = useState<'left' | 'center' | 'right'>('center');
  const [overlayText, setOverlayText] = useState('');
  const [stickers, setStickers] = useState<string[]>([]);
  const [drawing, setDrawing] = useState(false);
  const [strokes, setStrokes] = useState<string[]>([]);
  const currentStroke = useRef<string>('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [failed, setFailed] = useState(false);
  const [abort, setAbort] = useState<AbortController | null>(null);
  const [trimUri, setTrimUri] = useState<string | null>(null);
  const [trimDuration, setTrimDuration] = useState<number | null>(null);
  const [gifOpen, setGifOpen] = useState(false);
  const [gifQuery, setGifQuery] = useState('');
  const [audienceMode, setAudienceMode] = useState<StatusAudienceMode>(privacy.mode);
  const [audienceIds, setAudienceIds] = useState<string[]>(privacy.audienceUserIds);
  const [mentionIds, setMentionIds] = useState<string[]>([]);
  const [contacts, setContacts] = useState<StatusContact[]>([]);
  const [picker, setPicker] = useState<'audience' | 'mention' | null>(null);
  const [query, setQuery] = useState('');
  const [picking, setPicking] = useState(true);
  const [recents, setRecents] = useState<MediaLibrary.Asset[]>([]);
  const [galleryError, setGalleryError] = useState<string | null>(null);

  const preview = files[0] ?? null;
  const isText = !preview && !gifUrl;
  const tile = Math.floor((Dimensions.get('window').width - 4) / 3);

  React.useEffect(() => {
    if (!picking) return;
    void (async () => {
      const permission = await MediaLibrary.requestPermissionsAsync();
      if (!permission.granted) {
        setGalleryError('Allow photo access to pick from Recents.');
        return;
      }
      try {
        const page = await MediaLibrary.getAssetsAsync({
          first: 60,
          mediaType: [MediaLibrary.MediaType.photo, MediaLibrary.MediaType.video],
          sortBy: [[MediaLibrary.SortBy.creationTime, false]],
        });
        setRecents(page.assets);
        setGalleryError(null);
      } catch {
        setGalleryError('Could not load Recents');
      }
    })();
  }, [picking]);

  const loadContacts = async () => {
    try {
      setContacts(await listStatusContacts());
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not load contacts'));
    }
  };

  const pick = async (fromCamera: boolean, videos: boolean) => {
    const permission = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Permission needed', 'Allow access to add a status.');
      return;
    }
    const result = fromCamera
      ? await ImagePicker.launchCameraAsync({
          mediaTypes: videos
            ? ImagePicker.MediaTypeOptions.Videos
            : ImagePicker.MediaTypeOptions.Images,
          quality: 0.85,
          videoMaxDuration: 30,
        })
      : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: videos
            ? ImagePicker.MediaTypeOptions.Videos
            : ImagePicker.MediaTypeOptions.All,
          quality: 0.85,
          allowsMultipleSelection: !videos,
          selectionLimit: 10,
          videoMaxDuration: 30,
        });
    if (result.canceled || !result.assets?.length) return;
    const next: DraftFile[] = result.assets.map((asset) => ({
      uri: asset.uri,
      fileName:
        asset.fileName ??
        `status-${Date.now()}.${(asset.mimeType ?? '').includes('video') ? 'mp4' : 'jpg'}`,
      mimeType: (asset.mimeType ?? 'image/jpeg').toLowerCase(),
      durationMs: asset.duration ?? null,
    }));
    const video = next.find((f) => f.mimeType.startsWith('video/'));
    if (video) {
      setFiles([video]);
      setGifUrl(null);
      setTrimUri(video.uri);
      setTrimDuration(video.durationMs ?? null);
      setPicking(false);
      return;
    }
    setGifUrl(null);
    setFiles(next.slice(0, 10));
    setPicking(false);
  };

  const pickAsset = async (asset: MediaLibrary.Asset) => {
    try {
      const info = await MediaLibrary.getAssetInfoAsync(asset);
      const uri = info.localUri ?? asset.uri;
      const video = asset.mediaType === MediaLibrary.MediaType.video;
      const file: DraftFile = {
        uri,
        fileName: asset.filename || `status-${Date.now()}.${video ? 'mp4' : 'jpg'}`,
        mimeType: video ? 'video/mp4' : 'image/jpeg',
        durationMs: asset.duration ? Math.round(asset.duration * 1000) : null,
      };
      setGifUrl(null);
      setFiles([file]);
      setPicking(false);
      if (video) {
        setTrimUri(file.uri);
        setTrimDuration(file.durationMs ?? null);
      }
    } catch (err) {
      emitToast(apiErrorMessage(err, 'Could not open that photo'));
    }
  };

  const rotate = async () => {
    if (!preview || !preview.mimeType.startsWith('image/')) return;
    const rotated = await ImageManipulator.manipulateAsync(
      preview.uri,
      [{ rotate: 90 }],
      { compress: 0.85, format: ImageManipulator.SaveFormat.JPEG },
    );
    setFiles([{ ...preview, uri: rotated.uri, mimeType: 'image/jpeg' }, ...files.slice(1)]);
  };

  const cropSquare = async () => {
    if (!preview || !preview.mimeType.startsWith('image/')) return;
    const sized = await ImageManipulator.manipulateAsync(preview.uri, [], {
      compress: 1,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    const edge = Math.min(sized.width, sized.height);
    const cropped = await ImageManipulator.manipulateAsync(
      sized.uri,
      [
        {
          crop: {
            originX: Math.round((sized.width - edge) / 2),
            originY: Math.round((sized.height - edge) / 2),
            width: edge,
            height: edge,
          },
        },
      ],
      { compress: 0.85, format: ImageManipulator.SaveFormat.JPEG },
    );
    setFiles([{ ...preview, uri: cropped.uri, mimeType: 'image/jpeg' }, ...files.slice(1)]);
  };

  const overlaysJson = useMemo(() => {
    if (!overlayText.trim() && stickers.length === 0 && strokes.length === 0) {
      return undefined;
    }
    return JSON.stringify({
      strokes: strokes.map((d) => ({ color: '#ffffff', d })),
      texts: overlayText.trim()
        ? [{ text: overlayText.trim(), x: 0.1, y: 0.42, color: '#ffffff' }]
        : [],
      stickers: stickers.map((emoji, i) => ({
        emoji,
        x: 0.12 + (i % 3) * 0.28,
        y: 0.18,
      })),
    });
  }, [overlayText, stickers, strokes]);

  const drawResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => drawing,
        onMoveShouldSetPanResponder: () => drawing,
        onPanResponderGrant: (evt) => {
          const { locationX, locationY } = evt.nativeEvent;
          currentStroke.current = `M ${locationX} ${locationY}`;
        },
        onPanResponderMove: (evt) => {
          const { locationX, locationY } = evt.nativeEvent;
          currentStroke.current += ` L ${locationX} ${locationY}`;
        },
        onPanResponderRelease: () => {
          if (currentStroke.current) {
            setStrokes((cur) => [...cur, currentStroke.current]);
            currentStroke.current = '';
          }
        },
      }),
    [drawing],
  );

  const publish = async () => {
    if (busy) return;
    const items: Array<{ file?: DraftFile; gif?: string }> = [];
    if (gifUrl) items.push({ gif: gifUrl });
    else if (files.length) files.forEach((file) => items.push({ file }));
    else items.push({});
    if (isText && !text.trim()) {
      emitToast('Add words or media');
      return;
    }
    for (const entry of items) {
      if (!entry.file?.mimeType.startsWith('video/')) continue;
      try {
        const info = await FileSystem.getInfoAsync(entry.file.uri);
        if (info.exists && 'size' in info && typeof info.size === 'number' && info.size >= 5 * 1024 * 1024) {
          emitToast('Status videos must be under 5 MB');
          return;
        }
      } catch {
        // The server checks the uploaded size if the local size is unavailable.
      }
    }
    setBusy(true);
    setFailed(false);
    const controller = new AbortController();
    setAbort(controller);
    try {
      for (let i = 0; i < items.length; i += 1) {
        const entry = items[i];
        await createStatus(
          {
            text: isText ? text.trim() : '',
            caption: isText ? '' : caption.trim() || text.trim(),
            kind: entry.gif
              ? 'GIF'
              : entry.file?.mimeType.startsWith('video/')
                ? 'VIDEO'
                : entry.file
                  ? 'IMAGE'
                  : 'TEXT',
            backgroundColor: isText ? bg : undefined,
            fontStyle: isText ? fontStyle : undefined,
            textAlign: isText ? align : undefined,
            overlaysJson,
            gifUrl: entry.gif,
            audienceMode,
            audienceUserIds: audienceIds,
            mentionUserIds: mentionIds,
            clientId: randomUUID(),
            file: entry.file ?? null,
          },
          {
            signal: controller.signal,
            onProgress: (ratio) =>
              setProgress((i + ratio) / items.length),
          },
        );
      }
      emitToast('Status live for 24 hours');
      onPosted();
    } catch (err) {
      if ((err as { name?: string }).name === 'CanceledError') {
        emitToast('Upload cancelled');
      } else {
        setFailed(true);
        emitToast(apiErrorMessage(err, 'Could not share status'));
      }
    } finally {
      setBusy(false);
      setAbort(null);
    }
  };

  const filtered = contacts.filter((c) =>
    `${c.name} ${c.inGameName ?? ''}`.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={[styles.root, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12 }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.head}>
          <SoftPressable
            onPress={() => {
              if (!picking) {
                setFiles([]);
                setGifUrl(null);
                setText('');
                setCaption('');
                setPicking(true);
                return;
              }
              onClose();
            }}
            accessibilityLabel="Close status composer"
          >
            <AppIcon name={picking ? 'close' : 'chevron-back'} size={22} color={colors.text} />
          </SoftPressable>
          <Text style={styles.title}>Add status</Text>
          <SoftPressable
            onPress={() => {
              void loadContacts();
              setPicker('audience');
            }}
            accessibilityLabel="Status privacy"
          >
            <AppIcon name="people-outline" size={22} color={colors.text} />
          </SoftPressable>
        </View>

        {picking ? (
          <View style={{ flex: 1 }}>
            <View style={styles.galleryHead}>
              <Text style={styles.recents}>Recents</Text>
              <SoftPressable
                onPress={() => {
                  setFiles([]);
                  setGifUrl(null);
                  setPicking(false);
                }}
              >
                <Text style={styles.actionLabel}>Text</Text>
              </SoftPressable>
            </View>
            {galleryError ? <Text style={styles.galleryError}>{galleryError}</Text> : null}
            <FlatList
              data={[{ id: 'camera' } as MediaLibrary.Asset, ...recents]}
              keyExtractor={(item, index) => item.id || `cam-${index}`}
              numColumns={3}
              columnWrapperStyle={styles.galleryRow}
              renderItem={({ item, index }) =>
                index === 0 ? (
                  <SoftPressable
                    style={[styles.galleryCell, { width: tile, height: tile }]}
                    onPress={() => void pick(true, false)}
                    accessibilityLabel="Camera"
                  >
                    <AppIcon name="camera-outline" size={28} color="#fff" />
                  </SoftPressable>
                ) : (
                  <SoftPressable
                    style={{ width: tile, height: tile }}
                    onPress={() => void pickAsset(item)}
                    accessibilityLabel={
                      item.mediaType === MediaLibrary.MediaType.video
                        ? 'Status video'
                        : 'Status photo'
                    }
                  >
                    <Image
                      source={{ uri: item.uri }}
                      style={{ width: tile, height: tile }}
                      contentFit="cover"
                    />
                    {item.mediaType === MediaLibrary.MediaType.video ? (
                      <Text style={styles.videoBadge}>Video</Text>
                    ) : null}
                  </SoftPressable>
                )
              }
            />
            <Text style={styles.mediaHint}>
              Photos, or videos under 5 MB. Up to 10 statuses in a day, one
              after another. Deleted statuses still count toward the 10.
            </Text>
            <View style={styles.galleryFoot}>
              <SoftPressable style={styles.action} onPress={() => setGifOpen(true)}>
                <Text style={styles.actionLabel}>GIF</Text>
              </SoftPressable>
              <SoftPressable style={styles.action} onPress={() => void pick(false, true)}>
                <Text style={styles.actionLabel}>Videos</Text>
              </SoftPressable>
            </View>
          </View>
        ) : (
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {isText ? (
            <View style={[styles.textCanvas, { backgroundColor: bg }]}>
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder="Leave a line for the squad"
                placeholderTextColor="rgba(255,255,255,0.6)"
                maxLength={STATUS_MAX_TEXT}
                multiline
                autoFocus
                style={[
                  styles.textInput,
                  {
                    textAlign: align,
                    fontWeight: fontStyle === 'light' ? '400' : '800',
                    fontStyle: fontStyle === 'italic' ? 'italic' : 'normal',
                  },
                ]}
                accessibilityLabel="Status text"
              />
            </View>
          ) : preview?.mimeType.startsWith('video/') ? (
            <Video
              source={{ uri: preview.uri }}
              style={styles.preview}
              resizeMode={ResizeMode.CONTAIN}
              useNativeControls
            />
          ) : gifUrl ? (
            <Image source={{ uri: gifUrl }} style={styles.preview} contentFit="contain" />
          ) : preview ? (
            <View style={styles.preview} {...(drawing ? drawResponder.panHandlers : {})}>
              <Image source={{ uri: preview.uri }} style={styles.preview} contentFit="cover" />
              <Svg style={StyleSheet.absoluteFill}>
                {strokes.map((d, i) => (
                  <Path key={i} d={d} stroke="#fff" strokeWidth={4} fill="none" />
                ))}
              </Svg>
            </View>
          ) : null}

          {!isText ? (
            <TextInput
              value={caption}
              onChangeText={setCaption}
              placeholder="Add a caption"
              placeholderTextColor={colors.textMuted}
              maxLength={STATUS_MAX_TEXT}
              style={styles.caption}
            />
          ) : null}

          {isText ? (
            <>
              <View style={styles.row}>
                {BACKGROUNDS.map((color) => (
                  <SoftPressable
                    key={color}
                    onPress={() => setBg(color)}
                    style={[styles.swatch, { backgroundColor: color, borderColor: bg === color ? colors.chrome : 'transparent' }]}
                  />
                ))}
              </View>
              <View style={styles.row}>
                {FONTS.map((font) => (
                  <SoftPressable key={font.id} onPress={() => setFontStyle(font.id)} style={styles.chip}>
                    <Text style={styles.chipLabel}>{font.label}</Text>
                  </SoftPressable>
                ))}
                {(['left', 'center', 'right'] as const).map((value) => (
                  <SoftPressable key={value} onPress={() => setAlign(value)} style={styles.chip}>
                    <Text style={styles.chipLabel}>{value}</Text>
                  </SoftPressable>
                ))}
              </View>
            </>
          ) : null}
          <View style={styles.row}>
            {EMOJIS.map((emoji) => (
              <SoftPressable
                key={emoji}
                onPress={() => (isText ? setText((t) => t + emoji) : setCaption((t) => t + emoji))}
              >
                <Text style={{ fontSize: 22 }}>{emoji}</Text>
              </SoftPressable>
            ))}
          </View>

          <View style={styles.row}>
            <SoftPressable style={styles.action} onPress={() => setGifOpen(true)}>
              <Text style={styles.actionLabel}>GIF</Text>
            </SoftPressable>
            <SoftPressable style={styles.action} onPress={() => void rotate()}>
              <Text style={styles.actionLabel}>Rotate</Text>
            </SoftPressable>
            <SoftPressable style={styles.action} onPress={() => void cropSquare()}>
              <Text style={styles.actionLabel}>Crop</Text>
            </SoftPressable>
            <SoftPressable style={styles.action} onPress={() => setDrawing((v) => !v)}>
              <Text style={styles.actionLabel}>{drawing ? 'Drawing on' : 'Draw'}</Text>
            </SoftPressable>
            <SoftPressable
              style={styles.action}
              onPress={() => {
                void loadContacts();
                setPicker('mention');
              }}
            >
              <Text style={styles.actionLabel}>Mention</Text>
            </SoftPressable>
          </View>

          {!isText ? (
            <>
              <TextInput
                value={overlayText}
                onChangeText={setOverlayText}
                placeholder="Text overlay"
                placeholderTextColor={colors.textMuted}
                style={styles.caption}
              />
              <View style={styles.row}>
                {STICKERS.map((emoji) => (
                  <SoftPressable
                    key={emoji}
                    onPress={() =>
                      setStickers((cur) =>
                        cur.includes(emoji) ? cur.filter((e) => e !== emoji) : [...cur, emoji],
                      )
                    }
                  >
                    <Text style={{ fontSize: 24 }}>{emoji}</Text>
                  </SoftPressable>
                ))}
              </View>
            </>
          ) : null}

          {busy ? (
            <View style={styles.progressWrap}>
              <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
              <SoftPressable onPress={() => abort?.abort()}>
                <Text style={styles.chipLabel}>Cancel upload</Text>
              </SoftPressable>
            </View>
          ) : null}

          <SoftPressable
            style={[styles.saveBtn, busy ? styles.saveDisabled : null]}
            onPress={() => void publish()}
            disabled={busy}
            accessibilityLabel="Share Status"
          >
            {busy ? (
              <ActivityIndicator color={colors.chromeInk} />
            ) : (
              <Text style={styles.saveLabel}>{failed ? 'Retry upload' : 'Share Status'}</Text>
            )}
          </SoftPressable>
        </ScrollView>
        )}

        <VideoTrimModal
          uri={trimUri}
          durationMs={trimDuration}
          onCancel={() => setTrimUri(null)}
          onDone={(result) => {
            setFiles((cur) =>
              cur[0] ? [{ ...cur[0], uri: result.uri, durationMs: result.durationMs }] : cur,
            );
            setTrimUri(null);
          }}
        />

        <Modal visible={gifOpen} animationType="slide" onRequestClose={() => setGifOpen(false)}>
          <View style={[styles.root, { paddingTop: insets.top + 8 }]}>
            <View style={styles.head}>
              <SoftPressable onPress={() => setGifOpen(false)}>
                <AppIcon name="close" size={22} color={colors.text} />
              </SoftPressable>
              <Text style={styles.title}>GIF</Text>
              <View style={{ width: 22 }} />
            </View>
            <TextInput
              value={gifQuery}
              onChangeText={setGifQuery}
              placeholder="Search GIFs"
              placeholderTextColor={colors.textMuted}
              style={styles.caption}
            />
            <GifPicker
              query={gifQuery}
              onPick={(gif: GifResult) => {
                setGifUrl(gif.url);
                setFiles([]);
                setGifOpen(false);
                setPicking(false);
              }}
            />
          </View>
        </Modal>

        <Modal visible={!!picker} animationType="slide" onRequestClose={() => setPicker(null)}>
          <View style={[styles.root, { paddingTop: insets.top + 8 }]}>
            <View style={styles.head}>
              <SoftPressable onPress={() => setPicker(null)}>
                <AppIcon name="close" size={22} color={colors.text} />
              </SoftPressable>
              <Text style={styles.title}>
                {picker === 'mention' ? 'Mention' : 'Audience'}
              </Text>
              <View style={{ width: 22 }} />
            </View>
            {picker === 'audience' ? (
              <View style={styles.row}>
                {(
                  [
                    ['CONTACTS', 'My Contacts'],
                    ['CONTACTS_EXCEPT', 'Contacts Except'],
                    ['ONLY_SHARE_WITH', 'Only Share With'],
                  ] as const
                ).map(([mode, label]) => (
                  <SoftPressable
                    key={mode}
                    style={styles.chip}
                    onPress={() => setAudienceMode(mode)}
                  >
                    <Text style={styles.chipLabel}>
                      {audienceMode === mode ? `✓ ${label}` : label}
                    </Text>
                  </SoftPressable>
                ))}
              </View>
            ) : null}
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search contacts"
              placeholderTextColor={colors.textMuted}
              style={styles.caption}
            />
            <ScrollView>
              {filtered.map((contact) => {
                const selected =
                  picker === 'mention'
                    ? mentionIds.includes(contact.userId)
                    : audienceIds.includes(contact.userId);
                return (
                  <SoftPressable
                    key={contact.userId}
                    style={styles.contactRow}
                    onPress={() => {
                      if (picker === 'mention') {
                        setMentionIds((cur) =>
                          cur.includes(contact.userId)
                            ? cur.filter((id) => id !== contact.userId)
                            : [...cur, contact.userId],
                        );
                      } else {
                        setAudienceIds((cur) =>
                          cur.includes(contact.userId)
                            ? cur.filter((id) => id !== contact.userId)
                            : [...cur, contact.userId],
                        );
                      }
                    }}
                  >
                    <Text style={styles.contactName}>{contact.name}</Text>
                    <Text style={styles.chipLabel}>{selected ? 'Selected' : ''}</Text>
                  </SoftPressable>
                );
              })}
            </ScrollView>
          </View>
        </Modal>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function composerStyles(c: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: c.bg },
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingBottom: 12,
    },
    title: { color: c.text, fontSize: 17, fontWeight: '800' },
    body: { paddingHorizontal: 18, paddingBottom: 24, gap: 10 },
    textCanvas: {
      minHeight: 220,
      borderRadius: 18,
      padding: 16,
      justifyContent: 'center',
    },
    textInput: { color: '#fff', fontSize: 26, minHeight: 160 },
    preview: { width: '100%', height: 280, borderRadius: 16, backgroundColor: '#000' },
    caption: {
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      borderRadius: 14,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: c.text,
    },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
    swatch: { width: 28, height: 28, borderRadius: 14, borderWidth: 2 },
    chip: {
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    chipLabel: { color: c.text, fontWeight: '700', fontSize: 12 },
    action: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 12,
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    actionLabel: { color: c.text, fontWeight: '700' },
    saveBtn: {
      marginTop: 8,
      backgroundColor: c.chrome,
      borderRadius: 16,
      paddingVertical: 14,
      alignItems: 'center',
    },
    saveDisabled: { opacity: 0.5 },
    saveLabel: { color: c.chromeInk, fontWeight: '800', fontSize: 15 },
    progressWrap: { gap: 8 },
    progressFill: { height: 6, backgroundColor: c.link, borderRadius: 4 },
    contactRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingHorizontal: 18,
      paddingVertical: 12,
    },
    contactName: { color: c.text, fontWeight: '700' },
    galleryHead: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingBottom: 8,
    },
    recents: { color: c.text, fontWeight: '800', fontSize: 16 },
    galleryCell: {
      backgroundColor: '#111318',
      alignItems: 'center',
      justifyContent: 'center',
    },
    galleryError: { color: c.textMuted, paddingHorizontal: 16, paddingBottom: 8 },
    mediaHint: {
      color: c.textMuted,
      fontSize: 12,
      lineHeight: 17,
      paddingHorizontal: 16,
      paddingTop: 6,
    },
    galleryRow: { gap: 2 },
    videoBadge: {
      position: 'absolute',
      right: 6,
      bottom: 6,
      color: '#fff',
      fontWeight: '800',
      fontSize: 11,
    },
    galleryFoot: {
      flexDirection: 'row',
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
  });
}
