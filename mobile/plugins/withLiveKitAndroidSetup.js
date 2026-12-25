const { withMainApplication } = require('@expo/config-plugins');

const LIVEKIT_IMPORT = 'import com.livekit.reactnative.LiveKitReactNative';
const AUDIO_TYPE_IMPORT = 'import com.livekit.reactnative.audio.AudioType';
const SETUP_CALL =
  '    LiveKitReactNative.setup(this, AudioType.MediaAudioType())';

/**
 * `@livekit/react-native-expo-plugin` 1.1.0 only registers an iOS AppDelegate
 * subscriber. Its Android ApplicationLifecycleListener never runs, so
 * LiveKitReactNative.setup() is skipped after `expo prebuild`. Self-hosted
 * (mediasoup) voice still uses LiveKit's AudioSession for mic/speaker routing,
 * and Join then crashes with "Audio device module is not initialized".
 *
 * Inject setup into MainApplication.onCreate so CI prebuild keeps it.
 * MediaAudioType matches app.config.ts `audioType: 'media'`.
 * (android/ is generated, so this cannot be a hand-edit.)
 */
function applyLiveKitAndroidSetup(src) {
  if (!src.includes(LIVEKIT_IMPORT)) {
    src = src.replace(/^(package [^\n]+\n)/m, `$1\n${LIVEKIT_IMPORT}\n`);
  }
  if (!src.includes(AUDIO_TYPE_IMPORT)) {
    src = src.replace(/^(package [^\n]+\n)/m, `$1\n${AUDIO_TYPE_IMPORT}\n`);
  }
  if (!src.includes('LiveKitReactNative.setup(')) {
    src = src.replace(
      /(override fun onCreate\(\) \{\s*\n\s*super\.onCreate\(\)\s*\n)/,
      `$1    // LiveKit ADM must exist before any JS AudioSession.configureAudio call.\n${SETUP_CALL}\n`,
    );
    if (!src.includes('LiveKitReactNative.setup(')) {
      throw new Error(
        'withLiveKitAndroidSetup: could not find onCreate() in MainApplication.kt',
      );
    }
  }
  return src;
}

function withLiveKitAndroidSetup(config) {
  return withMainApplication(config, (cfg) => {
    if (cfg.modResults.language !== 'kt') {
      throw new Error(
        'withLiveKitAndroidSetup expects a Kotlin MainApplication (Expo SDK 50+)',
      );
    }
    cfg.modResults.contents = applyLiveKitAndroidSetup(cfg.modResults.contents);
    return cfg;
  });
}

module.exports = withLiveKitAndroidSetup;
module.exports.applyLiveKitAndroidSetup = applyLiveKitAndroidSetup;
