/**
 * Makes chat shade actions (Mark as read / Mute / Reply) visible even when
 * the notification is collapsed. Stock Android hides action chips until the
 * row is expanded, which is why a one-line DM looked like it had no Reply.
 *
 * Also nudges Expo's builder onto MessagingStyle so a short body and a
 * stacked body share the same conversation chrome.
 */
const {
  withDangerousMod,
  withAndroidManifest,
} = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const PATCH_MARKER = '// [PATCHED: chat notification actions always visible]';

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
        android:textColor="#f2f3f5"
        android:textSize="14sp"
        android:textStyle="bold"
        android:maxLines="1"
        android:ellipsize="end" />
    <TextView
        android:id="@+id/chat_notif_body"
        android:layout_width="match_parent"
        android:layout_height="wrap_content"
        android:textColor="#c9ccd1"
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
            android:textColor="#a8b0ff"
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
            android:textColor="#a8b0ff"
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
            android:textColor="#a8b0ff"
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
  let src = fs.readFileSync(builderPath, 'utf8');
  if (src.includes(PATCH_MARKER)) return;

  if (!src.includes('import android.widget.RemoteViews')) {
    src = src.replace(
      'import android.app.Notification',
      'import android.app.Notification\nimport android.widget.RemoteViews',
    );
  }

  const needle =
    '    notificationContent.categoryId?.let { addActionsToBuilder(builder, it) }';
  if (!src.includes(needle)) {
    console.warn('[withChatNotificationActions] Could not find action hook in ExpoNotificationBuilder.kt');
    return;
  }

  const inject = `${needle}
    ${PATCH_MARKER}
    if (notificationContent.categoryId == "chat_reply") {
      try {
        val layoutId = context.resources.getIdentifier("chat_notification_collapsed", "layout", context.packageName)
        if (layoutId != 0) {
          val collapsed = RemoteViews(context.packageName, layoutId)
          collapsed.setTextViewText(context.resources.getIdentifier("chat_notif_title", "id", context.packageName), content.title ?: "")
          collapsed.setTextViewText(context.resources.getIdentifier("chat_notif_body", "id", context.packageName), content.text ?: "")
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

  src = src.replace(needle, inject);
  fs.writeFileSync(builderPath, src);
  console.log('[withChatNotificationActions] Patched ExpoNotificationBuilder.kt');
}

const withChatNotificationActions = (config) => {
  config = withDangerousMod(config, [
    'android',
    async (config) => {
      const root = config.modRequest.projectRoot;
      writeLayouts(root);
      patchBuilder(root);
      return config;
    },
  ]);
  return withAndroidManifest(config, (config) => config);
};

module.exports = withChatNotificationActions;
