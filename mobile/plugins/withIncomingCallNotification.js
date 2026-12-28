/**
 * WhatsApp-style incoming 1-on-1 call on Android when the app is in the
 * background, locked, or killed.
 *
 * The backend sends the direct-call push data-only on Android, so
 * expo-notifications builds it in-process. This plugin turns that push into
 * a call notification: phone ringtone on loop (FLAG_INSISTENT), full-screen
 * intent over the lock screen, Decline / Answer actions, 45s timeout.
 *
 * All three intents are `teamcoach://voice/direct?...&ring=1` deep links.
 * MainActivity lets those show over the keyguard until the activity stops.
 */
const { withDangerousMod, withMainActivity } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const CALL_CHANNEL_ID = 'incoming-calls';
const RING_TIMEOUT_MS = 45000;
const BUILDER_PATCH_MARKER = '// [PATCHED: incoming call full-screen ring]';
const ACTIVITY_PATCH_MARKER = '// [PATCHED: incoming call over lock screen]';

function applyIncomingCallBuilderPatch(src) {
  if (src.includes(BUILDER_PATCH_MARKER)) return src;

  const needle = `      builder.setLargeIcon(largeIcon)
    }
    return builder.build()
  }
`;
  if (!src.includes(needle)) return src;

  return src.replace(
    needle,
    `      builder.setLargeIcon(largeIcon)
    }
    ${BUILDER_PATCH_MARKER}
    val incomingCall = incomingCallData(content.body)
    if (incomingCall != null) {
      applyIncomingCallStyle(builder, incomingCall)
      return builder.build().apply { flags = flags or Notification.FLAG_INSISTENT }
    }
    return builder.build()
  }

  private fun incomingCallData(body: org.json.JSONObject?): org.json.JSONObject? {
    if (body == null) return null
    return listOfNotNull(body, body.optJSONObject("data")).firstOrNull {
      it.optString("type") == "voice_invite" &&
        it.optString("voiceRoom") == "direct" &&
        it.optString("peerId").isNotBlank()
    }
  }

  private fun applyIncomingCallStyle(
    builder: NotificationCompat.Builder,
    call: org.json.JSONObject
  ) {
    val peerId = call.optString("peerId")
    val peerName = call.optString("peerName").takeIf { it.isNotBlank() }
      ?: notificationContent.title?.takeIf { it.isNotBlank() }
      ?: "Call"
    val video = call.optString("video") == "1" || call.optBoolean("video", false)
    val ringtone = android.media.RingtoneManager.getDefaultUri(
      android.media.RingtoneManager.TYPE_RINGTONE
    )
    val vibration = longArrayOf(0, 1000, 800, 1000, 800)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = context.getSystemService(android.app.NotificationManager::class.java)
      if (manager != null && manager.getNotificationChannel("${CALL_CHANNEL_ID}") == null) {
        val channel = android.app.NotificationChannel(
          "${CALL_CHANNEL_ID}",
          "Incoming Calls",
          android.app.NotificationManager.IMPORTANCE_HIGH
        )
        channel.setSound(
          ringtone,
          android.media.AudioAttributes.Builder()
            .setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
        )
        channel.enableVibration(true)
        channel.vibrationPattern = vibration
        channel.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        manager.createNotificationChannel(channel)
      }
      builder.setChannelId("${CALL_CHANNEL_ID}")
    } else {
      builder.setSound(ringtone, android.media.AudioManager.STREAM_RING)
      builder.setVibrate(vibration)
    }

    fun callIntent(action: String?, requestOffset: Int): android.app.PendingIntent {
      val uri = android.net.Uri.Builder()
        .scheme("teamcoach")
        .authority("voice")
        .appendPath("direct")
        .appendQueryParameter("peerId", peerId)
        .appendQueryParameter("peerName", peerName)
        .appendQueryParameter("video", if (video) "1" else "0")
        .appendQueryParameter("ring", "1")
        .apply { if (action != null) appendQueryParameter("action", action) }
        .build()
      val intent = android.content.Intent(android.content.Intent.ACTION_VIEW, uri)
        .setPackage(context.packageName)
        .addFlags(
          android.content.Intent.FLAG_ACTIVITY_NEW_TASK or
            android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP
        )
      return android.app.PendingIntent.getActivity(
        context,
        peerId.hashCode() * 31 + requestOffset,
        intent,
        android.app.PendingIntent.FLAG_UPDATE_CURRENT or
          android.app.PendingIntent.FLAG_IMMUTABLE
      )
    }

    val ring = callIntent(null, 0)
    builder.setContentTitle(peerName)
    builder.setContentText(if (video) "Incoming video call" else "Incoming voice call")
    builder.setStyle(null)
    builder.setCategory(NotificationCompat.CATEGORY_CALL)
    builder.setPriority(NotificationCompat.PRIORITY_MAX)
    builder.setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
    builder.setOngoing(true)
    builder.setAutoCancel(false)
    builder.setTimeoutAfter(${RING_TIMEOUT_MS}L)
    builder.setContentIntent(ring)
    builder.setFullScreenIntent(ring, true)
    builder.addAction(0, "Decline", callIntent("decline", 1))
    builder.addAction(0, if (video) "Answer Video" else "Answer", callIntent("accept", 2))
  }
`,
  );
}

