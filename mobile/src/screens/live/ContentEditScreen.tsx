import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { ResizeMode, Video } from 'expo-av';
import * as ImagePicker from 'expo-image-picker';
import * as MediaLibrary from 'expo-media-library';
import { Screen } from '../../brand/Screen';
import { ThemeColors } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import { AppIcon, AppIconName } from '../../ui/AppIcon';
import { SoftPressable } from '../../ui/SoftPressable';
import { emitToast } from '../../ui/toastBus';
import {
  CroppedImage,
  ImageCropModal,
} from '../chat/ImageCropModal';
import {
  ImageResizeModal,
  ResizedImage,
} from './ImageResizeModal';
import {
  CompressedVideo,
  VideoCompressModal,
} from './VideoCompressModal';
import { TrimmedVideo, VideoTrimModal } from './VideoTrimModal';

type Media =
  | { kind: 'image'; uri: string; width: number; height: number }
  | {
      kind: 'video';
      uri: string;
      width?: number;
      height?: number;
      durationMs?: number;
    };

type Tool = 'crop' | 'resize' | 'trim' | 'compress';

/**
 * Streaming & Content Tools → Editing.
 * Select a photo or video once, then apply tools to it — full photo editor
 * (crop / adjust / effects / resize / text / frames), trim, compress —
 * and save the result when done. Photos open the editor immediately.
 */
export function ContentEditScreen() {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [busy, setBusy] = useState(false);
  const [media, setMedia] = useState<Media | null>(null);
  const [activeTool, setActiveTool] = useState<Tool | null>(null);

  const pickMedia = async () => {
    setBusy(true);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        emitToast('Photo library permission is required');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.All,
        quality: 1,
        allowsEditing: false,
        exif: false,
      });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      if (asset.type === 'video') {
        setMedia({
          kind: 'video',
          uri: asset.uri,
          width: asset.width,
          height: asset.height,
          // expo-image-picker documents duration in seconds.
          durationMs:
            typeof asset.duration === 'number' && asset.duration > 0
              ? Math.round(asset.duration * 1000)
              : undefined,
        });
        setActiveTool(null);
      } else {
        setMedia({
          kind: 'image',
          uri: asset.uri,
          width: asset.width ?? 0,
          height: asset.height ?? 0,
        });
        // Open the full editor right away — Effects / Adjust / Frames live there.
        setActiveTool('crop');
      }
    } catch {
      emitToast('Could not open the media picker');
    } finally {
      setBusy(false);
    }
  };

  const applyImage = (result: CroppedImage | ResizedImage) => {
    setActiveTool(null);
    setMedia({
      kind: 'image',
      uri: result.uri,
      width: result.width,
      height: result.height,
    });
  };

  const applyVideo = (result: TrimmedVideo | CompressedVideo) => {
    setActiveTool(null);
    setMedia((prev) => ({
      kind: 'video',
      uri: result.uri,
      width: prev?.kind === 'video' ? prev.width : undefined,
      height: prev?.kind === 'video' ? prev.height : undefined,
      durationMs:
        'durationMs' in result
          ? result.durationMs
          : prev?.kind === 'video'
            ? prev.durationMs
            : undefined,
    }));
  };

  const startOver = () => {
    setActiveTool(null);
    setMedia(null);
  };

  const saveAndFinish = async () => {
    if (!media) return;
    setBusy(true);
    try {
      const saved = await saveToGallery(media.uri);
      emitToast(saved ? 'Saved to your gallery' : 'Could not save to gallery');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.wrap}>
        <Text style={styles.title}>Editing</Text>
        <Text style={styles.body}>
          Select a photo to open the editor (crop, adjust, effects, resize,
          text, frames), or pick a video to trim / compress — then save.
        </Text>

        {!media ? (
          <SoftPressable
            style={styles.uploadCard}
            onPress={() => void pickMedia()}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Select photo or video"
          >
            <View style={styles.cardIcon}>
              <AppIcon
                name="cloud-upload-outline"
                size={22}
                color={colors.chromeInk}
              />
            </View>
            <View style={styles.cardBody}>
              <Text style={styles.cardTitle}>Select Photo or Video</Text>
              <Text style={styles.cardSub}>
                Pick media from your library to start editing
              </Text>
            </View>
          </SoftPressable>
        ) : (
          <>
            <View style={styles.previewCard}>
              <Text style={styles.previewLabel}>Working Copy</Text>
              {media.kind === 'image' ? (
                <Image
                  source={{ uri: media.uri }}
                  style={styles.previewImage}
                  resizeMode="contain"
                  accessibilityLabel="Selected image"
                />
              ) : (
                <Video
                  source={{ uri: media.uri }}
                  style={styles.previewImage}
                  resizeMode={ResizeMode.CONTAIN}
                  useNativeControls
                  shouldPlay={false}
                />
              )}
            </View>

            <Text style={styles.section}>Tools</Text>
            <View style={styles.iconRow}>
              {media.kind === 'image' ? (
                <>
                  <ToolIcon
                    icon="sparkles-outline"
                    label="Edit"
                    onPress={() => setActiveTool('crop')}
                    disabled={busy}
                    colors={colors}
                    styles={styles}
                  />
                  <ToolIcon
                    icon="expand"
                    label="Resize"
                    onPress={() => setActiveTool('resize')}
                    disabled={busy}
                    colors={colors}
                    styles={styles}
                  />
                </>
              ) : (
                <>
                  <ToolIcon
                    icon="videocam-outline"
                    label="Trim"
                    onPress={() => setActiveTool('trim')}
                    disabled={busy}
                    colors={colors}
                    styles={styles}
                  />
                  <ToolIcon
                    icon="contract"
                    label="Compress"
                    onPress={() => setActiveTool('compress')}
                    disabled={busy}
                    colors={colors}
                    styles={styles}
                  />
                </>
              )}
              <ToolIcon
                icon="refresh"
                label="New"
                onPress={startOver}
                disabled={busy}
                colors={colors}
                styles={styles}
              />
            </View>

            {busy ? (
              <ActivityIndicator color={colors.chrome} style={styles.spinner} />
            ) : (
              <Pressable
                style={styles.saveButton}
                onPress={() => void saveAndFinish()}
                accessibilityRole="button"
                accessibilityLabel="Save to gallery"
              >
                <AppIcon name="checkmark" size={18} color={colors.chromeInk} />
                <Text style={styles.saveButtonText}>Save</Text>
              </Pressable>
            )}
          </>
        )}
      </ScrollView>

      <ImageCropModal
        uri={media?.kind === 'image' && activeTool === 'crop' ? media.uri : null}
        width={media?.kind === 'image' ? media.width : undefined}
        height={media?.kind === 'image' ? media.height : undefined}
        doneLabel="Apply"
        failToast="Could not crop that photo — keeping the original."
        onCancel={() => setActiveTool(null)}
        onDone={applyImage}
      />

      <ImageResizeModal
        uri={
          media?.kind === 'image' && activeTool === 'resize' ? media.uri : null
        }
        width={media?.kind === 'image' ? media.width : undefined}
        height={media?.kind === 'image' ? media.height : undefined}
        onCancel={() => setActiveTool(null)}
        onDone={applyImage}
      />

      <VideoTrimModal
        uri={media?.kind === 'video' && activeTool === 'trim' ? media.uri : null}
        durationMs={media?.kind === 'video' ? media.durationMs : undefined}
        onCancel={() => setActiveTool(null)}
        onDone={applyVideo}
      />

      <VideoCompressModal
        uri={
          media?.kind === 'video' && activeTool === 'compress' ? media.uri : null
        }
        onCancel={() => setActiveTool(null)}
        onDone={applyVideo}
      />
    </Screen>
  );
}

