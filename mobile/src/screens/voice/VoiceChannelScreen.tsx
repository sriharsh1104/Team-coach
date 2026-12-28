import React, {
  Component,
  ErrorInfo,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Alert,
  Animated,
  View,
  Text,
  Pressable,
  FlatList,
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Platform,
  Modal,
  StatusBar,
  useWindowDimensions,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getToken } from '../../storage/tokenStorage';
import * as voiceApi from '../../api/voice';
import type { VoiceRoomKind } from '../../api/voice';
import { VoiceConfig, VoiceOccupant, VoiceRoom } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { useVoiceContext } from '../../voice/VoiceContext';
import { ensureLiveKitGlobals } from '../../voice/ensureLiveKitGlobals';
import { useVoiceOccupancy } from '../../voice/useVoiceOccupancy';
import { VoiceChannelController, VoiceParticipant, ConnectionQualityLevel } from '../../voice/types';
import { localPreviewMirror } from '../../voice/cameraSwitch';
import { useCallDuration, useDirectCallDuration } from '../../voice/callDuration';
import { Screen } from '../../brand/Screen';
import { AppIcon } from '../../ui/AppIcon';
import { haptic } from '../../ui/haptics';
import { ButtonLabel } from '../../ui/ButtonLabel';
import { SkeletonList } from '../../ui/Skeleton';
import { emitToast } from '../../ui/toastBus';
import { AppErrorState } from '../../ui/AppError';
import { apiErrorMessage } from '../../api/apiErrorMessage';
import { consumePendingAutoJoin } from '../../notifications/openVoiceChannel';
import { ChannelAvatar } from '../chat/ChannelAvatar';
import { AudioOutputPicker } from './AudioOutputPicker';
import { MusicSharePicker } from './MusicSharePicker';
import { VoiceMoreSheet } from './VoiceMoreSheet';
import { DirectCallHost } from './DirectCallScreen';
import { VoicePingSheet } from './VoicePingSheet';
import { useSharedStyles } from '../shared';
import { ThemeColors } from '../../theme';
import { useTheme } from '../../theme/ThemeContext';
import { useThemedStyles } from '../../theme/useThemedStyles';
import {
  VOICE_PRESETS,
  VoicePreset,
  getVoiceChangerStatus,
  getVoicePreset,
  isVoiceChangerAvailable,
  setVoicePreset,
} from '../../voice/voiceChanger';

export function loadVideoView(): React.ComponentType<{
  videoTrack?: unknown;
  style?: object;
  objectFit?: 'cover' | 'contain';
  mirror?: boolean;
}> | null {
  if (Platform.OS === 'web') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@livekit/react-native').VideoView;
  } catch {
    return null;
  }
}

/** Easy − / + volume for one remote person (0–5 steps). Tap name to mute. */
function ParticipantVolumeControl({
  volume,
  onSetVolume,
  muted,
}: {
  volume: number;
  onSetVolume: (v: number) => void;
  muted: boolean;
}) {
  const step = Math.round(Math.max(0, Math.min(1, volume)) * 5);
  const bump = (delta: number) => {
    const next = Math.max(0, Math.min(5, step + delta));
    onSetVolume(next / 5);
  };
  return (
    <View style={styles.volRow}>
      <Pressable
        hitSlop={8}
        style={[styles.volBtn, step === 0 && styles.volBtnDisabled]}
        onPress={() => bump(-1)}
        disabled={step === 0}
        accessibilityLabel="Volume down"
      >
        <Text style={styles.volBtnText}>−</Text>
      </Pressable>
      <Text style={[styles.volLabel, muted && styles.volLabelMuted]}>
        {muted ? 'Mute' : `${step}/5`}
      </Text>
      <Pressable
        hitSlop={8}
        style={[styles.volBtn, step === 5 && styles.volBtnDisabled]}
        onPress={() => bump(1)}
        disabled={step === 5}
        accessibilityLabel="Volume up"
      >
        <Text style={styles.volBtnText}>+</Text>
      </Pressable>
    </View>
  );
}

export function loadRtcView(): React.ComponentType<{
  streamURL: string;
  style?: object;
  objectFit?: 'cover' | 'contain';
  mirror?: boolean;
  zOrder?: number;
}> | null {
  if (Platform.OS === 'web') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@livekit/react-native-webrtc').RTCView;
  } catch {
    return null;
  }
}

