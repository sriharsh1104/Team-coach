/**
 * Makes chat shade actions (Mark as read / Mute / Reply) visible even when
 * the notification is collapsed. Stock Android hides action chips until the
 * row is expanded, which is why a one-line DM looked like it had no Reply.
 *
 * Android chat pushes are sent data-only so FCM does not auto-display a
 * notification-message (those never carry category actions). Expo then wraps
 * the JSON we sent inside FCM `data.body`. expo-notifications reads the
 * visible title/body from FCM `data.title` / `data.message`, which are empty
 * on that wrapped payload — the shade kept the actions and dropped the
 * sender's text. This plugin restores title + message from the wrapped JSON
 * and paints the collapsed row with system notification colors.
 */
const {
  withDangerousMod,
  withAndroidManifest,
} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const BUILDER_PATCH_MARKER = '// [PATCHED: chat notification actions always visible]';
const CONTENT_PATCH_MARKER = '// [PATCHED: chat notification body from Expo data]';

const COLLAPSED_LAYOUT = `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="wrap_content"
    android:orientation="vertical"
    android:padding="8dp">
    <TextView
        android:id="@+id/chat_notif_title"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:textColor="?android:attr/textColorPrimary"
        android:textSize="14sp"
        android:textStyle="bold"
        android:maxLines="1"
        android:ellipsize="end" />
    <TextView
        android:id="@+id/chat_notif_body"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:textColor="?android:attr/textColorSecondary"
        android:textSize="13sp"
        android:maxLines="2"
        android:ellipsize="end" />
    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:orientation="horizontal"
        android:paddingTop="6dp">
        <TextView
            android:id="@+id/chat_notif_mark_read"
            android:layout_width="0dp"
            android:layout_height="wrap_content"
            android:layout_weight="1"
            android:gravity="center"
            android:padding="6dp"
            android:text="Mark as read"
            android:textColor="?android:attr/colorAccent"
            android:textSize="12sp"
            android:textStyle="bold" />
        <TextView
            android:id="@+id/chat_notif_mute"
            android:layout_width="0dp"
            android:layout_height="wrap_content"
            android:layout_weight="1"
            android:gravity="center"
            android:padding="6dp"
            android:text="Mute"
            android:textColor="?android:attr/colorAccent"
            android:textSize="12sp"
            android:textStyle="bold" />
        <TextView
            android:id="@+id/chat_notif_reply"
            android:layout_width="0dp"
            android:layout_height="wrap_content"
            android:layout_weight="1"
            android:gravity="center"
            android:padding="6dp"
            android:text="Reply"
            android:textColor="?android:attr/colorAccent"
            android:textSize="12sp"
            android:textStyle="bold" />
    </LinearLayout>
</LinearLayout>
`;

