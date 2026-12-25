const fs = require('fs');
const path = require('path');
const {
  applyRemoteNotificationContentPatch,
  applyChannelPatch,
  applyBuilderPatch,
  applyTagPatch,
  BUILDER_PATCH_MARKER,
  CONTENT_PATCH_MARKER,
  CHANNEL_PATCH_MARKER,
  TAG_PATCH_MARKER,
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
const channelPath = path.join(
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
  'triggers',
  'FirebaseNotificationTrigger.kt',
);
const tagPath = path.join(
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
  'service',
  'delegates',
  'FirebaseMessagingDelegate.kt',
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
  it('treats Expo blank title/message as missing and reads the wrapped JSON', () => {
    const src = fs.readFileSync(contentPath, 'utf8');
    const next = applyRemoteNotificationContentPatch(src);
    expect(next).toContain(CONTENT_PATCH_MARKER);
    expect(next).toContain('notificationData.title?.takeIf { it.isNotBlank() }');
    expect(next).toContain('notificationData.message?.takeIf { it.isNotBlank() }');
    expect(next).toContain('expoField("message")');
    expect(next).toContain('expoField("preview")');
    expect(next).toContain('expoField("senderName")');
    expect(next).toContain('notificationData.categoryId?.takeIf { it.isNotBlank() }');
    expect(applyRemoteNotificationContentPatch(next)).toBe(next);
  });

  it('reads the chat channel id from Expo wrapped data.body', () => {
    const src = fs.readFileSync(channelPath, 'utf8');
    const next = applyChannelPatch(src);
    expect(next).toContain(CHANNEL_PATCH_MARKER);
    expect(next).toContain('wrappedChannelId');
    expect(applyChannelPatch(next)).toBe(next);
  });

  it('reads the chat notification tag from Expo wrapped data.body', () => {
    const src = fs.readFileSync(tagPath, 'utf8');
    const next = applyTagPatch(src);
    expect(next).toContain(TAG_PATCH_MARKER);
    expect(next).toContain('wrappedTag');
    expect(applyTagPatch(next)).toBe(next);
  });

  it('restores sender text on the system chat notification without a nested custom row', () => {
    const src = fs.readFileSync(builderPath, 'utf8');
    const next = applyBuilderPatch(src);
    expect(next).toContain(BUILDER_PATCH_MARKER);
    expect(next).toContain('chatPayload?.optString("preview")');
    expect(next).toContain('builder.setContentText(chatBody)');
    expect(next).not.toContain('DecoratedCustomViewStyle');
    expect(next).not.toContain('setCustomContentView');
    expect(applyBuilderPatch(next)).toBe(next);
  });
});
