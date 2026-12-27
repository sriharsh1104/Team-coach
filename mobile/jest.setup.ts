// Shared mocks for every test file. Native modules that only work inside a
// real compiled app (voice/WebRTC, push notifications, sockets) are mocked
// here globally rather than per-test, since several screens import them
// transitively through navigation and would otherwise throw at import time
// under Jest the same way they would in an unsupported environment (e.g.
// @livekit/react-native-webrtc throws immediately if its native module isn't
// present — true on web too, which is why VoiceChannelScreen has a .web.tsx
// stub; Jest has the identical problem and needs the identical treatment).

// RN 0.76 Animated.View flushes a native queue whose invariant breaks under
// Jest when babel inlines NODE_ENV away from 'test'. No-op the helper.
jest.mock('react-native/src/private/animated/NativeAnimatedHelper', () => ({
  __esModule: true,
  default: {
    API: {
      flushQueue: jest.fn(),
      setWaitingForIdentifier: jest.fn(),
      unsetWaitingForIdentifier: jest.fn(),
    },
    addListener: jest.fn(),
    removeListeners: jest.fn(),
    shouldUseNativeDriver: () => false,
  },
  API: {
    flushQueue: jest.fn(),
    setWaitingForIdentifier: jest.fn(),
    unsetWaitingForIdentifier: jest.fn(),
  },
  addListener: jest.fn(),
  removeListeners: jest.fn(),
  shouldUseNativeDriver: () => false,
}));

jest.mock('expo-blur', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    BlurView: ({
      children,
      ...props
    }: {
      children?: React.ReactNode;
      [key: string]: unknown;
    }) => React.createElement(View, props, children),
  };
});

jest.mock('@expo/vector-icons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  const Icon = ({ name }: { name?: string }) =>
    React.createElement(Text, null, name ?? 'icon');
  return { Ionicons: Icon };
});

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  const inset = { top: 0, right: 0, bottom: 0, left: 0 };
  return {
    SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
    SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
    useSafeAreaInsets: () => inset,
  };
});

// expo-secure-store has no real native backing under Jest — an in-memory
// map mirrors its get/set/delete shape closely enough for tests that seed or
// clear a stored token (e.g. the access token in AuthContext/ChatScreen/
// VoiceChannelScreen).
// Jest hoists jest.mock() factories above module-scope consts, so the
// backing store has to be named with a `mock` prefix — otherwise the
// factory can't reference it ("out-of-scope variable").
const mockSecureStoreMemory = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn((key: string) =>
    Promise.resolve(mockSecureStoreMemory.get(key) ?? null),
  ),
  setItemAsync: jest.fn((key: string, value: string) => {
    mockSecureStoreMemory.set(key, value);
    return Promise.resolve();
  }),
  deleteItemAsync: jest.fn((key: string) => {
    mockSecureStoreMemory.delete(key);
    return Promise.resolve();
  }),
  // Not a real SecureStore API — a test-only convenience for resetting
  // state between tests, mirroring @react-native-async-storage's mock.clear().
  clear: () => mockSecureStoreMemory.clear(),
}));

jest.mock('@livekit/react-native-webrtc', () => ({
  mediaDevices: { getUserMedia: jest.fn() },
  RTCPeerConnection: jest.fn(),
  RTCIceCandidate: jest.fn(),
  RTCSessionDescription: jest.fn(),
  MediaStream: jest.fn(),
}));

jest.mock('@livekit/react-native', () => ({
  registerGlobals: jest.fn(),
  AudioSession: {
    configureAudio: jest.fn().mockResolvedValue(undefined),
    startAudioSession: jest.fn().mockResolvedValue(undefined),
    stopAudioSession: jest.fn().mockResolvedValue(undefined),
    selectAudioOutput: jest.fn().mockResolvedValue(undefined),
  },
  AndroidAudioTypePresets: {
    communication: {
      manageAudioFocus: true,
      audioMode: 'inCommunication',
      audioFocusMode: 'gain',
      audioStreamType: 'voiceCall',
      audioAttributesUsageType: 'voiceCommunication',
      audioAttributesContentType: 'speech',
    },
    media: {
      manageAudioFocus: true,
      audioMode: 'normal',
      audioFocusMode: 'gain',
      audioStreamType: 'music',
      audioAttributesUsageType: 'media',
      audioAttributesContentType: 'unknown',
    },
  },
}));

jest.mock('mediasoup-client', () => ({
  Device: jest.fn(),
}));

jest.mock('livekit-client', () => ({
  Room: jest.fn(),
  RoomEvent: {},
  Track: {
    Source: { Microphone: 'microphone', Camera: 'camera', ScreenShare: 'screen_share' },
    Kind: { Audio: 'audio', Video: 'video' },
  },
  ConnectionQuality: { Excellent: 2, Good: 1, Poor: 0, Lost: 3, Unknown: 4 },
  AudioPresets: {
    telephone: { maxBitrate: 12_000 },
    speech: { maxBitrate: 24_000 },
    music: { maxBitrate: 48_000 },
  },
}));

// Real expo-notifications warns loudly on import about Expo Go/SDK 53 removal
// as a side effect of its own module-level auto-registration code — noise we
// don't want in test output, and nothing in these tests needs real push
// notification behavior anyway (registerPushTokenWithBackend is mocked
// per-file wherever its actual behavior matters).
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  requestPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  getExpoPushTokenAsync: jest.fn().mockResolvedValue({ data: 'fake-token' }),
  setNotificationHandler: jest.fn(),
}));

jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn().mockResolvedValue(true),
  getStringAsync: jest.fn().mockResolvedValue(''),
}));