function ToolIcon({
  icon,
  label,
  onPress,
  disabled,
  colors,
  styles,
}: {
  icon: AppIconName;
  label: string;
  onPress: () => void;
  disabled: boolean;
  colors: ThemeColors;
  styles: ReturnType<typeof makeStyles>;
}) {
  return (
    <SoftPressable
      style={styles.iconButton}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={styles.iconCircle}>
        <AppIcon name={icon} size={20} color={colors.chromeInk} />
      </View>
      <Text style={styles.iconLabel}>{label}</Text>
    </SoftPressable>
  );
}

async function saveToGallery(uri: string): Promise<boolean> {
  try {
    const perm = await MediaLibrary.requestPermissionsAsync();
    if (!perm.granted) return false;
    await MediaLibrary.saveToLibraryAsync(uri);
    return true;
  } catch {
    return false;
  }
}

function makeStyles(c: ThemeColors) {
  return {
    wrap: { padding: 20, paddingBottom: 40, gap: 12 },
    title: {
      color: c.text,
      fontSize: 28,
      fontWeight: '700' as const,
      letterSpacing: -0.4,
    },
    body: {
      color: c.textMuted,
      fontSize: 15,
      lineHeight: 22,
      marginBottom: 4,
    },
    section: {
      color: c.textDim,
      fontSize: 11,
      fontWeight: '800' as const,
      letterSpacing: 1,
      textTransform: 'uppercase' as const,
      marginTop: 8,
      marginBottom: -2,
    },
    uploadCard: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 12,
      padding: 14,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    cardIcon: {
      width: 44,
      height: 44,
      borderRadius: 12,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      backgroundColor: c.chrome,
    },
    cardBody: { flex: 1, minWidth: 0, gap: 2 },
    cardTitle: {
      color: c.text,
      fontSize: 16,
      fontWeight: '700' as const,
    },
    cardSub: {
      color: c.textMuted,
      fontSize: 13,
      lineHeight: 18,
    },
    iconRow: {
      flexDirection: 'row' as const,
      flexWrap: 'wrap' as const,
      gap: 16,
    },
    iconButton: {
      alignItems: 'center' as const,
      gap: 6,
      width: 68,
    },
    iconCircle: {
      width: 48,
      height: 48,
      borderRadius: 24,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      backgroundColor: c.chrome,
      borderWidth: 1,
      borderColor: c.border,
    },
    iconLabel: {
      color: c.textMuted,
      fontSize: 12,
      fontWeight: '600' as const,
      textAlign: 'center' as const,
    },
    saveButton: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      gap: 8,
      marginTop: 8,
      padding: 14,
      borderRadius: 14,
      backgroundColor: c.chrome,
    },
    saveButtonText: {
      color: c.chromeInk,
      fontSize: 16,
      fontWeight: '700' as const,
    },
    spinner: { marginTop: 8 },
    previewCard: {
      gap: 10,
      padding: 14,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    previewLabel: {
      color: c.textDim,
      fontSize: 11,
      fontWeight: '800' as const,
      letterSpacing: 1,
      textTransform: 'uppercase' as const,
    },
    previewImage: {
      width: '100%' as const,
      height: 220,
      borderRadius: 10,
      backgroundColor: c.surface,
    },
  };
}
