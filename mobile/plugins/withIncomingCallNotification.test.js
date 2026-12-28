const fs = require('fs');
const path = require('path');
const {
  applyIncomingCallBuilderPatch,
  applyIncomingCallActivityPatch,
  BUILDER_PATCH_MARKER,
  ACTIVITY_PATCH_MARKER,
} = require('./withIncomingCallNotification');
const { applyBuilderPatch } = require('./withChatNotificationActions');

const builderPath = path.join(
  __dirname,
  '..',
  'node_modules',
  'expo-notifications',
  'android',
  'src',
  'main',
  'java',
  'expo',
  'modules',
  'notifications',
  'notifications',
  'presentation',
  'builders',
  'ExpoNotificationBuilder.kt',
);

const MAIN_ACTIVITY = `package com.teamcoach.app

import android.os.Build
import android.os.Bundle

import com.facebook.react.ReactActivity

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    setTheme(R.style.AppTheme);
    super.onCreate(null)
  }

  override fun getMainComponentName(): String = "main"
}
`;

describe('withIncomingCallNotification', () => {
  it('turns a direct-call push into a looping full-screen call notification', () => {
    const src = fs.readFileSync(builderPath, 'utf8');
    const next = applyIncomingCallBuilderPatch(src);
    expect(next).toContain(BUILDER_PATCH_MARKER);
    expect(next).toContain('Notification.FLAG_INSISTENT');
    expect(next).toContain('builder.setFullScreenIntent(ring, true)');
    expect(next).toContain('NotificationCompat.CATEGORY_CALL');
    expect(next).toContain('RingtoneManager.TYPE_RINGTONE');
    expect(next).toContain('builder.setTimeoutAfter(45000L)');
    expect(next).toContain('callIntent("decline", 1)');
    expect(next).toContain('callIntent("accept", 2)');
    expect(next).toContain('"incoming-calls"');
    expect(applyIncomingCallBuilderPatch(next)).toBe(next);
  });

  it('applies alongside the chat shade-action patch', () => {
    const src = fs.readFileSync(builderPath, 'utf8');
    const both = applyIncomingCallBuilderPatch(applyBuilderPatch(src));
    expect(both).toContain(BUILDER_PATCH_MARKER);
    expect(both).toContain('// [PATCHED: chat notification actions always visible]');
  });

  it('lets the ringing call open over the lock screen', () => {
    const next = applyIncomingCallActivityPatch(MAIN_ACTIVITY);
    expect(next).toContain(ACTIVITY_PATCH_MARKER);
    expect(next).toContain('import android.content.Intent');
    expect(next).toContain('super.onCreate(null)\n    handleIncomingCallIntent(intent)');
    expect(next).toContain('override fun onNewIntent(intent: Intent)');
    expect(next).toContain('setShowWhenLocked(on)');
    expect(next).toContain('uri.getQueryParameter("ring") != "1"');
    expect(next.trim().endsWith('}')).toBe(true);
    expect(applyIncomingCallActivityPatch(next)).toBe(next);
  });
});