jest.mock('expo-av', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    Video: React.forwardRef((props: any, ref: any) => {
      React.useImperativeHandle(ref, () => ({
        playAsync: jest.fn().mockResolvedValue(undefined),
        pauseAsync: jest.fn().mockResolvedValue(undefined),
        setPositionAsync: jest.fn().mockResolvedValue(undefined),
        getStatusAsync: jest.fn().mockResolvedValue({
          isLoaded: true,
          durationMillis: 60_000,
          positionMillis: 0,
          isPlaying: false,
        }),
      }));
      return React.createElement(View, {
        ...props,
        testID: props.testID ?? 'mock-video',
      });
    }),
    ResizeMode: { CONTAIN: 'contain', COVER: 'cover', STRETCH: 'stretch' },
    // Voice notes (VoiceRecorderButton/VoiceNoteBubble) reference these enum
    // values at module scope — a missing mock crashes on import, not just on use.
    Audio: {
      AndroidOutputFormat: { MPEG_4: 2 },
      AndroidAudioEncoder: { AAC: 3 },
      IOSOutputFormat: { MPEG4AAC: 'aac ' },
      IOSAudioQuality: { MEDIUM: 0x20 },
      requestPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
      getPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
      setAudioModeAsync: jest.fn().mockResolvedValue(undefined),
      Recording: {
        createAsync: jest.fn().mockResolvedValue({
          recording: {
            stopAndUnloadAsync: jest.fn().mockResolvedValue(undefined),
            getURI: jest.fn().mockReturnValue('file://fake-recording.m4a'),
          },
        }),
      },
      Sound: Object.assign(
        jest.fn().mockImplementation(() => ({
          loadAsync: jest.fn().mockResolvedValue(undefined),
          playAsync: jest.fn().mockResolvedValue(undefined),
          stopAsync: jest.fn().mockResolvedValue(undefined),
          pauseAsync: jest.fn().mockResolvedValue(undefined),
          setVolumeAsync: jest.fn().mockResolvedValue(undefined),
          unloadAsync: jest.fn().mockResolvedValue(undefined),
          setOnPlaybackStatusUpdate: jest.fn(),
          replayAsync: jest.fn().mockResolvedValue(undefined),
          setPositionAsync: jest.fn().mockResolvedValue(undefined),
          getStatusAsync: jest.fn().mockResolvedValue({ isLoaded: true, isPlaying: false }),
        })),
        {
          createAsync: jest.fn().mockResolvedValue({
            sound: {
              setOnPlaybackStatusUpdate: jest.fn(),
              playAsync: jest.fn().mockResolvedValue(undefined),
              // Join/leave cues restart from zero rather than resume.
              replayAsync: jest.fn().mockResolvedValue(undefined),
              setVolumeAsync: jest.fn().mockResolvedValue(undefined),
              pauseAsync: jest.fn().mockResolvedValue(undefined),
              setPositionAsync: jest.fn().mockResolvedValue(undefined),
              getStatusAsync: jest.fn().mockResolvedValue({ isLoaded: true, isPlaying: false }),
              unloadAsync: jest.fn().mockResolvedValue(undefined),
            },
          }),
        },
      ),
    },
  };
});

jest.mock('expo-media-library', () => ({
  MediaType: { audio: 'audio', photo: 'photo', video: 'video' },
  SortBy: { creationTime: 'creationTime', modificationTime: 'modificationTime' },
  requestPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  getPermissionsAsync: jest.fn().mockResolvedValue({ granted: true }),
  getAssetsAsync: jest.fn().mockResolvedValue({ assets: [], endCursor: null, hasNextPage: false }),
  getAssetInfoAsync: jest.fn().mockResolvedValue({ localUri: null, uri: null }),
}));

// NetInfo has no native backing under Jest. Default to online so screens
// behave the way they do on a healthy device; tests that care about the
// offline path drive `networkStatus` directly.
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: {
    addEventListener: jest.fn(() => jest.fn()),
    fetch: jest.fn().mockResolvedValue({
      isConnected: true,
      isInternetReachable: true,
    }),
  },
}));

jest.mock('socket.io-client', () => ({
  io: jest.fn(() => ({
    on: jest.fn(),
    once: jest.fn(),
    emit: jest.fn(),
    disconnect: jest.fn(),
    connected: false,
  })),
}));

// Query-cache survives across tests in the same Jest worker — wipe it so
 // cache-first screens (Stats/Media/Scrims) don't serve a previous test's data.
beforeEach(() => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require('./src/api/queryCache').cacheInvalidate();
  // A test that drove the app offline must not leak that into the next one.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  require('./src/net/networkStatus').resetNetworkStatus();
});

jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
  FlipType: { Horizontal: 'horizontal', Vertical: 'vertical' },
  manipulateAsync: jest.fn(async (uri: string) => ({
    uri,
    width: 100,
    height: 100,
  })),
}));

jest.mock('react-native-compressor', () => ({
  Image: { compress: jest.fn(async (uri: string) => uri) },
  Video: { compress: jest.fn(async (uri: string) => uri) },
  getFileSize: jest.fn(async () => 1_000_000),
}));


// 3D game boards: expo-gl needs a real GL context; under Jest the Canvas
// renders nothing and screens fall back to their 2D boards.
jest.mock('expo-screen-orientation', () => ({
  OrientationLock: {
    LANDSCAPE: 'LANDSCAPE',
    PORTRAIT_UP: 'PORTRAIT_UP',
  },
  lockAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('expo-gl', () => ({ GLView: () => null }));
jest.mock('@react-three/fiber/native', () => {
  const React = require('react');
  return {
    Canvas: () => null,
    useFrame: () => undefined,
    useThree: () => ({ camera: {}, size: { width: 0, height: 0 } }),
    extend: () => undefined,
    __esModule: true,
  };
});
