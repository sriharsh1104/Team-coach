import { act, renderHook, waitFor } from '@testing-library/react-native';
import { mediaDevices } from '@livekit/react-native-webrtc';
import { Device } from 'mediasoup-client';
import { connectVoiceSocket } from '../../api/voice';

jest.mock('../../api/voice', () => ({
  connectVoiceSocket: jest.fn(),
  logVoiceJoin: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../voiceBackground', () => ({
  startVoiceBackground: jest.fn(),
  stopVoiceBackground: jest.fn(),
  addVoiceNotificationActionListener: jest.fn(() => jest.fn()),
}));

jest.mock('../voiceChanger', () => ({
  attachVoiceChanger: jest.fn(() => null),
  playHandRaiseCue: jest.fn(),
}));

jest.mock('../voiceCues', () => ({
  playVoiceCue: jest.fn(),
  preloadVoiceCues: jest.fn(),
  unloadVoiceCues: jest.fn(),
}));

jest.mock('../../ui/toastBus', () => ({
  emitToast: jest.fn(),
  setToastListener: jest.fn(),
}));

jest.mock('../../media/liveStreamer', () => ({
  isLiveStreaming: () => false,
}));

jest.mock('../../media/screenRecorder', () => ({
  isScreenRecording: () => false,
}));

type FakeTrack = {
  id: string;
  kind: string;
  stopped: boolean;
  released: boolean;
  onended: (() => void) | null;
  stop: () => void;
  release: () => void;
  _switchCamera: jest.Mock;
};

function makeTrack(id: string, kind: 'audio' | 'video'): FakeTrack {
  const track: FakeTrack = {
    id,
    kind,
    stopped: false,
    released: false,
    onended: null,
    stop() {
      track.stopped = true;
    },
    release() {
      track.released = true;
    },
    _switchCamera: jest.fn(),
  };
  return track;
}

function makeStream(track: FakeTrack, url: string) {
  return {
    getAudioTracks: () => (track.kind === 'audio' ? [track] : []),
    getVideoTracks: () => (track.kind === 'video' ? [track] : []),
    getTracks: () => [track],
    toURL: () => url,
  };
}

function makeSocket() {
  const handlers = new Map<string, Array<(...args: unknown[]) => void>>();
  const socket: {
    connected: boolean;
    on: jest.Mock;
    once: jest.Mock;
    off: jest.Mock;
    emit: jest.Mock;
    timeout: jest.Mock;
    removeAllListeners: jest.Mock;
    disconnect: jest.Mock;
  } = {
    connected: true,
    on: jest.fn((event: string, cb: (...args: unknown[]) => void) => {
      const list = handlers.get(event) ?? [];
      list.push(cb);
      handlers.set(event, list);
      return socket;
    }),
    once: jest.fn((event: string, cb: (...args: unknown[]) => void) => {
      if (event === 'connect') {
        queueMicrotask(() => cb());
      }
      return socket;
    }),
    off: jest.fn(),
    emit: jest.fn(),
    timeout: jest.fn(() => ({
      emit: (event: string, _payload: unknown, cb: (err: unknown, res: unknown) => void) => {
        if (event === 'getRtpCapabilities') cb(null, { codecs: [], headerExtensions: [] });
        else if (event === 'getVoiceState') {
          cb(null, {
            listenOnly: false,
            mutedIds: [],
            moderatorIds: [],
            members: [{ id: 'me', name: 'Me', avatarUrl: null, platform: 'mobile' }],
            count: 1,
            max: 5,
            userId: 'me',
            canModerate: false,
          });
        }
        else if (event === 'createTransport') {
          cb(null, {
            id: `t-${Math.random()}`,
            iceParameters: {},
            iceCandidates: [],
            dtlsParameters: {},
          });
        } else if (event === 'getProducers') cb(null, []);
        else if (event === 'produce') cb(null, { id: `prod-${produceCount++}` });
        else if (event === 'closeProducer') cb(null, {});
        else cb(null, {});
      },
    })),
    removeAllListeners: jest.fn(),
    disconnect: jest.fn(),
  };
  return socket;
}