const ACTIVITY_IMPORTS = [
  'import android.app.NotificationManager',
  'import android.content.Intent',
  'import android.view.WindowManager',
];

function applyIncomingCallActivityPatch(src) {
  if (src.includes(ACTIVITY_PATCH_MARKER)) return src;
  if (!/super\.onCreate\([^)]*\)/.test(src)) return src;

  let next = src;
  for (const line of ACTIVITY_IMPORTS) {
    if (!next.includes(line)) {
      next = next.replace(/^(package [^\n]+\n)/m, `$1\n${line}`);
    }
  }
  next = next.replace(
    /(super\.onCreate\([^)]*\)\n)/,
    `$1    handleIncomingCallIntent(intent)\n`,
  );

  const members = `
  ${ACTIVITY_PATCH_MARKER}
  private var showingCallOverLock = false

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    handleIncomingCallIntent(intent)
  }

  override fun onStop() {
    super.onStop()
    if (!showingCallOverLock) return
    showingCallOverLock = false
    setCallOverLock(false)
  }

  private fun handleIncomingCallIntent(intent: Intent?) {
    val uri = intent?.data ?: return
    if (uri.scheme != "teamcoach" || uri.host != "voice" || uri.path != "/direct") return
    if (uri.getQueryParameter("ring") != "1") return
    // Answer / Decline: JS takes over, so silence the ringing tray entry now.
    if (uri.getQueryParameter("action") != null) cancelIncomingCallNotifications()
    showingCallOverLock = true
    setCallOverLock(true)
  }

  private fun setCallOverLock(on: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(on)
      setTurnScreenOn(on)
      return
    }
    val flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
      WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
    if (on) window.addFlags(flags) else window.clearFlags(flags)
  }

  private fun cancelIncomingCallNotifications() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(NotificationManager::class.java) ?: return
    manager.activeNotifications
      .filter { it.notification.channelId == "${CALL_CHANNEL_ID}" }
      .forEach { manager.cancel(it.tag, it.id) }
  }
}
`;
  return next.replace(/\}\s*$/, members);
}

const BUILDER_PATH = [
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
];

function patchBuilder(projectRoot) {
  const filePath = path.join(projectRoot, ...BUILDER_PATH);
  if (!fs.existsSync(filePath)) {
    console.warn('[withIncomingCallNotification] ExpoNotificationBuilder.kt not found');
    return;
  }
  const src = fs.readFileSync(filePath, 'utf8');
  const next = applyIncomingCallBuilderPatch(src);
  if (next === src) {
    if (!src.includes(BUILDER_PATCH_MARKER)) {
      console.warn('[withIncomingCallNotification] Could not patch ExpoNotificationBuilder.kt');
    }
    return;
  }
  fs.writeFileSync(filePath, next);
  console.log('[withIncomingCallNotification] Patched ExpoNotificationBuilder.kt');
}

const withIncomingCallNotification = (config) => {
  config = withDangerousMod(config, [
    'android',
    async (cfg) => {
      patchBuilder(cfg.modRequest.projectRoot);
      return cfg;
    },
  ]);
  return withMainActivity(config, (cfg) => {
    if (cfg.modResults.language !== 'kt') {
      throw new Error('withIncomingCallNotification expects a Kotlin MainActivity');
    }
    const next = applyIncomingCallActivityPatch(cfg.modResults.contents);
    if (!next.includes(ACTIVITY_PATCH_MARKER)) {
      throw new Error('withIncomingCallNotification: could not patch MainActivity.kt');
    }
    cfg.modResults.contents = next;
    return cfg;
  });
};

module.exports = withIncomingCallNotification;
module.exports.applyIncomingCallBuilderPatch = applyIncomingCallBuilderPatch;
module.exports.applyIncomingCallActivityPatch = applyIncomingCallActivityPatch;
module.exports.BUILDER_PATCH_MARKER = BUILDER_PATCH_MARKER;
module.exports.ACTIVITY_PATCH_MARKER = ACTIVITY_PATCH_MARKER;
module.exports.CALL_CHANNEL_ID = CALL_CHANNEL_ID;
