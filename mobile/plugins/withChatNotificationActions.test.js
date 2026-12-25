const fs = require('fs');
const path = require('path');
const {
  COLLAPSED_LAYOUT,
  applyRemoteNotificationContentPatch,
  applyBuilderPatch,
  BUILDER_PATCH_MARKER,
  CONTENT_PATCH_MARKER,
} = require('./withChatNotificationActions');

const contentPath = path.join(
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
  'model',
  'RemoteNotificationContent.kt',
);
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

describe('withChatNotificationActions', () => {
  it('paints collapsed title and body with system notification colors', () => {
    expect(COLLAPSED_LAYOUT).toContain('android:id="@+id/chat_notif_body"');
    expect(COLLAPSED_LAYOUT).toContain('?android:attr/textColorPrimary');
    expect(COLLAPSED_LAYOUT).toContain('?android:attr/textColorSecondary');
    expect(COLLAPSED_LAYOUT).not.toContain('#f2f3f5');
    expect(COLLAPSED_LAYOUT).not.toContain('#c9ccd1');
  });

  it('reads chat title and message from Expo wrapped data.body', () => {
    const src = fs.readFileSync(contentPath, 'utf8');
    const next = applyRemoteNotificationContentPatch(src);
    expect(next).toContain(CONTENT_PATCH_MARKER);
    expect(next).toContain('expoField("message")');
    expect(next).toContain('expoField("preview")');
    expect(next).toContain('expoField("senderName")');
    expect(next).toContain('expoField("categoryId")');
    expect(applyRemoteNotificationContentPatch(next)).toBe(next);
  });

  it('puts the sender message back on the collapsed chat notification', () => {
    const src = fs.readFileSync(builderPath, 'utf8');
    const next = applyBuilderPatch(src);
    expect(next).toContain(BUILDER_PATCH_MARKER);
    expect(next).toContain('chatPayload?.optString("preview")');
    expect(next).toContain('builder.setContentText(chatBody)');
    expect(next).toContain('collapsed.setTextViewText');
    expect(next).toContain('"MARK_READ"');
    expect(next).toContain('"MUTE"');
    expect(next).toContain('"REPLY"');
    expect(applyBuilderPatch(next)).toBe(next);
  });
});