let produceCount = 0;
const replaceTrack = jest.fn().mockResolvedValue(undefined);

function makeProducer(id: string) {
  return {
    id,
    closed: false,
    close: jest.fn(),
    pause: jest.fn(),
    resume: jest.fn(),
    replaceTrack,
  };
}

jest.mock('../useSelfHostedVoiceChannel', () =>
  jest.requireActual('../useSelfHostedVoiceChannel'),
);

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { useSelfHostedVoiceChannel } = require('../useSelfHostedVoiceChannel') as typeof import('../useSelfHostedVoiceChannel');

describe('useSelfHostedVoiceChannel camera flip', () => {
  beforeEach(() => {
    produceCount = 0;
    replaceTrack.mockClear();
    (connectVoiceSocket as jest.Mock).mockImplementation(() => makeSocket());

    const sendTransport = {
      id: 'send',
      on: jest.fn(),
      close: jest.fn(),
      produce: jest.fn(async () => makeProducer(`camera-${produceCount}`)),
    };
    const recvTransport = {
      id: 'recv',
      on: jest.fn(),
      close: jest.fn(),
      consume: jest.fn(),
    };

    (Device as unknown as jest.Mock).mockImplementation(() => ({
      load: jest.fn().mockResolvedValue(undefined),
      rtpCapabilities: {},
      createSendTransport: jest.fn(() => sendTransport),
      createRecvTransport: jest.fn(() => recvTransport),
    }));

    let videoOpens = 0;
    (mediaDevices.getUserMedia as jest.Mock).mockImplementation(async (constraints: {
      audio?: unknown;
      video?: { facingMode?: string } | false;
    }) => {
      if (constraints.video) {
        videoOpens += 1;
        const facing = constraints.video.facingMode ?? 'user';
        return makeStream(
          makeTrack(`video-${videoOpens}-${facing}`, 'video'),
          `stream://${facing}/${videoOpens}`,
        );
      }
      return makeStream(makeTrack('mic', 'audio'), 'stream://mic');
    });
  });

  it('flips the mediasoup camera from front to back and back again', async () => {
    const hook = renderHook(() => useSelfHostedVoiceChannel('token', 'team'));

    await act(async () => {
      await hook.result.current.join();
    });
    await waitFor(() => expect(hook.result.current.status).toBe('connected'));

    await act(async () => {
      hook.result.current.toggleCamera();
    });
    await waitFor(() => expect(hook.result.current.isCameraOn).toBe(true));
    expect(hook.result.current.cameraFacing).toBe('user');
    const frontUrl = hook.result.current.localCamera?.streamURL;
    expect(frontUrl).toBe('stream://user/1');

    await act(async () => {
      hook.result.current.switchCamera?.();
    });
    await waitFor(() => expect(hook.result.current.cameraFacing).toBe('environment'));
    expect(hook.result.current.isCameraOn).toBe(true);
    expect(hook.result.current.localCamera?.streamURL).toBe('stream://environment/2');
    expect(replaceTrack).toHaveBeenCalledTimes(1);
    expect(mediaDevices.getUserMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        video: expect.objectContaining({ facingMode: 'environment' }),
      }),
    );
    const switchedTrack = replaceTrack.mock.calls[0][0].track as FakeTrack;
    expect(switchedTrack._switchCamera).not.toHaveBeenCalled();

    await act(async () => {
      hook.result.current.switchCamera?.();
    });
    await waitFor(() => expect(hook.result.current.cameraFacing).toBe('user'));
    expect(hook.result.current.localCamera?.streamURL).toBe('stream://user/3');
    expect(replaceTrack).toHaveBeenCalledTimes(2);

    await act(async () => {
      hook.result.current.leave();
    });
  });
});
