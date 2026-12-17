import {
  AndroidAudioTypePresets,
  type AndroidAudioTypeOptions,
  type AudioConfiguration,
} from '@livekit/react-native';
import { isLiveStreaming } from '../media/liveStreamer';

export {
  isVoiceCallActive,
  setVoiceCallActive,
} from './voiceCallActive';

/**
 * Android voice MUST NOT use LiveKit's stock `communication` preset.
 *
 * That preset sets MODE_IN_COMMUNICATION + STREAM_VOICE_CALL. On Xiaomi /
 * Oppo / Vivo / some Samsung builds the OS treats it as a real phone call:
 * dialer / InCall overlay pops on Join (app "goes to background"), WebRTC
 * dies when the user returns to the Join screen.
 *
 * Use the media preset instead (MODE_NORMAL + music). WebRTC's own
 * echoCancellation / noiseSuppression in Room / getUserMedia constraints
 * still run. Speaker routing is forced after start via selectAudioOutput.
 *
 * Same profile while Go Live is capturing — media is required for Android
 * playback-capture anyway (USAGE_VOICE_COMMUNICATION is blocked).
 */
export function callAudioTypeOptions(): AndroidAudioTypeOptions {
  // isLiveStreaming() kept so callers/tests can still branch; both paths
  // intentionally share media on Android.
  void isLiveStreaming();
  // Media mode (MODE_NORMAL) skips AudioSwitch routing unless this is on —
  // without it, Speaker / Bluetooth taps resolve but the OS never switches.
  return {
    ...AndroidAudioTypePresets.media,
    forceHandleAudioRouting: true,
  };
}

/**
 * Full Android AudioSession config used by both hosted (LiveKit) and
 * self-hosted (mediasoup) Join paths — keep them identical so one OEM
 * quirk can't regress only one mode.
 */
export function androidVoiceAudioConfig(): NonNullable<AudioConfiguration['android']> {
  return {
    preferredOutputList: ['speaker', 'bluetooth', 'headset', 'earpiece'],
    audioTypeOptions: callAudioTypeOptions(),
  };
}
