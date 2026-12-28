import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getFocusedRouteNameFromRef,
  navigateToGameRoom,
  navigateToVoice,
  subscribeToFocusedRoute,
} from '../navigation/navigationRef';
import { useVoiceContext } from './VoiceContext';
import { AppIcon } from '../ui/AppIcon';
import {
  loadRtcView,
  loadVideoView,
} from '../screens/voice/VoiceChannelScreen';
import { localPreviewMirror } from './cameraSwitch';
import { useCallDuration, useDirectCallDuration } from './callDuration';

const BAR_HEIGHT = 56;
const BAR_WIDTH = 280;
const EDGE_PAD = 12;
const DRAG_THRESHOLD = 6;
// Picture-in-picture thumbnail shown above the pill during a 1-on-1 video
// call once the user navigates away — without this the video simply vanished
// the moment you left the Voice screen, with no way to keep watching it.
const PIP_W = 92;
const PIP_H = 128;
const PIP_GAP = 8;

function isGameRoute(name: string | undefined): boolean {
  return name === 'GameRoom' || name === 'Games';
}

type Pos = { x: number; y: number };

/**
 * Floating PiP-style widget shown when the user has an active voice session
 * but has navigated away from the Voice screen. Mounted above the navigator
 * (App.tsx) so native-stack screens cannot cover it. Freely draggable.
 */