function writeLayouts(projectRoot) {
  const dir = path.join(
    projectRoot,
    'android',
    'app',
    'src',
    'main',
    'res',
    'layout',
  );
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'chat_notification_collapsed.xml'), COLLAPSED_LAYOUT);
}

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
  private fun expoField(key: String): String? =
    notificationData.body?.optString(key)?.takeIf { it.isNotBlank() }

  override val title =
    remoteMessage.notification?.title
      ?: notificationData.title
      ?: expoField("title")
      ?: expoField("senderName")`,
  );
  next = next.replace(
    textNeedle,
    `  override val text =
    remoteMessage.notification?.body
      ?: notificationData.message
      ?: expoField("message")
      ?: expoField("preview")`,
  );
  if (next.includes(categoryNeedle)) {
    next = next.replace(
      categoryNeedle,
      `  override val categoryId =
    notificationData.categoryId
      ?: expoField("categoryId")`,
    );
  }
  return next;
}

function applyBuilderPatch(src) {
  if (src.includes(BUILDER_PATCH_MARKER)) return src;

  let next = src;
  if (!next.includes('import android.widget.RemoteViews')) {
    next = next.replace(
      'import android.app.Notification',
      'import android.app.Notification\nimport android.widget.RemoteViews',
    );
  }

  const needle =
    '    notificationContent.categoryId?.let { addActionsToBuilder(builder, it) }';
  if (!next.includes(needle)) {
    return next;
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
          ?: ""
      val chatBody =
        content.text?.takeIf { it.isNotBlank() }
          ?: chatPayload?.optString("message")?.takeIf { it.isNotBlank() }
          ?: chatPayload?.optString("preview")?.takeIf { it.isNotBlank() }
          ?: ""
      builder.setContentTitle(chatTitle)
      builder.setContentText(chatBody)
      builder.setStyle(NotificationCompat.BigTextStyle().bigText(chatBody))
      if (notificationContent.categoryId.isNullOrBlank()) {
        addActionsToBuilder(builder, "chat_reply")
      }
      try {
        val layoutId = context.resources.getIdentifier("chat_notification_collapsed", "layout", context.packageName)
        if (layoutId != 0) {
          val collapsed = RemoteViews(context.packageName, layoutId)
          collapsed.setTextViewText(context.resources.getIdentifier("chat_notif_title", "id", context.packageName), chatTitle)
          collapsed.setTextViewText(context.resources.getIdentifier("chat_notif_body", "id", context.packageName), chatBody)
          val category = store.getNotificationCategory("chat_reply")
          category?.actions?.forEach { action ->
            val viewIdName = when (action.identifier) {
              "MARK_READ" -> "chat_notif_mark_read"
              "MUTE" -> "chat_notif_mute"
              "REPLY" -> "chat_notif_reply"
              else -> null
            } ?: return@forEach
            val viewId = context.resources.getIdentifier(viewIdName, "id", context.packageName)
            collapsed.setOnClickPendingIntent(
              viewId,
              createNotificationResponseIntent(context, notification, action),
            )
          }
          // Collapsed row shows the three actions. Expanded keeps the
          // system big view so Reply can still open the inline text field.
          builder.setCustomContentView(collapsed)
          builder.setStyle(NotificationCompat.DecoratedCustomViewStyle())
        }
      } catch (e: Exception) {
        android.util.Log.w("expo-notifications", "Chat action layout skipped: \${e.message}")
      }
    }`;

  return next.replace(needle, inject);
}

function patchRemoteNotificationContent(projectRoot) {
  const contentPath = path.join(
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
  );
  if (!fs.existsSync(contentPath)) {
    console.warn('[withChatNotificationActions] RemoteNotificationContent.kt not found');
    return;
  }
  const src = fs.readFileSync(contentPath, 'utf8');
  const next = applyRemoteNotificationContentPatch(src);
  if (next === src) {
    if (!src.includes(CONTENT_PATCH_MARKER)) {
      console.warn('[withChatNotificationActions] Could not find title/body hooks in RemoteNotificationContent.kt');
    }
    return;
  }
  fs.writeFileSync(contentPath, next);
  console.log('[withChatNotificationActions] Patched RemoteNotificationContent.kt');
}

function patchBuilder(projectRoot) {
  const builderPath = path.join(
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
  );
  if (!fs.existsSync(builderPath)) {
    console.warn('[withChatNotificationActions] ExpoNotificationBuilder.kt not found');
    return;
  }
  const src = fs.readFileSync(builderPath, 'utf8');
  const next = applyBuilderPatch(src);
  if (next === src) {
    if (!src.includes(BUILDER_PATCH_MARKER)) {
      console.warn('[withChatNotificationActions] Could not find action hook in ExpoNotificationBuilder.kt');
    }
    return;
  }
  fs.writeFileSync(builderPath, next);
  console.log('[withChatNotificationActions] Patched ExpoNotificationBuilder.kt');
}

const withChatNotificationActions = (config) => {
  config = withDangerousMod(config, [
    'android',
    async (config) => {
      const root = config.modRequest.projectRoot;
      writeLayouts(root);
      patchRemoteNotificationContent(root);
      patchBuilder(root);
      return config;
    },
  ]);
  return withAndroidManifest(config, (config) => config);
};

module.exports = withChatNotificationActions;
module.exports.COLLAPSED_LAYOUT = COLLAPSED_LAYOUT;
module.exports.applyRemoteNotificationContentPatch = applyRemoteNotificationContentPatch;
module.exports.applyBuilderPatch = applyBuilderPatch;
module.exports.BUILDER_PATCH_MARKER = BUILDER_PATCH_MARKER;
module.exports.CONTENT_PATCH_MARKER = CONTENT_PATCH_MARKER;
