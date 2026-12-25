const { applyLiveKitAndroidSetup } = require('./withLiveKitAndroidSetup');

const STOCK_MAIN_APPLICATION = `package com.teamcoach.app

import android.app.Application
import android.content.res.Configuration

class MainApplication : Application() {
  override fun onCreate() {
    super.onCreate()
    SoLoader.init(this, OpenSourceMergedSoMapping)
  }
}
`;

describe('withLiveKitAndroidSetup', () => {
  it('injects LiveKitReactNative.setup into a freshly prebuilt MainApplication', () => {
    const next = applyLiveKitAndroidSetup(STOCK_MAIN_APPLICATION);
    expect(next).toContain('import com.livekit.reactnative.LiveKitReactNative');
    expect(next).toContain('import com.livekit.reactnative.audio.AudioType');
    expect(next).toContain(
      'LiveKitReactNative.setup(this, AudioType.MediaAudioType())',
    );
    expect(next.indexOf('LiveKitReactNative.setup')).toBeLessThan(
      next.indexOf('SoLoader.init'),
    );
  });

  it('is idempotent when setup is already present', () => {
    const once = applyLiveKitAndroidSetup(STOCK_MAIN_APPLICATION);
    const twice = applyLiveKitAndroidSetup(once);
    expect(twice).toBe(once);
    expect(twice.match(/LiveKitReactNative\.setup\(/g)).toHaveLength(1);
  });
});