function ScreenShareViewer({
  voice,
}: {
  voice: VoiceChannelController;
}) {
  const shares = voice.screenShares?.length
    ? voice.screenShares
    : voice.screenShare
      ? [voice.screenShare]
      : [];
  const share = voice.screenShare;
  const insets = useSafeAreaInsets();
  const [fullscreen, setFullscreen] = useState(false);
  const VideoView = useMemo(() => loadVideoView(), []);
  const RtcView = useMemo(() => loadRtcView(), []);

  useEffect(() => {
    if (!share) setFullscreen(false);
  }, [share]);

  if (!share && shares.length === 0) return null;
  if (!share) return null;

  const title = share.isLocal
    ? 'You are sharing your screen'
    : `${share.participantName} is sharing`;
  // Android's getDisplayMedia is video-only, so the mic is the only audio
  // going out either way — saying "media audio" promised something we do
  // not send.
  const audioHint = share.isLocal
    ? 'Your mic keeps going — screen video only, no device audio'
    : 'Screen video — you still hear them on the mic';

  // Never render a live loopback of your OWN screen share. Android's screen
  // capture is a mirror of the whole device display, and a SurfaceView-based
  // VideoView sits on its own hardware-composited layer outside the normal
  // view tree — showing your own capture here means the capture would need
  // to contain a smaller copy of itself, which the renderer just resolves to
  // solid black. That black rectangle is exactly what got captured and sent
  // on to everyone else too (this box was taking up most/all of the shared
  // frame), which is why both "I see a black screen" and "they see nothing"
  // were really the same bug: this live self-preview should never have
  // existed — every other call app just shows a confirmation message here.
  const videoNode =
    !share.isLocal && share.streamURL && RtcView ? (
      <RtcView
        streamURL={share.streamURL}
        style={fullscreen ? styles.shareVideoFull : styles.shareVideo}
        objectFit="contain"
      />
    ) : VideoView && share.videoTrack && !share.isLocal ? (
      <VideoView
        videoTrack={share.videoTrack}
        style={fullscreen ? styles.shareVideoFull : styles.shareVideo}
        objectFit="contain"
      />
    ) : (
      <View style={fullscreen ? styles.sharePlaceholderFull : styles.sharePlaceholder}>
        <Text style={styles.sharePlaceholderText}>
          {share.isLocal
            ? 'Others in this voice call can see your screen'
            : 'Waiting for video…'}
        </Text>
      </View>
    );

  const picker =
    shares.length > 1 ? (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.sharePickerRow}
      >
        {shares.map((s) => {
          const id = s.shareId ?? s.participantId;
          const active = (share.shareId ?? share.participantId) === id;
          return (
            <Pressable
              key={id}
              onPress={() => voice.selectScreenShare?.(id)}
              style={[styles.sharePickerChip, active && styles.sharePickerChipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={
                s.isLocal ? 'Your screen share' : `${s.participantName}'s screen`
              }
            >
              <Text
                style={[
                  styles.sharePickerChipText,
                  active && styles.sharePickerChipTextActive,
                ]}
                numberOfLines={1}
              >
                {s.isLocal ? 'You' : s.participantName}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    ) : null;

  const header = (
    <View style={[styles.shareHeader, fullscreen && { paddingTop: Math.max(insets.top, 8) }]}>
      <AppIcon name="phone-portrait-outline" size={14} color="#22c55e" />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.shareHeaderText} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.shareAudioHint} numberOfLines={1}>
          {audioHint}
        </Text>
      </View>
      <Pressable
        onPress={() => setFullscreen((v) => !v)}
        hitSlop={10}
        accessibilityLabel={fullscreen ? 'Exit full screen' : 'Full screen'}
        style={styles.shareIconBtn}
      >
        <AppIcon name={fullscreen ? 'contract' : 'expand'} size={18} color="#fff" />
      </Pressable>
      {share.isLocal ? (
        <Pressable
          onPress={voice.toggleScreenShare}
          hitSlop={8}
          accessibilityLabel="Stop screen share"
        >
          <Text style={styles.shareStop}>Stop</Text>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <>
      <View style={styles.shareBox}>
        {header}
        {picker}
        <Pressable onPress={() => setFullscreen(true)} accessibilityLabel="Open full screen">
          {videoNode}
        </Pressable>
      </View>

      <Modal
        visible={fullscreen}
        animationType="fade"
        supportedOrientations={['portrait', 'landscape']}
        onRequestClose={() => setFullscreen(false)}
      >
        <StatusBar hidden={fullscreen} />
        <View style={styles.shareFullRoot}>
          {header}
          {picker}
          <View style={styles.shareFullBody}>{videoNode}</View>
          <View style={[styles.shareFullFooter, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <Pressable
              style={styles.shareFullExit}
              onPress={() => setFullscreen(false)}
              accessibilityLabel="Exit full screen"
            >
              <AppIcon name="contract" size={18} color="#fff" />
              <Text style={styles.shareFullExitText}>Exit Full Screen</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}

/**
 * One big focused camera view — same pattern as ScreenShareViewer — plus a
 * picker chip row when more than one person is on camera, so you watch
 * whichever single person you choose instead of an equal-tile grid. Works
 * for 1-on-1 Direct (LiveKit) and mediasoup team/guild multi-cam.
 *
 * The focused camera is `voice.cameraShare`, which the hook already keeps
 * pointed at a live share — the moment the person you're watching turns
 * their camera off, their producer closes, `cameraShares` drops them and
 * `cameraShare` falls back to someone else (or clears) on its own, so this
 * component never needs to notice a stopped camera itself.
 */
function CameraViewer({ voice }: { voice: VoiceChannelController }) {
  const shares = useMemo(() => {
    if (voice.cameraShares?.length) return voice.cameraShares;
    return [
      ...(voice.remoteCamera ? [voice.remoteCamera] : []),
      ...(voice.localCamera ? [voice.localCamera] : []),
    ];
  }, [voice.cameraShares, voice.remoteCamera, voice.localCamera]);
  const cam = voice.cameraShare ?? voice.remoteCamera ?? voice.localCamera ?? null;
  const VideoView = useMemo(() => loadVideoView(), []);
  const RtcView = useMemo(() => loadRtcView(), []);

  if (!cam) return null;

  const videoNode =
    RtcView && cam.streamURL ? (
      <RtcView
        streamURL={cam.streamURL}
        style={styles.camVideo}
        objectFit="cover"
        mirror={localPreviewMirror(cam.isLocal, voice.cameraFacing)}
      />
    ) : VideoView && cam.videoTrack ? (
      <VideoView
        videoTrack={cam.videoTrack}
        style={styles.camVideo}
        objectFit="cover"
        mirror={localPreviewMirror(cam.isLocal, voice.cameraFacing)}
      />
    ) : (
      <View style={[styles.camVideo, styles.camPlaceholder]}>
        <Text style={styles.sharePlaceholderText}>
          {cam.isLocal ? 'Starting your camera…' : 'Waiting for video…'}
        </Text>
      </View>
    );

  // A small always-on self-preview, same idea as WhatsApp/FaceTime — without
  // it, the big view can be showing someone else's camera with no way to
  // tell what your own camera is actually pointed at and sending out.
  // Skipped when your own camera already IS the big view, to avoid showing
  // yourself twice (the header's Flip button still reaches it either way).
  const selfPreview =
    voice.isCameraOn && voice.localCamera && !cam.isLocal ? (
      <View style={styles.camSelfPreview} pointerEvents="none">
        {RtcView && voice.localCamera.streamURL ? (
          <RtcView
            streamURL={voice.localCamera.streamURL}
            style={styles.camSelfPreviewVideo}
            objectFit="cover"
            mirror={localPreviewMirror(true, voice.cameraFacing)}
          />
        ) : VideoView && voice.localCamera.videoTrack ? (
          <VideoView
            videoTrack={voice.localCamera.videoTrack}
            style={styles.camSelfPreviewVideo}
            objectFit="cover"
            mirror={localPreviewMirror(true, voice.cameraFacing)}
          />
        ) : null}
      </View>
    ) : null;

  const picker =
    shares.length > 1 ? (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.sharePickerRow}
      >
        {shares.map((s) => {
          const id = s.shareId ?? s.participantId;
          const active = (cam.shareId ?? cam.participantId) === id;
          return (
            <Pressable
              key={id}
              onPress={() => voice.selectCamera?.(id)}
              style={[styles.sharePickerChip, active && styles.sharePickerChipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={s.isLocal ? 'Your camera' : `${s.participantName}'s camera`}
            >
              <Text
                style={[
                  styles.sharePickerChipText,
                  active && styles.sharePickerChipTextActive,
                ]}
                numberOfLines={1}
              >
                {s.isLocal ? 'You' : s.participantName}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    ) : null;

  return (
    <View style={styles.camBox}>
      <View style={styles.camHeader}>
        <AppIcon name="videocam-outline" size={14} color="#22c55e" />
        {/* flex:1 + minWidth:0 so a long name truncates instead of growing
            past the row's width and pushing Stop out past the clipped
            camBox — unclickable and, since camBox clips overflow, invisible
            too, which is exactly where the old header Flip button ended up
            for anyone with a longer name. */}
        <View style={styles.camHeaderTextWrap}>
          <Text style={styles.shareHeaderText} numberOfLines={1}>
            {cam.isLocal ? 'Your camera' : `${cam.participantName}'s camera`}
            {shares.length > 1 ? ` · ${shares.length} on camera` : ''}
          </Text>
        </View>
        {voice.isCameraOn ? (
          <Pressable
            onPress={voice.toggleCamera}
            hitSlop={8}
            accessibilityLabel="Turn off video"
          >
            <Text style={styles.shareStop}>Stop</Text>
          </Pressable>
        ) : null}
      </View>
      {picker}
      <View style={styles.camVideoWrap}>
        {videoNode}
        {selfPreview}
        {/* Flip lives on whichever tile is actually your own camera — the
            self-preview corner normally, or the main view itself when
            nobody else is on camera and your own feed IS the main view —
            same placement WhatsApp uses on its own self-view tile. */}
        {voice.isCameraOn && voice.switchCamera ? (
          <Pressable
            onPress={voice.switchCamera}
            hitSlop={8}
            style={cam.isLocal ? styles.camFlipBtnMain : styles.camFlipBtnSelf}
            accessibilityRole="button"
            accessibilityLabel="Flip camera (front/back)"
          >
            <AppIcon name="camera-reverse-outline" size={16} color="#fff" />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Takes over the whole screen the instant a camera is live, WhatsApp-style:
 * one big focused feed, your own camera as a small corner PIP with the flip
 * icon on it, and a bottom control bar — no roster list, no card chrome.
 * Turns itself off on its own the moment `showCameraStage` goes false again
 * (every camera off) — see the call site in VoiceChannelBody.
 */
function FullscreenVideoCall({
  voice,
  title,
  isDirect,
}: {
  voice: VoiceChannelController;
  title: string;
  isDirect: boolean;
}) {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { width, height } = useWindowDimensions();
  const [moreOpen, setMoreOpen] = useState(false);
  const [musicPickerOpen, setMusicPickerOpen] = useState(false);
  // 1-on-1: double-tap the small tile to swap who is fullscreen.
  const [swapped, setSwapped] = useState(false);
  const lastPipTapAt = useRef(0);
  const remoteJoined = voice.participants.length > 0;
  const roomDuration = useCallDuration(
    voice.connectedAt,
    !isDirect && (voice.status === 'connected' || voice.status === 'connecting'),
  );
  const directDuration = useDirectCallDuration(voice, { enabled: isDirect });
  const duration = isDirect ? directDuration : roomDuration;
  const directStatus =
    isDirect && voice.status === 'connected' && !remoteJoined
      ? 'Ringing…'
      : isDirect && (voice.status === 'connecting' || voice.status === 'idle')
        ? 'Calling…'
        : duration;
  const VideoView = useMemo(() => loadVideoView(), []);
  const RtcView = useMemo(() => loadRtcView(), []);

  const shares = useMemo(() => {
    if (voice.cameraShares?.length) return voice.cameraShares;
    return [
      ...(voice.remoteCamera ? [voice.remoteCamera] : []),
      ...(voice.localCamera ? [voice.localCamera] : []),
    ];
  }, [voice.cameraShares, voice.remoteCamera, voice.localCamera]);

  const remote = voice.remoteCamera;
  const local = voice.localCamera;
  const bothLive = !!(remote && local && voice.isCameraOn);
  const cam = isDirect
    ? swapped && bothLive
      ? local
      : remote ?? local
    : voice.cameraShare ?? remote ?? local ?? null;
  const pip = isDirect
    ? bothLive
      ? swapped
        ? remote
        : local
      : null
    : voice.isCameraOn && local && cam && !cam.isLocal
      ? local
      : null;

  useEffect(() => {
    navigation.setOptions({ headerShown: false });
    return () => navigation.setOptions({ headerShown: true });
  }, [navigation]);

  // Other person on camera → they take the big view. Local stays the PiP
  // until the user double-taps to swap.
  useEffect(() => {
    if (!bothLive) setSwapped(false);
  }, [bothLive]);

  // Caller only mounts this while showCameraStage is true, but a camera can
  // close between renders — bail to nothing for one frame rather than crash;
  // the parent flips back to the roster list right behind it.
  if (!cam) return null;

  const displayName =
    title && title !== 'Call'
      ? title
      : remote?.participantName || voice.participants[0]?.name || title;
  const mainStyle = { width, height, backgroundColor: '#000' };
  const pipW = 108;
  const pipH = 152;

  const videoNode =
    RtcView && cam.streamURL ? (
      <RtcView
        key={cam.streamURL}
        streamURL={cam.streamURL}
        style={mainStyle}
        objectFit="cover"
        mirror={localPreviewMirror(cam.isLocal, voice.cameraFacing)}
        zOrder={0}
      />
    ) : VideoView && cam.videoTrack ? (
      <VideoView
        videoTrack={cam.videoTrack}
        style={mainStyle}
        objectFit="cover"
        mirror={localPreviewMirror(cam.isLocal, voice.cameraFacing)}
      />
    ) : (
      <View style={[mainStyle, styles.camPlaceholder]}>
        <Text style={styles.vcPeerName}>{displayName}</Text>
        <Text style={styles.sharePlaceholderText}>
          {cam.isLocal ? 'Starting your camera…' : 'Waiting for video…'}
        </Text>
      </View>
    );

  const selfPreview = pip ? (
    <Pressable
      onPress={() => {
        if (!isDirect || !bothLive) return;
        const now = Date.now();
        if (now - lastPipTapAt.current < 320) {
          lastPipTapAt.current = 0;
          setSwapped((v) => !v);
          return;
        }
        lastPipTapAt.current = now;
      }}
      style={[
        styles.vcSelfPreview,
        { width: pipW, height: pipH, bottom: insets.bottom + 108 },
      ]}
      accessibilityRole="button"
      accessibilityLabel="Double tap to swap cameras"
    >
      {RtcView && pip.streamURL ? (
        <RtcView
          key={pip.streamURL}
          streamURL={pip.streamURL}
          style={{ width: pipW, height: pipH }}
          objectFit="cover"
          mirror={localPreviewMirror(pip.isLocal, voice.cameraFacing)}
          zOrder={1}
        />
      ) : VideoView && pip.videoTrack ? (
        <VideoView
          videoTrack={pip.videoTrack}
          style={{ width: pipW, height: pipH }}
          objectFit="cover"
          mirror={localPreviewMirror(pip.isLocal, voice.cameraFacing)}
        />
      ) : null}
      {pip.isLocal && voice.switchCamera ? (
        <Pressable
          onPress={voice.switchCamera}
          hitSlop={8}
          style={styles.vcFlipBtnSelf}
          accessibilityRole="button"
          accessibilityLabel="Flip camera (front/back)"
        >
          <AppIcon name="camera-reverse-outline" size={14} color="#fff" />
        </Pressable>
      ) : null}
    </Pressable>
  ) : null;

  const mainFlip =
    cam.isLocal && voice.switchCamera ? (
      <Pressable
        onPress={voice.switchCamera}
        hitSlop={8}
        style={[styles.vcFlipBtnMain, { top: insets.top + 16 }]}
        accessibilityRole="button"
        accessibilityLabel="Flip camera (front/back)"
      >
        <AppIcon name="camera-reverse-outline" size={18} color="#fff" />
      </Pressable>
    ) : null;

  const picker =
    !isDirect && shares.length > 1 ? (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={[styles.sharePickerRow, { marginTop: insets.top + 56 }]}
      >
        {shares.map((s) => {
          const id = s.shareId ?? s.participantId;
          const active = (cam.shareId ?? cam.participantId) === id;
          return (
            <Pressable
              key={id}
              onPress={() => voice.selectCamera?.(id)}
              style={[styles.sharePickerChip, active && styles.sharePickerChipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={s.isLocal ? 'Your camera' : `${s.participantName}'s camera`}
            >
              <Text
                style={[
                  styles.sharePickerChipText,
                  active && styles.sharePickerChipTextActive,
                ]}
                numberOfLines={1}
              >
                {s.isLocal ? 'You' : s.participantName}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    ) : null;

  return (
    <View style={styles.vcRoot}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
      {videoNode}
      {selfPreview}
      {mainFlip}
      {picker}

      <View style={[styles.vcTopBar, { paddingTop: insets.top + 6 }]} pointerEvents="box-none">
        <Pressable
          onPress={() => {
            if (navigation.canGoBack()) navigation.goBack();
          }}
          hitSlop={10}
          accessibilityLabel="Minimize call"
          style={styles.vcTopBtn}
        >
          <AppIcon name="chevron-back" size={26} color="#fff" />
        </Pressable>
        <View style={styles.vcTitleWrap}>
          <Text style={styles.vcTitle} numberOfLines={1}>
            {displayName}
          </Text>
          {directStatus ? <Text style={styles.vcStatus}>{directStatus}</Text> : null}
        </View>
        <View style={styles.vcTopBtn} />
      </View>

      <View
        style={[
          styles.vcBottomBar,
          { bottom: Math.max(insets.bottom, 10), paddingBottom: 10 },
        ]}
      >
          <Pressable
            style={styles.vcCtrlBtn}
            onPress={() => setMoreOpen(true)}
            accessibilityLabel="More options"
          >
            <AppIcon name="ellipsis-vertical" size={22} color="#fff" />
          </Pressable>
          <AudioOutputPicker enabled style={StyleSheet.flatten(styles.vcCtrlBtn)} />
          <Pressable
            style={[styles.vcCtrlBtn, !voice.isCameraOn && styles.vcCtrlBtnMuted]}
            onPress={voice.toggleCamera}
            accessibilityLabel={voice.isCameraOn ? 'Turn off video' : 'Turn on video'}
          >
            <AppIcon name="videocam-outline" size={22} color="#fff" />
          </Pressable>
          <Pressable
            style={[styles.vcCtrlBtn, voice.isMuted && styles.vcCtrlBtnDanger]}
            onPress={voice.toggleMute}
            accessibilityLabel={voice.isMuted ? 'Unmute mic' : 'Mute mic'}
          >
            <AppIcon name={voice.isMuted ? 'mic-off' : 'mic'} size={22} color="#fff" />
          </Pressable>
          <Pressable
            style={[styles.vcCtrlBtn, styles.vcCtrlBtnEnd]}
            onPress={voice.leave}
            accessibilityLabel="End call"
          >
            <AppIcon name="phone-down" size={22} color="#fff" />
          </Pressable>
      </View>
      <VoiceMoreSheet
        visible={moreOpen}
        onClose={() => setMoreOpen(false)}
        // Sit the card just above the ⋮ / mute / leave pill.
        bottomOffset={Math.max(insets.bottom, 10) + 10 + 48 + 10 + 10}
        isScreenSharing={voice.isScreenSharing}
        musicShareLocal={!!voice.musicShare?.isLocal}
        musicShareBusy={!!voice.musicShare && !voice.musicShare.isLocal}
        onToggleScreenShare={voice.toggleScreenShare}
        allowVideoSwitch={false}
        isDeafened={voice.isDeafened}
        onToggleDeafen={voice.toggleDeafen}
        onMusicPress={() => {
          if (voice.musicShare?.isLocal) {
            voice.stopMusicShare();
            return;
          }
          if (voice.musicShare) {
            emitToast('Someone is already sharing music');
            return;
          }
          setMusicPickerOpen(true);
        }}
      />
      <MusicSharePicker
        visible={musicPickerOpen}
        onClose={() => setMusicPickerOpen(false)}
        onPick={(pick) => voice.startMusicShare(pick)}
      />
    </View>
  );
}

type VoiceHooks = {
  useHostedVoiceChannel: typeof import('../../voice/useHostedVoiceChannel').useHostedVoiceChannel;
  useSelfHostedVoiceChannel: typeof import('../../voice/useSelfHostedVoiceChannel').useSelfHostedVoiceChannel;
};

function loadVoiceHooks(mode: VoiceConfig['mode']): VoiceHooks {
  ensureLiveKitGlobals();
  if (mode === 'self') {
    return {
      useHostedVoiceChannel: () => {
        throw new Error('Hosted voice hook loaded in self-hosted mode');
      },
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      useSelfHostedVoiceChannel: require('../../voice/useSelfHostedVoiceChannel')
        .useSelfHostedVoiceChannel,
    };
  }
  return {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    useHostedVoiceChannel: require('../../voice/useHostedVoiceChannel')
      .useHostedVoiceChannel,
    useSelfHostedVoiceChannel: () => {
      throw new Error('Self-hosted voice hook loaded in hosted mode');
    },
  };
}

function VoiceErrorFallback({
  error,
  onRetry,
}: {
  error: string;
  onRetry: () => void;
}) {
  return (
    <Screen>
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <AppErrorState
          title="Voice Unavailable"
          message={error}
          actionLabel="Try Again"
          onAction={onRetry}
        />
      </View>
    </Screen>
  );
}

class VoiceErrorBoundary extends Component<
  { children: ReactNode; onRetry: () => void },
  { error: string | null }
> {
  state: { error: string | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error: error.message || 'Voice failed to start' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn('VoiceChannel crash:', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <VoiceErrorFallback
          error={this.state.error}
          onRetry={() => {
            this.setState({ error: null });
            this.props.onRetry();
          }}
        />
      );
    }
    return this.props.children;
  }
}

/** Pulsing green ring shown around a speaking participant's avatar. */
function SpeakingRing() {
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(0.9)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.timing(scale, {
            toValue: 1.18,
            duration: 600,
            useNativeDriver: true,
          }),
          Animated.timing(scale, {
            toValue: 1,
            duration: 600,
            useNativeDriver: true,
          }),
        ]),
        Animated.sequence([
          Animated.timing(opacity, {
            toValue: 0.4,
            duration: 600,
            useNativeDriver: true,
          }),
          Animated.timing(opacity, {
            toValue: 0.9,
            duration: 600,
            useNativeDriver: true,
          }),
        ]),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [scale, opacity]);

  return (
    <Animated.View
      style={[styles.speakingRing, { transform: [{ scale }], opacity }]}
      pointerEvents="none"
    />
  );
}

/** 4 vertical bars showing connection quality. */
function QualityBars({ quality }: { quality: ConnectionQualityLevel }) {
  const filledCount = quality === 'excellent' ? 4
    : quality === 'good' ? 3
    : quality === 'poor' ? 2
    : quality === 'lost' ? 1
    : 2; // unknown

  const barColor = quality === 'excellent' || quality === 'good'
    ? '#22c55e'
    : quality === 'poor'
    ? '#f59e0b'
    : quality === 'lost'
    ? '#ef4444'
    : '#666';

  const heights = [4, 8, 12, 16];

  return (
    <View style={styles.qualityBars}>
      {heights.map((h, i) => (
        <View
          key={i}
          style={[
            styles.qualityBar,
            { height: h, backgroundColor: i < filledCount ? barColor : '#333' },
          ]}
        />
      ))}
    </View>
  );
}

type ListItem =
  | (VoiceParticipant & { isSelf: false })
  | {
      id: string;
      name: string;
      isLocallyMuted: boolean;
      isSpeaking: boolean;
      isHandRaised: boolean;
      localVolume: number;
      connectionQuality: ConnectionQualityLevel;
      isScreenSharing?: boolean;
      isCameraOn?: boolean;
      isPlayingMusic?: boolean;
      platform?: VoiceParticipant['platform'];
      isHostMuted?: boolean;
      isModerator?: boolean;
      avatarUrl?: string | null;
      isSelf: true;
    };

function PlatformBadge({
  platform,
  color,
}: {
  platform?: VoiceParticipant['platform'] | VoiceOccupant['platform'];
  color: string;
}) {
  if (!platform) return null;
  const name =
    platform === 'desktop'
      ? ('desktop-outline' as const)
      : platform === 'mobile'
        ? ('phone-portrait-outline' as const)
        : ('globe-outline' as const);
  const label =
    platform === 'desktop'
      ? 'Desktop'
      : platform === 'mobile'
        ? 'Mobile'
        : 'Web';
  return (
    <View
      accessible
      accessibilityLabel={label}
      style={{ marginLeft: 4, justifyContent: 'center' }}
    >
      <AppIcon name={name} size={12} color={color} />
    </View>
  );
}

/**
 * Voice changer chips (Android native build only). Works before joining and
 * mid-call — the effect sits on the mic path below both voice backends.
 */
function VoicePresetPicker({ inChannel }: { inChannel: boolean }) {
  const themed = useThemedStyles(voiceStyles);
  const [available] = useState(() => isVoiceChangerAvailable());
  const [preset, setPreset] = useState<VoicePreset>(() => getVoicePreset());
  // Whether audio is genuinely flowing through the effect. Picking a preset
  // and hearing no change used to be indistinguishable from the effect never
  // having attached — now the picker says which it is.
  const [live, setLive] = useState<boolean | null>(null);
  /**
   * Why it is not working, when it is not.
   *
   * The native side already distinguishes four quite different failures, but
   * this picker used to collapse all of them into one boolean and print the
   * same "leave and rejoin" line for every one — advice that only helps for
   * exactly one of them. Each now says what actually happened.
   */
  const [reason, setReason] = useState<string | null>(null);

  useEffect(() => {
    if (!available || preset === 'off' || !inChannel) {
      setLive(null);
      setReason(null);
      return;
    }
    // Poll briefly after a change: frames have to actually arrive before we
    // can say it is working, and that takes a beat.
    const seen = getVoiceChangerStatus()?.processedFrames ?? 0;
    let cancelled = false;
    const id = setInterval(() => {
      const status = getVoiceChangerStatus();
      if (cancelled || !status) return;
      if (status.layoutUnsupported) {
        setLive(false);
        setReason(
          `Mic audio arrived in a layout the effect cannot read (${status.bands} bands · ${status.frames} frames · ${status.bandRate} Hz). Send this line — it is a build/device mismatch, not a setting.`,
        );
        return;
      }
      if (status.processedFrames > seen) {
        setLive(true);
        setReason(null);
        return;
      }
      if (!status.attached) {
        // The controller only exists once WebRTC has built its audio pipeline.
        setLive(false);
        setReason(
          'Effect is not attached to the mic pipeline yet. Leave voice and rejoin — it attaches when the call starts.',
        );
        return;
      }
      setLive(false);
      setReason(
        'Attached, but no mic audio is reaching the effect. Check that the mic is not muted and that microphone permission is granted.',
      );
    }, 700);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [available, preset, inChannel]);

  // Silently rendering nothing was its own support ticket: "where did the
  // voice changer go?". It is Android-only and needs a real build, so say so.
  if (!available) {
    return (
      <View style={styles.presetBlock}>
        <Text style={themed.sectionTitle}>Voice Morph</Text>
        <Text style={themed.mutedHint}>
          {Platform.OS === 'android'
            ? 'Not in this build — install the APK built with the voice module (Expo Go cannot load it).'
            : 'Android only for now.'}
        </Text>
      </View>
    );
  }

  const choose = (id: VoicePreset) => {
    if (id === preset) return;
    setLive(null);
    if (setVoicePreset(id)) setPreset(id);
  };

  return (
    <View style={styles.presetBlock}>
      <Text style={themed.sectionTitle}>Voice Morph</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.presetRow}
      >
        {VOICE_PRESETS.map((p) => {
          const active = p.id === preset;
          return (
            <Pressable
              key={p.id}
              onPress={() => choose(p.id)}
              style={[styles.presetChip, active && styles.presetChipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`Voice: ${p.label}`}
            >
              <Text style={[styles.presetChipText, active && styles.presetChipTextActive]}>
                {p.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {preset !== 'off' && !inChannel && (
        <Text style={themed.mutedHint}>
          Morph applies when you join. Others hear it — your own ear may still sound normal.
        </Text>
      )}
      {preset !== 'off' && inChannel && live === true && (
        <Text style={themed.mutedHint}>Morph live — teammates hear the changed voice.</Text>
      )}
      {preset !== 'off' && inChannel && live === false && (
        <Text style={themed.mutedHint}>{reason ?? 'Morph not reaching the mic.'}</Text>
      )}
    </View>
  );
}

function VoiceChannelBody({
  voice,
  rooms,
  selectedRoom,
  onSelectRoom,
  peer,
  onDirectHangup,
}: {
  voice: VoiceChannelController;
  rooms?: VoiceRoom[];
  selectedRoom: VoiceRoom | null;
  onSelectRoom: (room: VoiceRoom) => void;
  /** 1-on-1 only: the occupancy lookup is per-pair, so it needs the peer. */
  peer?: { id: string; name: string };
  onDirectHangup?: () => void;
}) {
  const { user, org } = useAuth();
  const { colors } = useTheme();
  const themed = useThemedStyles(voiceStyles);
  const inChannel = voice.status === 'connected';
  const duration = useCallDuration(
    voice.connectedAt,
    voice.status === 'connected' ||
      (voice.status === 'connecting' && !!voice.connectedAt),
  );
  const roomKind = (voice.room ?? 'team') as VoiceRoomKind;
  // Peek at who is already inside before we join (Discord-style lobby).
  // peerId matters for `direct`: a 1-on-1 room is identified by the pair, so
  // without it the hook disables itself and the lobby shows an empty call —
  // and on builds before that guard existed the request went out peer-less
  // and came back "Pick who you want to call".
  const { occupancy, refresh: refreshOccupancy } = useVoiceOccupancy(roomKind, {
    enabled: !inChannel,
    peerId: peer?.id,
  });

  // Joining is asynchronous and the mic can take a second to come up — a
  // pulse on the actual transition tells the user they're live without
  // making them watch the status text.
  const [pingOpen, setPingOpen] = useState(false);
  const [musicPickerOpen, setMusicPickerOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // Pinging only makes sense for the team room — guild voice is org-wide, so
  // this would be a megaphone rather than a nudge to the people you want in.
  const canPing = inChannel && roomKind === 'team';

  const lastVoiceStatus = useRef(voice.status);
  useEffect(() => {
    const prev = lastVoiceStatus.current;
    lastVoiceStatus.current = voice.status;
    if (prev === voice.status) return;
    if (voice.status === 'connected') haptic('success');
    else if (prev === 'connected') haptic('light');
    else if (voice.status === 'error') haptic('error');
  }, [voice.status]);

  // Roster "X joined Team Voice" / invite push → open screen and Join.
  const joinVoice = voice.join;
  useEffect(() => {
    if (voice.status !== 'idle') return;
    if (!consumePendingAutoJoin(roomKind === 'guild' ? 'guild' : 'team')) return;
    joinVoice();
  }, [voice.status, roomKind, joinVoice]);

  // Refresh once right before join so the lobby isn't stale.
  useEffect(() => {
    if (voice.status === 'idle') void refreshOccupancy();
  }, [voice.status, refreshOccupancy]);

  const isGuild = voice.room === 'guild';
  const isDirect = voice.room === 'direct';
  // Direct (LiveKit) always; mediasoup exposes selectCamera for team/guild too.
  const allowVideo = isDirect || typeof voice.selectCamera === 'function';
  const showCameraStage =
    allowVideo &&
    (!!voice.localCamera ||
      !!voice.remoteCamera ||
      (voice.cameraShares?.length ?? 0) > 0);
  // Kick + announcement: owner only. Individual host-mute: owner / coach / guild leaders.
  const canKick = !!org?.isOwner;
  const canAnnounce = isGuild && !!org?.isOwner;
  const canHostMute = isGuild && !!voice.canModerate;

  const selfId = user?.id;
  const listData: ListItem[] = inChannel
    ? [
        {
          id: selfId ?? 'me',
          name: `${user?.name ?? 'You'} (You)`,
          avatarUrl: user?.avatarUrl,
          isLocallyMuted: voice.isMuted,
          isSpeaking: false,
          isHandRaised: voice.isLocalHandRaised,
          localVolume: 1,
          connectionQuality: 'excellent' as ConnectionQualityLevel,
          isScreenSharing: voice.isScreenSharing,
          isCameraOn: voice.isCameraOn,
          platform: 'mobile',
          isHostMuted: voice.isHostMuted,
          isModerator: isGuild && !!voice.canModerate,
          isSelf: true,
        },
        ...voice.participants
          .filter((p) => !selfId || p.id !== selfId)
          .map((p) => ({ ...p, isSelf: false as const })),
      ]
    : [];
  const lobbyOccupants: VoiceOccupant[] = !inChannel ? occupancy.participants : [];

  // Ban: owner only, team / guild rooms (the server re-checks both). Unlike
  // kick, a ban also stops them rejoining, and works on people in the lobby.
  const canBan = !!org?.isOwner && (roomKind === 'team' || roomKind === 'guild');
  const banRoom: voiceApi.VoiceBanRoom = roomKind === 'guild' ? 'guild' : 'team';
  const [bans, setBans] = useState<voiceApi.VoiceBanEntry[]>([]);
  const refreshBans = useCallback(async () => {
    if (!canBan) return;
    try {
      setBans(await voiceApi.getVoiceBans(banRoom));
    } catch {
      // convenience list only — ban / unban report their own errors
    }
  }, [canBan, banRoom]);
  useEffect(() => {
    void refreshBans();
  }, [refreshBans]);

  const handleBan = (target: { id: string; name: string }) => {
    Alert.alert(
      'Ban from Voice',
      `Ban ${target.name}? They will be removed now and cannot join ${
        banRoom === 'guild' ? 'Guild' : 'Team'
      } Voice again until you unban them.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Ban',
          style: 'destructive',
          onPress: () => {
            voiceApi
              .banVoiceUser(banRoom, target.id)
              .then(() => {
                haptic('success');
                emitToast(`${target.name} was banned from voice`);
                void refreshBans();
                void refreshOccupancy();
              })
              .catch((err: { response?: { data?: { message?: string } } }) => {
                haptic('error');
                emitToast(
                  err?.response?.data?.message || 'Could not ban this person',
                );
              });
          },
        },
      ],
    );
  };

  const handleUnban = (target: voiceApi.VoiceBanEntry) => {
    voiceApi
      .unbanVoiceUser(banRoom, target.userId)
      .then(() => {
        emitToast(`${target.name} can join voice again`);
      })
      .catch(() => emitToast('Could not unban this person'))
      .finally(() => void refreshBans());
  };

  const handleKick = (participant: ListItem) => {
    if (participant.isSelf) return;
    Alert.alert(
      'Kick from Voice',
      `Remove ${participant.name} from the voice channel?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Kick',
          style: 'destructive',
          onPress: () => voice.kickParticipant(participant.id),
        },
      ],
    );
  };

  const showMultipleRooms = rooms && rooms.length > 1;

  // 1-on-1 is a phone call, not a Discord lobby: auto-join, ring, then the
  // avatar / video stage. Team and guild rooms keep the roster UI.
  if (isDirect && peer) {
    return (
      <DirectCallHost
        voice={voice}
        peer={peer}
        onHangup={() => onDirectHangup?.()}
        renderVideo={() => (
          <FullscreenVideoCall
            voice={voice}
            isDirect
            title={peer.name}
          />
        )}
      />
    );
  }

  // WhatsApp-style fullscreen call takes over the instant a camera is live —
  // yours or theirs — and hands back to the normal roster list the moment
  // every camera turns off. Not a separate mode to toggle: it just follows
  // camera state, same as the user asked for.
  if (inChannel && showCameraStage) {
    return (
      <FullscreenVideoCall
        voice={voice}
        isDirect={isDirect}
        title={
          isDirect
            ? peer?.name ?? 'Call'
            : voiceRoomLabel(voice.room)
        }
      />
    );
  }

  return (
    <Screen>
      <View style={styles.screen}>
        {/* Multiple rooms selector */}
        {showMultipleRooms && (
          <View style={styles.roomListContainer}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.roomListContent}
            >
              {rooms.map((room) => {
                const isActive = selectedRoom?.id === room.id;
                return (
                  <Pressable
                    key={room.id}
                    style={[
                      styles.roomChip,
                      isActive && styles.roomChipActive,
                    ]}
                    onPress={() => {
                      if (!isActive) {
                        if (voice.status === 'connected') voice.leave();
                        onSelectRoom(room);
                      }
                    }}
                  >
                    <Text
                      style={[
                        styles.roomChipText,
                        isActive && styles.roomChipTextActive,
                      ]}
                    >
                      {room.name}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* Status only — title lives in the nav header (Team Voice / Guild Voice),
            so we don't repeat it here. No card chrome around the count. */}
        <View style={styles.channelStatus}>
          <Text style={styles.channelMeta}>
            {voice.status === 'connecting'
              ? 'Connecting…'
              : inChannel
                ? `${
                    isGuild && voice.roomMax
                      ? `${voice.roomCount ?? voice.participants.length + 1} / ${voice.roomMax} in voice`
                      : `${voice.participants.length + 1} connected`
                  }${duration ? ` · ${duration}` : ''}`
                : showMultipleRooms && !selectedRoom
                ? 'Select a room above to join'
                : lobbyOccupants.length > 0
                  ? occupancy.max
                    ? `${occupancy.count} / ${occupancy.max} already in voice`
                    : `${occupancy.count} already in voice`
                  : 'Empty — join to talk with your team'}
          </Text>

          {voice.status === 'idle' && (!showMultipleRooms || selectedRoom) && (
            <Pressable style={styles.joinButton} onPress={voice.join}>
              <ButtonLabel icon="mic" color="#fff">
                Join Voice Channel
              </ButtonLabel>
            </Pressable>
          )}

          {voice.status === 'connecting' && (
            <View style={styles.connectingBlock}>
              <ActivityIndicator color="#fff" />
            </View>
          )}

          {voice.status === 'error' && (
            <>
              <Text style={styles.errorText}>{voice.errorMessage}</Text>
              <Pressable style={styles.joinButton} onPress={voice.join}>
                <ButtonLabel icon="refresh" color="#fff">
                  Try Again
                </ButtonLabel>
              </Pressable>
            </>
          )}
        </View>

        <VoicePresetPicker inChannel={inChannel} />

        {!inChannel && lobbyOccupants.length > 0 && (
          <>
            <Text style={themed.sectionTitle}>Already In Voice</Text>
            <FlatList
              data={lobbyOccupants}
              keyExtractor={(item) => item.id}
              contentContainerStyle={styles.listContent}
              renderItem={({ item }) => (
                <View style={themed.participantRow}>
                  <View style={styles.avatarWrapper}>
                    <View style={styles.avatar}>
                      <ChannelAvatar
                        uri={item.avatarUrl}
                        size={32}
                        fallback={(item.name[0] ?? '?').toUpperCase()}
                        previewable={false}
                      />
                    </View>
                  </View>
                  <View style={styles.participantInfo}>
                    <View style={styles.nameRow}>
                      <Text style={themed.participantName} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <PlatformBadge
                        platform={item.platform}
                        color={themed.mutedHint.color as string}
                      />
                    </View>
                  </View>
                  {canBan && item.id !== selfId && (
                    <Pressable
                      hitSlop={8}
                      style={styles.kickBtn}
                      onPress={() => handleBan(item)}
                      accessibilityRole="button"
                      accessibilityLabel={`Ban ${item.name}`}
                    >
                      <AppIcon name="ban" size={16} color="#f23f43" />
                    </Pressable>
                  )}
                </View>
              )}
            />
          </>
        )}

        {!inChannel && canBan && bans.length > 0 && (
          <>
            <Text style={themed.sectionTitle}>Banned From Voice</Text>
            <ScrollView style={{ maxHeight: 200, flexGrow: 0 }}>
            {bans.map((b) => (
              <View key={b.userId} style={themed.participantRow}>
                <View style={styles.avatarWrapper}>
                  <View style={styles.avatar}>
                    <ChannelAvatar
                      uri={b.avatarUrl}
                      size={32}
                      fallback={(b.name[0] ?? '?').toUpperCase()}
                      previewable={false}
                    />
                  </View>
                </View>
                <View style={styles.participantInfo}>
                  <Text style={themed.participantName} numberOfLines={1}>
                    {b.name}
                  </Text>
                </View>
                <Pressable
                  hitSlop={8}
                  onPress={() => handleUnban(b)}
                  accessibilityRole="button"
                  accessibilityLabel={`Unban ${b.name}`}
                >
                  <Text style={themed.mutedHint}>Unban</Text>
                </Pressable>
              </View>
            ))}
            </ScrollView>
          </>
        )}

        {inChannel && (
          <>
            <FlatList
              data={listData}
              keyExtractor={(item) => item.id}
              // The video stage used to sit directly above this list in the
              // plain flex column below, with nothing scrollable: on a
              // shorter phone (or once the camera box and a few participants
              // pushed the content past screen height) the bottom toolbar —
              // Mic / Video / ⋮ / Leave — got shoved off-screen with no way
              // to scroll back to it. Folding the video/banners into the
              // list's own header makes THIS the one scrollable region, so
              // the toolbar below it stays fixed and always reachable.
              style={styles.participantList}
              ListHeaderComponent={
                <>
                  {isGuild && voice.isListenOnly && (
                    <View style={themed.banner}>
                      <AppIcon name="megaphone" size={16} color={colors.chrome} />
                      <Text style={themed.bannerText}>
                        {org?.isOwner
                          ? 'Announcement mode — everyone else is muted.'
                          : 'Announcement — only the owner can speak right now.'}
                      </Text>
                    </View>
                  )}
                  {isGuild && voice.isHostMuted && !voice.isListenOnly && (
                    <View style={themed.banner}>
                      <AppIcon name="mic-off" size={16} color={colors.danger} />
                      <Text style={themed.bannerText}>A host muted you.</Text>
                    </View>
                  )}
                  <ScreenShareViewer voice={voice} />
                  {showCameraStage ? <CameraViewer voice={voice} /> : null}

                  {voice.musicShare ? (
                    <View style={themed.musicBar}>
                      <AppIcon name="musical-notes" size={18} color={colors.chrome} />
                      <View style={styles.musicBarText}>
                        <Text style={themed.musicTitle} numberOfLines={1}>
                          {voice.musicShare.title}
                        </Text>
                        <Text style={themed.musicMeta} numberOfLines={1}>
                          {voice.musicShare.status === 'sending'
                            ? `Sending… ${Math.round(voice.musicShare.progress * 100)}%`
                            : voice.musicShare.isLocal
                              ? 'Playing for everyone'
                              : `${voice.musicShare.fromName} is sharing`}
                        </Text>
                      </View>
                      {voice.musicShare.isLocal && (
                        <Pressable
                          onPress={() => {
                            haptic('light');
                            voice.stopMusicShare();
                          }}
                          hitSlop={8}
                          accessibilityLabel="Stop music"
                        >
                          <Text style={themed.musicStop}>Stop</Text>
                        </Pressable>
                      )}
                    </View>
                  ) : null}

                  <View style={styles.sectionRow}>
                    <Text style={themed.sectionTitle}>In Channel</Text>
                    <View style={styles.sectionRowActions}>
                      {canPing && (
                        <Pressable
                          style={styles.pingBtn}
                          onPress={() => {
                            haptic('light');
                            setPingOpen(true);
                          }}
                          accessibilityRole="button"
                          accessibilityLabel="Ping teammates to join voice"
                        >
                          <ButtonLabel icon="person-add" color="#22c55e">
                            Ping
                          </ButtonLabel>
                        </Pressable>
                      )}
                      {/* Moved up from the bottom action bar — screen share +
                          music share (+ video on direct) live here now. */}
                      <Pressable
                        style={[
                          styles.moreBtn,
                          (voice.isScreenSharing ||
                            voice.musicShare?.isLocal ||
                            voice.isCameraOn) &&
                            styles.moreBtnActive,
                        ]}
                        onPress={() => setMoreOpen(true)}
                        accessibilityRole="button"
                        accessibilityLabel="Call options"
                      >
                        <AppIcon name="ellipsis-vertical" size={18} color="#fff" />
                      </Pressable>
                    </View>
                  </View>
                </>
              }
              contentContainerStyle={styles.listContent}
              renderItem={({ item }) => (
                <View style={themed.participantRow}>
                  {/* Tap name/avatar → mute/unmute for you */}
                  <Pressable
                    style={styles.participantTap}
                    disabled={item.isSelf}
                    onPress={
                      item.isSelf
                        ? undefined
                        : () => voice.toggleParticipantMute(item.id)
                    }
                    accessibilityRole={item.isSelf ? undefined : 'button'}
                    accessibilityLabel={
                      item.isSelf
                        ? undefined
                        : item.isLocallyMuted
                          ? `Unmute ${item.name} for you`
                          : `Mute ${item.name} for you`
                    }
                  >
                    <View style={styles.avatarWrapper}>
                      {item.isSpeaking && <SpeakingRing />}
                      <View
                        style={[
                          styles.avatar,
                          item.isSpeaking && styles.avatarSpeaking,
                        ]}
                      >
                        <ChannelAvatar
                          uri={item.avatarUrl}
                          size={32}
                          fallback={(item.name[0] ?? '?').toUpperCase()}
                          previewable={false}
                        />
                      </View>
                      {item.isHandRaised && (
                        <View style={styles.handRaisedBadge}>
                          <AppIcon name="hand-raised" size={10} color="#fff" />
                        </View>
                      )}
                    </View>

                    <View style={styles.participantInfo}>
                      <View style={styles.nameRow}>
                        <Text style={themed.participantName} numberOfLines={1}>
                          {item.name}
                        </Text>
                        <PlatformBadge
                          platform={item.platform}
                          color={themed.mutedHint.color as string}
                        />
                        <QualityBars quality={item.connectionQuality} />
                      </View>
                      {item.isLocallyMuted && (
                        <Text style={themed.mutedHint}>Muted for you</Text>
                      )}
                      {item.isScreenSharing && (
                        <Text style={themed.mutedHint}>Sharing screen</Text>
                      )}
                      {item.isCameraOn && (
                        <Text style={themed.mutedHint}>Camera on</Text>
                      )}
                      {item.isPlayingMusic && (
                        <Text style={themed.mutedHint}>Sharing music</Text>
                      )}
                      {isGuild && (item.isModerator || item.isHostMuted) && (
                        <Text style={themed.mutedHint}>
                          {item.isModerator ? 'Host' : 'Muted by host'}
                        </Text>
                      )}
                    </View>
                  </Pressable>

                  {/* Local volume for this person (everyone can adjust) */}
                  {!item.isSelf && (
                    <ParticipantVolumeControl
                      volume={item.localVolume}
                      muted={item.isLocallyMuted}
                      onSetVolume={(v) => voice.setParticipantVolume(item.id, v)}
                    />
                  )}

                  {/* Guild host: mute / unmute this person for everyone */}
                  {!item.isSelf && canHostMute && !item.isModerator && (
                    <Pressable
                      hitSlop={8}
                      style={styles.kickBtn}
                      onPress={() => voice.setParticipantHostMuted?.(item.id, !item.isHostMuted)}
                      accessibilityLabel={`${item.isHostMuted ? 'Unmute' : 'Mute'} ${item.name} for everyone`}
                    >
                      <AppIcon
                        name={item.isHostMuted ? 'mic' : 'mic-off'}
                        size={16}
                        color={item.isHostMuted ? '#23a559' : '#f59e0b'}
                      />
                    </Pressable>
                  )}

                  {/* Kick — org owner only */}
                  {!item.isSelf && canKick && (
                    <Pressable
                      hitSlop={8}
                      style={styles.kickBtn}
                      onPress={() => handleKick(item)}
                      accessibilityLabel={`Kick ${item.name}`}
                    >
                      <AppIcon name="person-remove" size={16} color="#f23f43" />
                    </Pressable>
                  )}

                  {/* Ban — org owner only; kicks and blocks rejoining */}
                  {!item.isSelf && canBan && (
                    <Pressable
                      hitSlop={8}
                      style={styles.kickBtn}
                      onPress={() => handleBan(item)}
                      accessibilityRole="button"
                      accessibilityLabel={`Ban ${item.name}`}
                    >
                      <AppIcon name="ban" size={16} color="#f23f43" />
                    </Pressable>
                  )}
                </View>
              )}
            />

            {/* Bottom bar: [Hand] [Mic] [Audio] [Deafen] [Announce?] [⋮] [Leave]
                Screen + music share live under ⋮ so speaker vs deafen stay obvious. */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={themed.bottomBar}
              style={styles.bottomBarScroll}
            >
              {/* Hand Raise */}
              <Pressable
                style={[
                  styles.iconBtn,
                  voice.isLocalHandRaised ? styles.iconBtnActive : themed.iconBtnDefault,
                ]}
                onPress={voice.toggleHandRaise}
                accessibilityLabel={voice.isLocalHandRaised ? 'Lower hand' : 'Raise hand'}
              >
                <AppIcon name="hand-raised" size={22} color="#fff" />
              </Pressable>

              {/* Mic / PTT */}
              <View style={styles.micWrapper}>
                <Pressable
                  style={[
                    styles.iconBtn,
                    voice.isMuted || voice.isHostMuted ? styles.iconBtnDanger : themed.iconBtnDefault,
                  ]}
                  onPress={voice.isPushToTalk ? undefined : voice.toggleMute}
                  onPressIn={voice.isPushToTalk ? voice.pttStart : undefined}
                  onPressOut={voice.isPushToTalk ? voice.pttStop : undefined}
                  onLongPress={voice.togglePushToTalk}
                  delayLongPress={600}
                  accessibilityLabel={
                    voice.isHostMuted
                      ? 'Muted by host'
                      : voice.isPushToTalk
                      ? 'Hold to talk'
                      : voice.isMuted
                      ? 'Unmute mic'
                      : 'Mute mic'
                  }
                >
                  <AppIcon
                    name={voice.isMuted || voice.isHostMuted ? 'mic-off' : 'mic'}
                    size={22}
                    color="#fff"
                  />
                </Pressable>
                {voice.isPushToTalk && (
                  <Text style={styles.pttLabel}>HOLD</Text>
                )}
              </View>

              {/* Announcement — mute everyone, owner stays open (guild owner only) */}
              {canAnnounce ? (
                <Pressable
                  style={[
                    styles.iconBtn,
                    voice.isListenOnly ? styles.iconBtnActive : themed.iconBtnDefault,
                  ]}
                  onPress={() => {
                    haptic('medium');
                    if (voice.isListenOnly) voice.unmuteAll?.();
                    else voice.muteAll?.();
                  }}
                  accessibilityLabel={
                    voice.isListenOnly
                      ? 'End announcement — let everyone talk'
                      : 'Announce — mute everyone else'
                  }
                >
                  <AppIcon name="megaphone" size={22} color="#fff" />
                </Pressable>
              ) : null}

              {/* Audio output: speakerphone / phone / headphones / bluetooth
                  (speaker box icon — not the same as deafen’s volume cone) */}
              <AudioOutputPicker
                enabled={inChannel}
                style={StyleSheet.flatten([styles.iconBtn, themed.iconBtnDefault])}
              />

              {/* Video: 1-on-1 Direct, or mediasoup team/guild */}
              {allowVideo ? (
                <Pressable
                  style={[
                    styles.iconBtn,
                    voice.isCameraOn || voice.remoteCamera
                      ? styles.iconBtnActive
                      : themed.iconBtnDefault,
                  ]}
                  onPress={voice.toggleCamera}
                  accessibilityLabel={
                    voice.isCameraOn ? 'Turn off video' : 'Switch to video'
                  }
                >
                  <AppIcon name="videocam-outline" size={22} color="#fff" />
                </Pressable>
              ) : null}

              {/* Disconnect */}
              <Pressable
                style={[styles.iconBtn, styles.iconBtnDanger]}
                onPress={voice.leave}
                accessibilityLabel="Disconnect"
              >
                <AppIcon name="phone-down" size={22} color="#fff" />
              </Pressable>
            </ScrollView>

            <VoiceMoreSheet
              visible={moreOpen}
              onClose={() => setMoreOpen(false)}
              // Roster bar: padding 12*2 + 46px buttons, plus a small gap.
              bottomOffset={80}
              isScreenSharing={voice.isScreenSharing}
              musicShareLocal={!!voice.musicShare?.isLocal}
              musicShareBusy={!!voice.musicShare && !voice.musicShare.isLocal}
              onToggleScreenShare={voice.toggleScreenShare}
              allowVideoSwitch={allowVideo}
              isCameraOn={voice.isCameraOn}
              onToggleCamera={voice.toggleCamera}
              isDeafened={voice.isDeafened}
              onToggleDeafen={voice.toggleDeafen}
              onMusicPress={() => {
                if (voice.musicShare?.isLocal) {
                  voice.stopMusicShare();
                  return;
                }
                if (voice.musicShare) {
                  emitToast('Someone is already sharing music');
                  return;
                }
                setMusicPickerOpen(true);
              }}
            />

            <MusicSharePicker
              visible={musicPickerOpen}
              onClose={() => setMusicPickerOpen(false)}
              onPick={(pick) => voice.startMusicShare(pick)}
            />

            <VoicePingSheet
              visible={pingOpen}
              onClose={() => setPingOpen(false)}
              selfUserId={user?.id ?? null}
              inCallUserIds={listData.map((p) => p.id)}
            />
          </>
        )}
      </View>
    </Screen>
  );
}

function HostedVoiceChannel({
  config,
  room,
  peer,
  onDirectHangup,
}: {
  config: Extract<VoiceConfig, { mode: 'hosted' }>;
  room: VoiceRoomKind;
  /** 1-on-1 only: who is on the other end. */
  peer?: { id: string; name: string };
  onDirectHangup?: () => void;
}) {
  const { activate, deactivate, controller, activationRoom, setScreenFocused } =
    useVoiceContext();
  const { colors } = useTheme();
  const shared = useSharedStyles();

  const hasMultipleRooms = config.rooms && config.rooms.length > 1;
  const [selectedRoom, setSelectedRoom] = useState<VoiceRoom | null>(() => {
    if (config.rooms && config.rooms.length === 1) return config.rooms[0];
    return null;
  });

  const effectiveUrl = selectedRoom ? selectedRoom.url : config.url;
  const effectiveToken = selectedRoom ? selectedRoom.token : config.token;
  const canModerate = config.canModerate;
  const max = config.max;

  // Activate (or reactivate) in the global VoiceContext whenever url/token change.
  // This is what mounts HostedVoiceHolder above the navigator, keeping the
  // LiveKit Room alive when the user navigates away.
  // hasSession in the deps: leaving a call now drops the provider's holder,
  // so without this the screen sat on the skeleton below with no way back to
  // the Join button (nothing else re-runs while the screen stays focused).
  const hasSession = !!controller;
  const peerId = peer?.id;
  const peerName = peer?.name;
  useEffect(() => {
    activate({
      mode: 'hosted',
      url: effectiveUrl,
      token: effectiveToken,
      room,
      canModerate,
      max,
      peerId,
      peerName,
    });
  }, [
    effectiveUrl,
    effectiveToken,
    room,
    canModerate,
    max,
    peerId,
    peerName,
    activate,
    hasSession,
  ]);

  // Track screen focus so VoiceFloatingWidget only shows when user has
  // navigated away from this screen.
  useFocusEffect(
    useCallback(() => {
      setScreenFocused(true);
      // Re-activate if the user left via the floating widget then came back
      activate({
        mode: 'hosted',
        url: effectiveUrl,
        token: effectiveToken,
        room,
        canModerate,
        max,
        peerId,
        peerName,
      });
      return () => {
        setScreenFocused(false);
      };
    }, [
      effectiveUrl,
      effectiveToken,
      room,
      canModerate,
      max,
      peerId,
      peerName,
      activate,
      setScreenFocused,
    ]),
  );

  // The shared session may still be the other room's (team ↔ guild ↔ game)
  // for one render before the provider swaps holders — don't show its
  // controls here. Only show Leave & Switch when the provider is
  // intentionally still holding the other live room (activate refused to
  // swap). Prefer the live controller's room so a chess Game Voice call is
  // never labelled Team Voice. A stale controller during remount must not
  // flash that gate / toast-like message.
  if (!controller || (controller.room ?? 'team') !== room) {
    const sessionRoom =
      (controller?.room as VoiceRoomKind | undefined) ?? activationRoom ?? undefined;
    const live =
      !!controller &&
      (controller.status === 'connected' || controller.status === 'connecting');
    const blockedOnOther =
      live &&
      !!sessionRoom &&
      sessionRoom !== room &&
      (controller.room ?? sessionRoom) === sessionRoom;
    if (blockedOnOther) {
      return (
        <RoomSwitchGate
          currentRoom={sessionRoom}
          targetRoom={room}
          onSwitch={() => {
            deactivate();
            activate({
              mode: 'hosted',
              url: effectiveUrl,
              token: effectiveToken,
              room,
              canModerate,
              max,
            });
          }}
        />
      );
    }
    return (
      <Screen>
        <View style={[shared.container, { justifyContent: 'flex-start', paddingTop: 24 }]}>
          <SkeletonList count={5} avatarSize={40} />
        </View>
      </Screen>
    );
  }

  const handleSelectRoom = (room: VoiceRoom) => {
    // deactivate cleans up the current HostedVoiceHolder; the useEffect above
    // will re-activate with the new room's url/token after selectedRoom changes.
    deactivate();
    setSelectedRoom(room);
  };

  return (
    <VoiceChannelBody
      voice={controller}
      rooms={hasMultipleRooms ? config.rooms : undefined}
      selectedRoom={selectedRoom}
      onSelectRoom={handleSelectRoom}
      peer={peer}
      onDirectHangup={onDirectHangup}
    />
  );
}

function SelfHostedVoiceChannel({
  authToken,
  room,
  peer,
  onDirectHangup,
}: {
  authToken: string;
  room: VoiceRoomKind;
  peer?: { id: string; name: string };
  onDirectHangup?: () => void;
}) {
  const { activate, deactivate, controller, activationRoom, setScreenFocused } =
    useVoiceContext();
  const shared = useSharedStyles();
  const peerId = peer?.id;
  const peerName = peer?.name;

  // Mount the mediasoup session in the global VoiceContext (above the
  // navigator) so it keeps running when the user navigates away — same as
  // the hosted path. See SelfHostedVoiceHolder in VoiceContext.tsx.
  // hasSession: see the hosted path — leaving drops the holder, and without
  // this dep the screen would stay stuck on the skeleton below.
  const hasSession = !!controller;
  useEffect(() => {
    activate({ mode: 'self', token: authToken, room, peerId, peerName });
  }, [authToken, room, peerId, peerName, activate, hasSession]);

  useFocusEffect(
    useCallback(() => {
      setScreenFocused(true);
      activate({ mode: 'self', token: authToken, room, peerId, peerName });
      return () => {
        setScreenFocused(false);
      };
    }, [authToken, room, peerId, peerName, activate, setScreenFocused]),
  );

  // Same gate rules as hosted — see HostedVoiceChannel above.
  if (!controller || (controller.room ?? 'team') !== room) {
    const sessionRoom =
      (controller?.room as VoiceRoomKind | undefined) ?? activationRoom ?? undefined;
    const live =
      !!controller &&
      (controller.status === 'connected' || controller.status === 'connecting');
    const blockedOnOther =
      live &&
      !!sessionRoom &&
      sessionRoom !== room &&
      (controller.room ?? sessionRoom) === sessionRoom;
    if (blockedOnOther) {
      return (
        <RoomSwitchGate
          currentRoom={sessionRoom}
          targetRoom={room}
          onSwitch={() => {
            deactivate();
            activate({ mode: 'self', token: authToken, room, peerId, peerName });
          }}
        />
      );
    }
    return (
      <Screen>
        <View style={[shared.container, { justifyContent: 'flex-start', paddingTop: 24 }]}>
          <SkeletonList count={5} avatarSize={40} />
        </View>
      </Screen>
    );
  }

  return (
    <VoiceChannelBody
      voice={controller}
      rooms={undefined}
      selectedRoom={null}
      onSelectRoom={() => {}}
      peer={peer}
      onDirectHangup={onDirectHangup}
    />
  );
}

/** Human label for a live voice room — Game Voice must never fall through to Team. */
function voiceRoomLabel(room: VoiceRoomKind | null | undefined): string {
  if (room === 'guild') return 'Guild Voice';
  if (room === 'organization') return 'Organization Voice';
  if (room === 'direct') return '1-on-1 Voice';
  if (room === 'game') return 'Game Voice';
  return 'Team Voice';
}

/** Shown when the user opens Team/Guild Voice while already live in the other. */
function RoomSwitchGate({
  currentRoom,
  targetRoom,
  onSwitch,
}: {
  currentRoom: VoiceRoomKind;
  targetRoom: VoiceRoomKind;
  onSwitch: () => void;
}) {
  const shared = useSharedStyles();
  const { colors } = useTheme();
  const currentLabel = voiceRoomLabel(currentRoom);
  const targetLabel = voiceRoomLabel(targetRoom);
  return (
    <Screen>
      <View style={[shared.container, { justifyContent: 'center', gap: 12 }]}>
        <Text style={[shared.title, { textAlign: 'center' }]}>Already In {currentLabel}</Text>
        <Text style={{ color: colors.textMuted, textAlign: 'center', lineHeight: 22, marginBottom: 8 }}>
          Leave {currentLabel} first if you want to join {targetLabel}. Switching drops your
          current call.
        </Text>
        <Pressable
          style={shared.button}
          onPress={onSwitch}
          accessibilityLabel={`Leave ${currentLabel} and join ${targetLabel}`}
        >
          <Text style={shared.buttonText}>Leave & Switch</Text>
        </Pressable>
      </View>
    </Screen>
  );
}

function VoiceChannelScreenInner({
  room,
  peer,
  onDirectHangup,
}: {
  room: VoiceRoomKind;
  /** 1-on-1 only: who is on the other end. */
  peer?: { id: string; name: string };
  onDirectHangup?: () => void;
}) {
  const shared = useSharedStyles();
  const { colors } = useTheme();
  const [config, setConfig] = useState<VoiceConfig | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Only used as a probe that the native voice modules load (require throws
  // otherwise) — the actual hooks are mounted by VoiceContext's holders.
  const [hooks, setHooks] = useState<VoiceHooks | null>(null);
  const [nativeError, setNativeError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([voiceApi.getVoiceConfig(room, peer?.id), getToken()])
      .then(([cfg, token]) => {
        if (cancelled) return;
        if (!token) {
          setError(
            'You are signed out. Please log in again to use voice channels.',
          );
          return;
        }
        try {
          // Always mediasoup. Hosted LiveKit config is ignored if an old
          // server still advertises mode:hosted.
          const selfCfg: VoiceConfig =
            cfg.mode === 'self'
              ? cfg
              : { mode: 'self', max: cfg.max, room: cfg.room ?? room };
          setHooks(loadVoiceHooks('self'));
          setConfig(selfCfg);
          setAuthToken(token);
        } catch (err) {
          setNativeError(
            err instanceof Error
              ? err.message
              : 'Voice native modules failed to load. Reinstall the APK.',
          );
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(apiErrorMessage(err, 'Could not load voice config'));
      });
    return () => {
      cancelled = true;
    };
  }, [room, peer?.id]);

  if (nativeError || error) {
    return (
      <Screen>
        <AppErrorState
          title="Voice Unavailable"
          message={nativeError || error}
        />
      </Screen>
    );
  }

  if (!config || !authToken || !hooks) {
    return (
      <Screen>
        <View style={[shared.container, { justifyContent: 'flex-start', paddingTop: 24 }]}>
          <SkeletonList count={5} avatarSize={40} />
        </View>
      </Screen>
    );
  }

  return (
    <SelfHostedVoiceChannel
      authToken={authToken}
      room={room}
      peer={peer}
      onDirectHangup={onDirectHangup}
    />
  );
}

export function VoiceScreenRoot({
  room,
  peer,
  onDirectHangup,
}: {
  room: VoiceRoomKind;
  peer?: { id: string; name: string };
  onDirectHangup?: () => void;
}) {
  const [key, setKey] = useState(0);
  return (
    <VoiceErrorBoundary onRetry={() => setKey((k) => k + 1)}>
      <VoiceChannelScreenInner
        key={key}
        room={room}
        peer={peer}
        onDirectHangup={onDirectHangup}
      />
    </VoiceErrorBoundary>
  );
}

export function VoiceChannelScreen() {
  return <VoiceScreenRoot room="team" />;
}

/** Guild-wide voice: up to 50 people, host mute-all / per-person mute. */
export function GuildVoiceScreen() {
  return <VoiceScreenRoot room="guild" />;
}

/** Organization voice: every member of the org, across every game guild. */
export function OrganizationVoiceScreen() {
  return <VoiceScreenRoot room="organization" />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: 'transparent' },
  shareBox: {
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#111',
    borderWidth: 1,
    borderColor: 'rgba(34,197,94,0.35)',
  },
  camBox: {
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#0b0b0d',
    borderWidth: 1,
    borderColor: 'rgba(168,176,255,0.35)',
  },
  camHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: 'rgba(168,176,255,0.12)',
  },
  camHeaderTextWrap: { flex: 1, minWidth: 0 },
  camVideoWrap: { position: 'relative' },
  // Portrait-ish — a face camera, unlike the 16:9 screen-share video below.
  camVideo: {
    width: '100%',
    aspectRatio: 3 / 4,
    backgroundColor: '#000',
  },
  camPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#111',
  },
  camSelfPreview: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    width: 72,
    height: 96,
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.6)',
    backgroundColor: '#000',
  },
  camSelfPreviewVideo: { width: '100%', height: '100%' },
  // Pinned to the self-preview thumbnail's own top-right corner, same spot
  // WhatsApp puts its flip icon on its self-view tile.
  camFlipBtnSelf: {
    position: 'absolute',
    right: 14,
    bottom: 78,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // No separate thumbnail when your own camera IS the main view — same icon,
  // pinned to the main view's own top-right corner instead.
  camFlipBtnMain: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // ---- Fullscreen (WhatsApp-style) video call ----
  vcRoot: {
    flex: 1,
    backgroundColor: '#000',
  },
  vcMainVideo: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000',
  },
  vcSelfPreview: {
    position: 'absolute',
    right: 14,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#111',
  },
  vcSelfPreviewVideo: { width: '100%', height: '100%' },
  vcFlipBtnSelf: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  vcFlipBtnMain: {
    position: 'absolute',
    right: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(32,32,32,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  vcTopBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingBottom: 10,
  },
  vcTopBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vcTitleWrap: {
    flex: 1,
    alignItems: 'center',
    minWidth: 0,
  },
  vcTitle: {
    textAlign: 'center',
    color: '#fff',
    fontWeight: '700',
    fontSize: 18,
    textShadowColor: 'rgba(0,0,0,0.7)',
    textShadowRadius: 6,
  },
  vcStatus: {
    marginTop: 2,
    color: 'rgba(255,255,255,0.86)',
    fontSize: 13,
    textShadowColor: 'rgba(0,0,0,0.7)',
    textShadowRadius: 4,
  },
  vcPeerName: {
    color: '#fff',
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 8,
  },
  vcBottomBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    paddingTop: 10,
    paddingHorizontal: 8,
    borderRadius: 32,
    backgroundColor: 'rgba(18,18,18,0.82)',
  },
  vcCtrlBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  vcCtrlBtnMuted: {
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  vcCtrlBtnDanger: {
    backgroundColor: 'rgba(239,68,68,0.3)',
  },
  vcCtrlBtnEnd: {
    backgroundColor: '#dc2626',
  },
  shareHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: 'rgba(34,197,94,0.12)',
  },
  shareHeaderText: {
    color: '#e5e7eb',
    fontSize: 13,
    fontWeight: '600',
  },
  shareAudioHint: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: 11,
    marginTop: 1,
  },
  shareIconBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shareStop: {
    color: '#ef4444',
    fontWeight: '700',
    fontSize: 13,
  },
  sharePickerRow: {
    paddingHorizontal: 10,
    paddingBottom: 8,
    gap: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  sharePickerChip: {
    maxWidth: 140,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  sharePickerChipActive: {
    backgroundColor: 'rgba(34,197,94,0.22)',
    borderColor: '#22c55e',
  },
  sharePickerChipText: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 12,
    fontWeight: '600',
  },
  sharePickerChipTextActive: {
    color: '#fff',
  },
  shareVideo: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: '#000',
  },
  shareVideoFull: {
    flex: 1,
    width: '100%',
    backgroundColor: '#000',
  },
  sharePlaceholder: {
    width: '100%',
    aspectRatio: 16 / 9,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  sharePlaceholderFull: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  sharePlaceholderText: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 13,
    textAlign: 'center',
  },
  shareFullRoot: {
    flex: 1,
    backgroundColor: '#000',
  },
  shareFullBody: {
    flex: 1,
  },
  shareFullFooter: {
    paddingHorizontal: 16,
    paddingTop: 8,
    alignItems: 'center',
  },
  shareFullExit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  shareFullExitText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 14,
  },
  channelStatus: {
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 8,
  },
  channelMeta: { color: '#b5bac1', fontSize: 14, marginBottom: 12 },
  joinButton: {
    backgroundColor: '#23a559',
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
  },
  connectingBlock: { alignItems: 'center', paddingVertical: 8 },
  errorText: { color: '#f23f43', marginBottom: 12 },
  participantList: { flex: 1 },
  listContent: { paddingHorizontal: 16, paddingBottom: 12 },
  avatarWrapper: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  avatarSpeaking: {
    borderColor: '#23a559',
  },
  speakingRing: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2.5,
    borderColor: '#23a559',
  },
  handRaisedBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#f59e0b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  participantInfo: {
    flex: 1,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  // Quality bars
  qualityBars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
    marginLeft: 4,
  },
  qualityBar: {
    width: 3,
    borderRadius: 1,
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  pingBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(34,197,94,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(34,197,94,0.35)',
  },
  sectionRowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  moreBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(148,163,184,0.18)',
  },
  moreBtnActive: { backgroundColor: '#f59e0b' },
  participantTap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    gap: 10,
  },
  volRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 4,
  },
  volBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  volBtnDisabled: {
    opacity: 0.35,
  },
  volBtnText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
    lineHeight: 20,
  },
  volLabel: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 12,
    fontWeight: '700',
    minWidth: 36,
    textAlign: 'center',
  },
  volLabelMuted: {
    color: '#f59e0b',
  },
  // Kick button
  kickBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
  musicBarText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  bottomBarScroll: {
    flexGrow: 0,
  },
  // Compact icon-only action buttons — sized to sit flush so the top
  // divider doesn't show through big gaps between headphone / ⋮ / leave.
  iconBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnDanger: { backgroundColor: '#dc2626' },
  iconBtnActive: { backgroundColor: '#f59e0b' },
  // Mic wrapper for PTT label
  micWrapper: {
    alignItems: 'center',
  },
  pttLabel: {
    color: '#f59e0b',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginTop: 2,
  },
  // Guild voice host controls
  hostPanel: {
    flexDirection: 'row',
    gap: 10,
    marginHorizontal: 16,
    marginBottom: 12,
  },
  hostBtn: {
    flex: 1,
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
  },
  hostBtnDanger: { backgroundColor: '#dc2626' },
  hostBtnOff: { backgroundColor: '#6b7280', opacity: 0.6 },
  hostBtnGreen: { backgroundColor: '#23a559' },
  // Voice changer presets
  presetBlock: { marginBottom: 8 },
  presetRow: { paddingHorizontal: 16, gap: 8 },
  presetChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: '#2d2f33',
    borderWidth: 1,
    borderColor: '#3f4248',
  },
  presetChipActive: {
    backgroundColor: '#23a559',
    borderColor: '#23a559',
  },
  presetChipText: { color: '#b5bac1', fontSize: 13, fontWeight: '600' },
  presetChipTextActive: { color: '#fff' },
  // Room list
  roomListContainer: {
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#2d2f33',
  },
  roomListContent: {
    paddingHorizontal: 16,
    gap: 8,
  },
  roomChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: '#2d2f33',
    borderWidth: 1,
    borderColor: '#3f4248',
  },
  roomChipActive: {
    backgroundColor: '#5865f2',
    borderColor: '#5865f2',
  },
  roomChipText: {
    color: '#b5bac1',
    fontSize: 13,
    fontWeight: '600',
  },
  roomChipTextActive: {
    color: '#fff',
  },
});

function voiceStyles(c: ThemeColors) {
  return {
    sectionTitle: {
      marginHorizontal: 16,
      marginBottom: 8,
      color: c.textMuted,
      fontWeight: '600' as const,
      textTransform: 'capitalize' as const,
    },
    banner: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 8,
      marginHorizontal: 16,
      marginBottom: 10,
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: 8,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    bannerText: { flex: 1, fontSize: 13, color: c.text },
    participantRow: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    participantName: { fontSize: 15, color: c.text, flexShrink: 1 },
    mutedHint: { fontSize: 12, color: c.textMuted, marginTop: 2 },
    iconBtnDefault: { backgroundColor: c.surface },
    musicBar: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      gap: 10,
      marginHorizontal: 16,
      marginBottom: 10,
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderRadius: 8,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
    },
    musicTitle: { fontSize: 14, fontWeight: '600' as const, color: c.text },
    musicMeta: { fontSize: 12, color: c.textMuted },
    musicStop: { fontSize: 13, fontWeight: '700' as const, color: c.danger },
    bottomBar: {
      flexDirection: 'row' as const,
      gap: 6,
      paddingVertical: 12,
      paddingHorizontal: 12,
      borderTopWidth: 1,
      borderTopColor: c.border,
      justifyContent: 'center' as const,
      alignItems: 'flex-end' as const,
    },
  };
}
