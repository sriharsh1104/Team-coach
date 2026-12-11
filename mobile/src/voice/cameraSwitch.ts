/**
 * Front/back camera flip for mediasoup video calls.
 *
 * react-native-webrtc's `_switchCamera()` calls `applyConstraints()` with the
 * opposite facingMode. On Android, CameraCaptureController.applyConstraints
 * keeps the facingMode captured when the camera first opened, so the flip
 * request is ignored and the preview stays on the same lens. Re-opening
 * getUserMedia with the next facingMode and handing that track to the
 * existing producer is what actually switches the camera.
 */

export type CameraFacing = 'user' | 'environment';

export type CameraSwitchTrack = {
  stop: () => void;
  release?: () => void;
  onended?: (() => void) | null;
  readyState?: string;
};

export type CameraSwitchStream = {
  getVideoTracks: () => CameraSwitchTrack[];
  getTracks: () => CameraSwitchTrack[];
  toURL: () => string;
};

export type CameraSwitchProducer = {
  closed?: boolean;
  replaceTrack: (opts: { track: CameraSwitchTrack }) => Promise<void>;
};

export function nextCameraFacing(current: CameraFacing): CameraFacing {
  return current === 'user' ? 'environment' : 'user';
}

/** Front camera preview is mirrored; the back camera is shown as captured. */
export function localPreviewMirror(
  isLocal: boolean,
  facing?: CameraFacing,
): boolean {
  return isLocal && facing !== 'environment';
}

export function releaseCameraStream(
  stream: { getTracks: () => CameraSwitchTrack[] } | null | undefined,
): void {
  stream?.getTracks().forEach((track) => {
    try {
      track.onended = null;
    } catch {
      /* ignore */
    }
    try {
      track.stop();
    } catch {
      /* ignore */
    }
    try {
      track.release?.();
    } catch {
      /* ignore */
    }
  });
}

async function openFacing(
  facing: CameraFacing,
  getUserMedia: (constraints: {
    video: { facingMode: CameraFacing };
    audio: false;
  }) => Promise<CameraSwitchStream>,
): Promise<{ stream: CameraSwitchStream; track: CameraSwitchTrack }> {
  const stream = await getUserMedia({
    video: { facingMode: facing },
    audio: false,
  });
  const track = stream.getVideoTracks()[0];
  if (!track) {
    releaseCameraStream(stream);
    throw new Error('Could not open camera');
  }
  return { stream, track };
}

export type SwitchLocalCameraResult = {
  stream: CameraSwitchStream;
  track: CameraSwitchTrack;
  facing: CameraFacing;
  streamURL: string;
};

/**
 * Releases the current camera, opens the opposite lens, and replaces the
 * producer track so peers keep receiving video. Rolls back to the previous
 * facing mode if the other camera cannot be opened.
 */
export async function switchLocalCamera(args: {
  currentFacing: CameraFacing;
  oldStream: CameraSwitchStream | null;
  producer: CameraSwitchProducer | null;
  getUserMedia: (constraints: {
    video: { facingMode: CameraFacing };
    audio: false;
  }) => Promise<CameraSwitchStream>;
  isStillActive: () => boolean;
}): Promise<SwitchLocalCameraResult | null> {
  const producer = args.producer;
  if (!producer || producer.closed) return null;

  const previousFacing = args.currentFacing;
  const nextFacing = nextCameraFacing(previousFacing);

  // Android usually allows only one camera session. Release the current lens
  // before asking for the other one, otherwise getUserMedia can fail while
  // the front camera is still held.
  releaseCameraStream(args.oldStream);

  const attach = async (
    facing: CameraFacing,
  ): Promise<SwitchLocalCameraResult> => {
    const { stream, track } = await openFacing(facing, args.getUserMedia);
    if (!args.isStillActive() || producer.closed) {
      releaseCameraStream(stream);
      throw new Error('Camera closed while flipping');
    }
    await producer.replaceTrack({ track });
    return {
      stream,
      track,
      facing,
      streamURL: stream.toURL(),
    };
  };

  try {
    return await attach(nextFacing);
  } catch (err) {
    if (!args.isStillActive() || producer.closed) {
      throw err;
    }
    try {
      return await attach(previousFacing);
    } catch {
      throw err;
    }
  }
}