export function VoiceFloatingWidget() {
  const {
    controller,
    isScreenFocused,
    deactivate,
    activationRoom,
    activationPeerId,
    activationPeerName,
    activationGameRoomId,
  } = useVoiceContext();
  const insets = useSafeAreaInsets();
  const [focusedRoute, setFocusedRoute] = useState<string | undefined>(() =>
    getFocusedRouteNameFromRef(),
  );
  const onGame = isGameRoute(focusedRoute);

  const isConnected = controller?.status === 'connected';
  const room = activationRoom ?? controller?.room ?? 'team';
  const isGuild = room === 'guild';
  const isDirect = room === 'direct';
  const roomDuration = useCallDuration(
    controller?.connectedAt,
    !isDirect &&
      (controller?.status === 'connected' ||
        (controller?.status === 'connecting' && !!controller?.connectedAt)),
  );
  const directDuration = useDirectCallDuration(controller, {
    enabled: isDirect,
    peerId: activationPeerId,
  });
  const duration = isDirect ? directDuration : roomDuration;
  const isGameVoice = room === 'game';
  const isOrganization = room === 'organization';
  // Peer's camera takes priority; fall back to our own while waiting.
  // Mediasoup team/guild uses the same local/remoteCamera fields.
  const remoteCam = controller?.remoteCamera ?? null;
  const localCam = controller?.localCamera ?? null;
  const remoteReady = !!(remoteCam?.streamURL || remoteCam?.videoTrack);
  const camTrack = isConnected
    ? (remoteReady ? remoteCam : localCam ?? remoteCam)
    : null;
  const showVideo = !!camTrack;
  const VideoView = useMemo(() => loadVideoView(), []);
  const RtcView = useMemo(() => loadRtcView(), []);

  const window = Dimensions.get('window');
  const widgetHeight = BAR_HEIGHT + (showVideo ? PIP_H + PIP_GAP : 0);
  const minX = EDGE_PAD;
  const maxX = Math.max(minX, window.width - EDGE_PAD - BAR_WIDTH);
  const minY = insets.top + EDGE_PAD;
  const maxY = Math.max(minY, window.height - insets.bottom - EDGE_PAD - widgetHeight);

  const defaultBottom: Pos = { x: EDGE_PAD, y: maxY };
  const defaultGame: Pos = { x: EDGE_PAD, y: minY };

  const [pos, setPos] = useState<Pos>(defaultBottom);
  const posRef = useRef(pos);
  const dragStart = useRef<Pos>(pos);
  const dragged = useRef(false);
  const slideAnim = useRef(new Animated.Value(120)).current;

  // A session that is connecting (incl. a mid-call reconnect) still owns the
  // mic, so the widget stays mounted and can slide back in. Anything else —
  // idle / error — means there is no call to float, and the full-screen layer
  // below must not stay over the app.
  const isLive = isConnected || controller?.status === 'connecting';
  const micOff = !!controller && (controller.isMuted || !!controller.isHostMuted);
  const shouldShow = isConnected && !isScreenFocused;

  const memberCount =
    controller?.roomCount ??
    (controller ? controller.participants.length + (isConnected ? 1 : 0) : 0);

  // Track focused route without living inside NavigationContainer. This must
  // go through the module-level emitter: a listener added to the container
  // ref is dropped when RootNavigator remounts (it is keyed by phase + user),
  // which left the widget frozen on a stale route.
  useEffect(() => {
    setFocusedRoute(getFocusedRouteNameFromRef());
    return subscribeToFocusedRoute(setFocusedRoute);
  }, []);

  const wasOnGame = useRef(false);
  useEffect(() => {
    if (onGame && !wasOnGame.current) {
      posRef.current = defaultGame;
      setPos(defaultGame);
    }
    wasOnGame.current = onGame;
  }, [onGame, defaultGame.x, defaultGame.y]);

  useEffect(() => {
    const next: Pos = {
      x: Math.min(maxX, Math.max(minX, posRef.current.x)),
      y: Math.min(maxY, Math.max(minY, posRef.current.y)),
    };
    if (next.x !== posRef.current.x || next.y !== posRef.current.y) {
      posRef.current = next;
      setPos(next);
    }
  }, [minX, maxX, minY, maxY]);

  useEffect(() => {
    const nearTop = posRef.current.y < (minY + maxY) / 2;
    Animated.spring(slideAnim, {
      toValue: shouldShow ? 0 : nearTop ? -120 : 120,
      useNativeDriver: true,
      tension: 80,
      friction: 10,
    }).start();
  }, [shouldShow, slideAnim, minY, maxY]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_e, g) =>
          Math.abs(g.dx) > DRAG_THRESHOLD || Math.abs(g.dy) > DRAG_THRESHOLD,
        onMoveShouldSetPanResponderCapture: (_e, g) =>
          Math.abs(g.dx) > DRAG_THRESHOLD || Math.abs(g.dy) > DRAG_THRESHOLD,
        onPanResponderGrant: () => {
          dragged.current = false;
          dragStart.current = posRef.current;
        },
        onPanResponderMove: (_e, g) => {
          if (Math.abs(g.dx) > DRAG_THRESHOLD || Math.abs(g.dy) > DRAG_THRESHOLD) {
            dragged.current = true;
          }
          const next: Pos = {
            x: Math.min(maxX, Math.max(minX, dragStart.current.x + g.dx)),
            y: Math.min(maxY, Math.max(minY, dragStart.current.y + g.dy)),
          };
          posRef.current = next;
          setPos(next);
        },
        onPanResponderRelease: () => {
          if (dragged.current) {
            setTimeout(() => {
              dragged.current = false;
            }, 80);
          }
        },
      }),
    [minX, maxX, minY, maxY],
  );

  // Unmount entirely once the call is over (user left, host kicked us, the
  // account joined from another device, retries ran out). Keeping the layer
  // mounted left an invisible full-screen view — and a green bar that could
  // re-appear — hanging over the app long after the session was dead.
  if (!controller || !isLive) return null;

  const handleLeave = () => {
    if (dragged.current) return;
    deactivate();
  };

  const handleOpen = () => {
    if (dragged.current) return;
    // Game voice is its own channel — never dump the user into Team Voice.
    if (isGameVoice) {
      if (activationGameRoomId) navigateToGameRoom(activationGameRoomId);
      return;
    }
    if (isDirect) {
      if (!activationPeerId) return;
      navigateToVoice('direct', {
        peerId: activationPeerId,
        peerName: activationPeerName ?? undefined,
      });
      return;
    }
    navigateToVoice(
      room === 'organization' ? 'organization' : isGuild ? 'guild' : 'team',
    );
  };

  const handleMute = () => {
    if (dragged.current) return;
    controller.toggleMute();
  };

  // Minimised video call is a small floating camera tile, like WhatsApp.
  // Do not wrap RTCView in a transform — Android SurfaceView goes black.
  if (showVideo) {
    const tileW = 112;
    const tileH = 160;
    return (
      <View style={styles.layer} pointerEvents="box-none">
        <View
          style={[
            styles.videoBubble,
            {
              left: Math.min(pos.x, Math.max(EDGE_PAD, window.width - EDGE_PAD - tileW)),
              top: pos.y,
              width: tileW,
              height: tileH,
              opacity: shouldShow ? 1 : 0,
            },
          ]}
          pointerEvents={shouldShow ? 'auto' : 'none'}
          {...panResponder.panHandlers}
        >
          <Pressable
            style={styles.videoBubblePress}
            onPress={handleOpen}
            accessibilityLabel="Open video call"
          >
            {RtcView && camTrack?.streamURL ? (
              <RtcView
                key={camTrack.streamURL}
                streamURL={camTrack.streamURL}
                style={{ width: tileW, height: tileH }}
                objectFit="cover"
                mirror={localPreviewMirror(camTrack.isLocal, controller.cameraFacing)}
                zOrder={1}
              />
            ) : VideoView && camTrack?.videoTrack ? (
              <VideoView
                videoTrack={camTrack.videoTrack}
                style={{ width: tileW, height: tileH }}
                objectFit="cover"
                mirror={localPreviewMirror(camTrack.isLocal, controller.cameraFacing)}
              />
            ) : (
              <View style={styles.videoBubblePlaceholder}>
                <AppIcon name="videocam-outline" size={22} color="rgba(255,255,255,0.7)" />
              </View>
            )}
          </Pressable>
          {duration ? <Text style={styles.videoDuration}>{duration}</Text> : null}
          <Pressable
            style={styles.videoHangup}
            onPress={handleLeave}
            accessibilityLabel="End call"
          >
            <AppIcon name="phone-down" size={14} color="#fff" />
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.layer} pointerEvents="box-none">
      <Animated.View
        style={[
          styles.wrapper,
          {
            left: pos.x,
            top: pos.y,
            width: BAR_WIDTH,
            opacity: shouldShow ? 1 : 0,
            transform: [{ translateY: slideAnim }],
          },
        ]}
        pointerEvents={shouldShow ? 'auto' : 'none'}
        {...panResponder.panHandlers}
      >
        <View style={styles.controlsRow}>
          <Pressable style={styles.pill} onPress={handleOpen} accessibilityLabel="Open voice">
            <View style={styles.liveDot} />
            <Text style={styles.label} numberOfLines={1}>
              {isGameVoice
                ? 'Game Voice'
                : isGuild
                  ? 'Guild Voice'
                  : isOrganization
                    ? 'Organization Voice'
                    : isDirect
                      ? activationPeerName || '1-On-1 Voice'
                      : 'Team Voice'}
            </Text>
            {duration ? (
              <Text style={styles.sub} numberOfLines={1}>
                {duration}
              </Text>
            ) : !isDirect ? (
              <Text style={styles.sub} numberOfLines={1}>
                {memberCount} member{memberCount !== 1 ? 's' : ''}
              </Text>
            ) : null}
          </Pressable>

          <Pressable
            style={[styles.iconBtn, micOff && styles.iconBtnMuted]}
            onPress={handleMute}
            accessibilityLabel={
              controller.isHostMuted ? 'Muted by host' : controller.isMuted ? 'Unmute' : 'Mute'
            }
          >
            <AppIcon
              name={micOff ? 'mic-off' : 'mic'}
              size={18}
              color={micOff ? '#ef4444' : '#fff'}
            />
          </Pressable>

          <Pressable
            style={[styles.iconBtn, styles.leaveBtn]}
            onPress={handleLeave}
            accessibilityLabel="Leave voice"
          >
            <AppIcon name="phone-down" size={16} color="#fff" />
          </Pressable>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 10000,
    elevation: 10000,
  },
  wrapper: {
    position: 'absolute',
    flexDirection: 'column',
    backgroundColor: '#1a2a1a',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(34,197,94,0.3)',
    padding: 8,
    gap: PIP_GAP,
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 24,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  pipVideoWrap: {
    alignSelf: 'center',
  },
  pipVideoBox: {
    width: PIP_W,
    height: PIP_H,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#000',
  },
  pipFlipBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // RTCView's underlying native surface needs a concrete pixel size to scale
  // the stream to "cover" — a percentage width/height here left it at the
  // stream's own intrinsic size instead, leaving dark bars around a small
  // video inside the box rather than filling it.
  pipVideo: {
    width: PIP_W,
    height: PIP_H,
  },
  pipVideoPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#22c55e',
  },
  pill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
  },
  label: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 14,
    flexShrink: 1,
  },
  sub: {
    color: 'rgba(255,255,255,0.5)',
    fontSize: 12,
    flexShrink: 1,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnMuted: {
    backgroundColor: 'rgba(239,68,68,0.15)',
  },
  leaveBtn: {
    backgroundColor: '#dc2626',
  },
  videoBubble: {
    position: 'absolute',
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#111',
    elevation: 24,
  },
  videoBubblePress: {
    flex: 1,
  },
  videoBubblePlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#111',
  },
  videoDuration: {
    position: 'absolute',
    left: 6,
    top: 6,
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowRadius: 3,
  },
  videoHangup: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#dc2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
