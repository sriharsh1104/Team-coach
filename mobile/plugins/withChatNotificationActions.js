/**
 * Chat shade actions (Mark as read / Mute / Reply) need a data-only Android
 * push so FCM does not auto-display a notification-message. Expo then puts
 * our JSON in FCM `data.body` and fills `data.title` / `data.message` with
 * empty strings. expo-notifications treats those blanks as real values, so
 * the tray showed the app name with no sender text, and a custom collapsed
 * layout painted a second empty row inside the system chrome.
 *
 * This plugin reads title, message, category, and channel back out of the
 * wrapped JSON, treating blank strings as missing, and leaves the system
 * notification layout in place so Reply / Mark as read / Mute stay standard
 * shade actions.
 */
const { withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const BUILDER_PATCH_MARKER = '// [PATCHED: chat notification actions always visible]';
const CONTENT_PATCH_MARKER = '// [PATCHED: chat notification body from Expo data]';
const CHANNEL_PATCH_MARKER = '// [PATCHED: chat notification channel from Expo data]';
const TAG_PATCH_MARKER = '// [PATCHED: chat notification tag from Expo data]';

function applyRemoteNotificationContentPatch(src) {
  if (src.includes(CONTENT_PATCH_MARKER)) return src;

  const titleNeedle =
    '  override val title = remoteMessage.notification?.title ?: notificationData.title';
  const textNeedle =
    '  override val text = remoteMessage.notification?.body ?: notificationData.message';
  const categoryNeedle = '  override val categoryId = notificationData.categoryId';

  if (!src.includes(titleNeedle) || !src.includes(textNeedle)) {
    return src;
  }

  let next = src.replace(
    titleNeedle,
    `  ${CONTENT_PATCH_MARKER}
  private fun expoField(key: String): String? {
    val direct = notificationData.body?.optString(key)?.takeIf { it.isNotBlank() }
    if (direct != null) return direct
    return notificationData.body?.optJSONObject("data")?.optString(key)?.takeIf { it.isNotBlank() }
  }

  override val title =
    remoteMessage.notification?.title?.takeIf { it.isNotBlank() }
      ?: notificationData.title?.takeIf { it.isNotBlank() }
      ?: expoField("title")
      ?: expoField("senderName")`,
  );
  next = next.replace(
    textNeedle,
    `  override val text =
    remoteMessage.notification?.body?.takeIf { it.isNotBlank() }
      ?: notificationData.message?.takeIf { it.isNotBlank() }
      ?: expoField("message")
      ?: expoField("preview")`,
  );
  if (next.includes(categoryNeedle)) {
    next = next.replace(
      categoryNeedle,
      `  override val categoryId =
    notificationData.categoryId?.takeIf { it.isNotBlank() }
      ?: expoField("categoryId")`,
    );
  }
  return next;
}

function applyChannelPatch(src) {
  if (src.includes(CHANNEL_PATCH_MARKER)) return src;
  const needle =
    '    val channelId = remoteMessage.notification?.channelId ?: remoteMessage.data["channelId"]';
  if (!src.includes(needle)) return src;
  return src.replace(
    needle,
    `    ${CHANNEL_PATCH_MARKER}
    val wrappedChannelId = try {
      remoteMessage.data["body"]?.let { org.json.JSONObject(it).optString("channelId") }
        ?.takeIf { it.isNotBlank() }
    } catch (e: Exception) {
      null
    }
    val channelId = remoteMessage.notification?.channelId?.takeIf { it.isNotBlank() }
      ?: remoteMessage.data["channelId"]?.takeIf { it.isNotBlank() }
      ?: wrappedChannelId`,
  );
}

function applyTagPatch(src) {
  if (src.includes(TAG_PATCH_MARKER)) return src;
  const needle =
    '    return remoteMessage.data["tag"] ?: remoteMessage.messageId ?: UUID.randomUUID().toString()';
  if (!src.includes(needle)) return src;
  return src.replace(
    needle,
    `    ${TAG_PATCH_MARKER}
    val wrappedTag = try {
      remoteMessage.data["body"]?.let { org.json.JSONObject(it).optString("tag") }
        ?.takeIf { it.isNotBlank() }
    } catch (e: Exception) {
      null
    }
    return remoteMessage.data["tag"]?.takeIf { it.isNotBlank() }
      ?: wrappedTag
      ?: remoteMessage.messageId
      ?: UUID.randomUUID().toString()`,
  );
}

function applyBuilderPatch(src) {
  if (src.includes(BUILDER_PATCH_MARKER)) return src;

  const needle =
    '    notificationContent.categoryId?.let { addActionsToBuilder(builder, it) }';
  if (!src.includes(needle)) {
    return src;
  }

  const inject = `${needle}
    ${BUILDER_PATCH_MARKER}
    val chatPayload = content.body
    val isChatReply =
      notificationContent.categoryId == "chat_reply" ||
        chatPayload?.optString("categoryId") == "chat_reply" ||
        chatPayload?.optString("type") == "chat_unread" ||
        chatPayload?.optString("type") == "chat_mention"
    if (isChatReply) {
      val chatTitle =
        content.title?.takeIf { it.isNotBlank() }
          ?: chatPayload?.optString("title")?.takeIf { it.isNotBlank() }
          ?: chatPayload?.optString("senderName")?.takeIf { it.isNotBlank() }
      val chatBody =
        content.text?.takeIf { it.isNotBlank() }
          ?: chatPayload?.optString("message")?.takeIf { it.isNotBlank() }
          ?: chatPayload?.optString("preview")?.takeIf { it.isNotBlank() }
      if (!chatTitle.isNullOrBlank()) builder.setContentTitle(chatTitle)
      if (!chatBody.isNullOrBlank()) {
        builder.setContentText(chatBody)
        builder.setStyle(NotificationCompat.BigTextStyle().bigText(chatBody))
      }
      if (notificationContent.categoryId.isNullOrBlank()) {
        addActionsToBuilder(builder, "chat_reply")
      }
    }`;

  return src.replace(needle, inject);
}

function patchFile(filePath, apply, missingLabel, marker) {
  if (!fs.existsSync(filePath)) {
    console.warn(`[withChatNotificationActions] ${missingLabel} not found`);
    return;
  }
  const src = fs.readFileSync(filePath, 'utf8');
  const next = apply(src);
  if (next === src) {
    if (!src.includes(marker)) {
      console.warn(`[withChatNotificationActions] Could not patch ${missingLabel}`);
    }
    return;
  }
  fs.writeFileSync(filePath, next);
  console.log(`[withChatNotificationActions] Patched ${missingLabel}`);
}

function patchRemoteNotificationContent(projectRoot) {
  patchFile(
    path.join(
      projectRoot,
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
    ),
    applyRemoteNotificationContentPatch,
    'RemoteNotificationContent.kt',
    CONTENT_PATCH_MARKER,
  );
}

function patchChannelTrigger(projectRoot) {
  patchFile(
    path.join(
      projectRoot,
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
    ),
    applyChannelPatch,
    'FirebaseNotificationTrigger.kt',
    CHANNEL_PATCH_MARKER,
  );
}

function patchTagIdentifier(projectRoot) {
  patchFile(
    path.join(
      projectRoot,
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
    ),
    applyTagPatch,
    'FirebaseMessagingDelegate.kt',
    TAG_PATCH_MARKER,
  );
}

function patchBuilder(projectRoot) {
  patchFile(
    path.join(
      projectRoot,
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
    ),
    applyBuilderPatch,
    'ExpoNotificationBuilder.kt',
    BUILDER_PATCH_MARKER,
  );
}

const withChatNotificationActions = (config) =>
  withDangerousMod(config, [
    'android',
    async (config) => {
      const root = config.modRequest.projectRoot;
      patchRemoteNotificationContent(root);
      patchChannelTrigger(root);
      patchTagIdentifier(root);
      patchBuilder(root);
      return config;
    },
  ]);

module.exports = withChatNotificationActions;
module.exports.applyRemoteNotificationContentPatch = applyRemoteNotificationContentPatch;
module.exports.applyChannelPatch = applyChannelPatch;
module.exports.applyBuilderPatch = applyBuilderPatch;
module.exports.applyTagPatch = applyTagPatch;
module.exports.BUILDER_PATCH_MARKER = BUILDER_PATCH_MARKER;
module.exports.CONTENT_PATCH_MARKER = CONTENT_PATCH_MARKER;
module.exports.CHANNEL_PATCH_MARKER = CHANNEL_PATCH_MARKER;
module.exports.TAG_PATCH_MARKER = TAG_PATCH_MARKER;
