import {
  localPreviewMirror,
  nextCameraFacing,
  releaseCameraStream,
  switchLocalCamera,
  type CameraFacing,
  type CameraSwitchStream,
  type CameraSwitchTrack,
} from '../cameraSwitch';

function fakeTrack(id: string): CameraSwitchTrack & { id: string; stopped: boolean; released: boolean } {
  const track = {
    id,
    stopped: false,
    released: false,
    onended: jest.fn() as (() => void) | null,
    stop() {
      track.stopped = true;
    },
    release() {
      track.released = true;
    },
  };
  return track;
}

function fakeStream(
  facing: CameraFacing,
  track = fakeTrack(`${facing}-track`),
): CameraSwitchStream & { track: typeof track } {
  return {
    track,
    getVideoTracks: () => [track],
    getTracks: () => [track],
    toURL: () => `stream://${facing}/${track.id}`,
  };
}

describe('cameraSwitch', () => {
  it('toggles front and back facing modes', () => {
    expect(nextCameraFacing('user')).toBe('environment');
    expect(nextCameraFacing('environment')).toBe('user');
  });

  it('mirrors only the local front camera', () => {
    expect(localPreviewMirror(true, 'user')).toBe(true);
    expect(localPreviewMirror(true, undefined)).toBe(true);
    expect(localPreviewMirror(true, 'environment')).toBe(false);
    expect(localPreviewMirror(false, 'user')).toBe(false);
  });

  it('clears onended before stopping so a flip does not turn the camera off', () => {
    const track = fakeTrack('front');
    const ended = track.onended;
    releaseCameraStream({ getTracks: () => [track] });
    expect(track.onended).toBeNull();
    expect(ended).not.toBeNull();
    expect(track.stopped).toBe(true);
    expect(track.released).toBe(true);
  });

  it('opens the back camera and replaces the mediasoup producer track', async () => {
    const front = fakeStream('user');
    const back = fakeStream('environment');
    const replaceTrack = jest.fn().mockResolvedValue(undefined);
    const getUserMedia = jest.fn().mockResolvedValue(back);

    const result = await switchLocalCamera({
      currentFacing: 'user',
      oldStream: front,
      producer: { replaceTrack },
      getUserMedia,
      isStillActive: () => true,
    });

    expect(front.track.stopped).toBe(true);
    expect(front.track.onended).toBeNull();
    expect(getUserMedia).toHaveBeenCalledWith({
      video: { facingMode: 'environment' },
      audio: false,
    });
    expect(replaceTrack).toHaveBeenCalledWith({ track: back.track });
    expect(result).toMatchObject({
      facing: 'environment',
      streamURL: 'stream://environment/environment-track',
    });
  });

  it('flips the back camera back to the front camera', async () => {
    const back = fakeStream('environment');
    const front = fakeStream('user');
    const replaceTrack = jest.fn().mockResolvedValue(undefined);
    const getUserMedia = jest.fn().mockResolvedValue(front);

    const result = await switchLocalCamera({
      currentFacing: 'environment',
      oldStream: back,
      producer: { replaceTrack },
      getUserMedia,
      isStillActive: () => true,
    });

    expect(getUserMedia).toHaveBeenCalledWith({
      video: { facingMode: 'user' },
      audio: false,
    });
    expect(replaceTrack).toHaveBeenCalledWith({ track: front.track });
    expect(result?.facing).toBe('user');
  });

  it('rolls back to the previous camera if the other lens fails to open', async () => {
    const front = fakeStream('user');
    const restored = fakeStream('user', fakeTrack('restored-front'));
    const replaceTrack = jest.fn().mockResolvedValue(undefined);
    const getUserMedia = jest
      .fn()
      .mockRejectedValueOnce(new Error('camera busy'))
      .mockResolvedValueOnce(restored);

    const result = await switchLocalCamera({
      currentFacing: 'user',
      oldStream: front,
      producer: { replaceTrack },
      getUserMedia,
      isStillActive: () => true,
    });

    expect(getUserMedia).toHaveBeenNthCalledWith(1, {
      video: { facingMode: 'environment' },
      audio: false,
    });
    expect(getUserMedia).toHaveBeenNthCalledWith(2, {
      video: { facingMode: 'user' },
      audio: false,
    });
    expect(replaceTrack).toHaveBeenCalledWith({ track: restored.track });
    expect(result?.facing).toBe('user');
    expect(result?.streamURL).toBe('stream://user/restored-front');
  });

  it('does nothing when the producer is already closed', async () => {
    const replaceTrack = jest.fn();
    const getUserMedia = jest.fn();
    const result = await switchLocalCamera({
      currentFacing: 'user',
      oldStream: fakeStream('user'),
      producer: { closed: true, replaceTrack },
      getUserMedia,
      isStillActive: () => true,
    });
    expect(result).toBeNull();
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(replaceTrack).not.toHaveBeenCalled();
  });
});
