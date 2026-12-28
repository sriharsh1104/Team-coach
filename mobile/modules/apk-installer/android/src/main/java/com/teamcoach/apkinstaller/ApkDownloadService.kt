package com.teamcoach.apkinstaller

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Downloads the in-app APK update as a foreground service so the transfer
 * keeps going when the user switches apps or turns the screen off. The JS
 * runtime can freeze in those states; this service owns the network read,
 * the wake lock, and the on-disk file.
 */
class ApkDownloadService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null
  private val working = AtomicBoolean(false)
  @Volatile private var cancelled = false

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      cancelled = true
      shutDown()
      return START_NOT_STICKY
    }

    val stored = ApkDownloadStore.read(this)
    val url = intent?.getStringExtra(EXTRA_URL) ?: stored.url
    val destPath = intent?.getStringExtra(EXTRA_DEST) ?: stored.dest
    val version = intent?.getStringExtra(EXTRA_VERSION) ?: stored.version ?: "pending"
    if (url.isNullOrBlank() || destPath.isNullOrBlank()) {
      stopSelf()
      return START_NOT_STICKY
    }

    startInForeground(
      buildNotification(
        "Downloading Update",
        "Sacred Team Coach is updating in the background",
        indeterminate = true,
      ),
    )
    acquireWakeLock()

    if (working.compareAndSet(false, true)) {
      cancelled = false
      Thread({
        try {
          runDownload(url, File(destPath), version)
        } finally {
          working.set(false)
          if (!cancelled) shutDown()
        }
      }, "sacred-apk-download").start()
    }
    // If the OS restarts us after a kill, extras (or stored prefs) resume
    // the same file instead of starting from zero.
    return START_REDELIVER_INTENT
  }

  private fun runDownload(url: String, dest: File, version: String) {
    dest.parentFile?.mkdirs()
    val stored = ApkDownloadStore.read(this)
    // startApkDownload writes the *requested* version into prefs before this
    // service runs, so stored.version cannot prove dest is the new APK.
    // GitHub also keeps the same download URL across builds. Reuse dest only
    // when the archive itself reports the offered version.
    if (stored.url == url && ApkFiles.isReusableUpdate(this, dest, version)) {
      ApkDownloadStore.markDone(this, dest, version, url)
      notifyProgress("Update Ready", "Open the app to install.", 100, ongoing = false)
      return
    }
    if (dest.exists() && !ApkFiles.isReusableUpdate(this, dest, version)) {
      dest.delete()
    }
    val part = File(dest.parentFile, ApkFiles.PART_NAME)
    var lastError = "download failed"
    repeat(MAX_ATTEMPTS) { attempt ->
      if (cancelled) return
      try {
        downloadToPart(url, part)
        if (!ApkFiles.isCompleteApk(part)) {
          part.delete()
          throw IllegalStateException("downloaded update is empty")
        }
        if (dest.exists()) dest.delete()
        if (!part.renameTo(dest)) {
          part.copyTo(dest, overwrite = true)
          part.delete()
        }
        if (!ApkFiles.isCompleteApk(dest)) {
          dest.delete()
          throw IllegalStateException("downloaded update is empty")
        }
        val archived = ApkFiles.archiveVersionName(this, dest)
        if (archived != null && archived != version) {
          dest.delete()
          throw IllegalStateException("downloaded update version mismatch")
        }
        ApkDownloadStore.markDone(this, dest, version, url)
        notifyProgress("Update Ready", "Open the app to install.", 100, ongoing = false)
        return
      } catch (err: Exception) {
        lastError = err.message ?: "download failed"
        Log.w(TAG, "APK download attempt ${attempt + 1} failed: $lastError")
        if (attempt < MAX_ATTEMPTS - 1 && !cancelled) {
          try {
            Thread.sleep(1500L * (attempt + 1))
          } catch (_: InterruptedException) {
            return
          }
        }
      }
    }
    if (!cancelled) {
      ApkDownloadStore.markFailed(this, lastError)
      notifyProgress("Update Download Failed", "Open the app to try again.", 0, ongoing = false)
    }
  }

  private fun downloadToPart(url: String, part: File) {
    var existing = if (part.exists()) part.length() else 0L
    var connection = open(url, existing)
    try {
      var code = connection.responseCode
      // A 200 after a Range request means the server ignored resume — start over.
      if (existing > 0L && code == HttpURLConnection.HTTP_OK) {
        connection.disconnect()
        part.delete()
        existing = 0L
        connection = open(url, 0L)
        code = connection.responseCode
      }
      if (code != HttpURLConnection.HTTP_OK && code != HttpURLConnection.HTTP_PARTIAL) {
        throw IllegalStateException("download failed ($code)")
      }

      val remaining = connection.contentLengthLong.coerceAtLeast(0L)
      val total = when {
        code == HttpURLConnection.HTTP_PARTIAL && remaining > 0L -> existing + remaining
        remaining > 0L -> remaining
        else -> -1L
      }
      var written = existing
      connection.inputStream.use { input ->
        FileOutputStream(part, existing > 0L).use { output ->
          val buf = ByteArray(64 * 1024)
          var lastNotify = 0L
          while (true) {
            if (cancelled) throw InterruptedException("cancelled")
            val n = input.read(buf)
            if (n < 0) break
            output.write(buf, 0, n)
            written += n
            val now = System.currentTimeMillis()
            if (now - lastNotify >= 400L) {
              lastNotify = now
              publishProgress(written, total)
            }
          }
          output.fd.sync()
        }
      }
      publishProgress(written, if (total > 0L) total else written)
    } finally {
      connection.disconnect()
    }
  }

  private fun publishProgress(written: Long, total: Long) {
    val fraction = if (total > 0L) (written.toDouble() / total.toDouble()).coerceIn(0.0, 1.0) else 0.0
    ApkDownloadStore.markProgress(this, fraction)
    val percent = if (total > 0L) (fraction * 100).toInt() else 0
    val text =
      if (total > 0L) "Updating in the background · $percent%"
      else "Updating in the background…"
    notifyProgress("Downloading Update", text, percent, ongoing = true, indeterminate = total <= 0L)
  }

  private fun open(url: String, rangeStart: Long): HttpURLConnection {
    var current = url
    repeat(MAX_REDIRECTS) {
      val conn = (URL(current).openConnection() as HttpURLConnection).apply {
        instanceFollowRedirects = false
        connectTimeout = 20_000
        readTimeout = 30_000
        useCaches = false
        setRequestProperty("User-Agent", USER_AGENT)
        setRequestProperty("Accept", "*/*")
        if (rangeStart > 0L) setRequestProperty("Range", "bytes=$rangeStart-")
      }
      val code = conn.responseCode
      if (code in REDIRECT_CODES) {
        val next = conn.getHeaderField("Location")
        conn.disconnect()
        if (next.isNullOrBlank()) throw IllegalStateException("download redirect missing")
        current = URL(URL(current), next).toString()
      } else {
        return conn
      }
    }
    throw IllegalStateException("too many download redirects")
  }

  private fun startInForeground(notification: Notification) {
    try {
      if (Build.VERSION.SDK_INT >= 29) {
        startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
      } else {
        startForeground(NOTIF_ID, notification)
      }
    } catch (_: Exception) {
      try {
        startForeground(NOTIF_ID, notification)
      } catch (err: Exception) {
        Log.e(TAG, "Could not keep the update download in the foreground", err)
      }
    }
  }

  private fun notifyProgress(
    title: String,
    text: String,
    percent: Int,
    ongoing: Boolean,
    indeterminate: Boolean = false,
  ) {
    val manager = getSystemService(NotificationManager::class.java)
    manager.notify(NOTIF_ID, buildNotification(title, text, percent, ongoing, indeterminate))
  }

  private fun buildNotification(
    title: String,
    text: String,
    percent: Int = 0,
    ongoing: Boolean = true,
    indeterminate: Boolean = false,
  ): Notification {
    val manager = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26) {
      val channel = NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_DEFAULT)
      channel.setShowBadge(false)
      manager.createNotificationChannel(channel)
    }
    val launch = packageManager.getLaunchIntentForPackage(packageName)?.apply {
      addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    }
    val open = launch?.let {
      PendingIntent.getActivity(
        this,
        0,
        it,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    }
    return NotificationCompat.Builder(this, CHANNEL)
      .setContentTitle(title)
      .setContentText(text)
      .setSmallIcon(android.R.drawable.stat_sys_download)
      .setOngoing(ongoing)
      .setOnlyAlertOnce(true)
      .setProgress(100, percent.coerceIn(0, 100), indeterminate)
      .setCategory(NotificationCompat.CATEGORY_PROGRESS)
      .setContentIntent(open)
      .build()
  }

  private fun acquireWakeLock() {
    if (wakeLock?.isHeld == true) return
    val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "sacred:apk-update").apply {
      setReferenceCounted(false)
      acquire(MAX_MS)
    }
  }

  private fun shutDown() {
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
    if (Build.VERSION.SDK_INT >= 24) {
      stopForeground(STOP_FOREGROUND_DETACH)
    } else {
      @Suppress("DEPRECATION")
      stopForeground(false)
    }
    stopSelf()
  }

  override fun onDestroy() {
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
    super.onDestroy()
  }

  companion object {
    const val ACTION_START = "com.teamcoach.apkinstaller.DOWNLOAD_START"
    const val ACTION_STOP = "com.teamcoach.apkinstaller.DOWNLOAD_STOP"
    const val EXTRA_URL = "url"
    const val EXTRA_DEST = "dest"
    const val EXTRA_VERSION = "version"
    private const val TAG = "ApkDownload"
    private const val CHANNEL = "sacred-update-download"
    private const val NOTIF_ID = 4112
    private const val MAX_ATTEMPTS = 4
    private const val MAX_REDIRECTS = 8
    private const val MAX_MS = 45L * 60L * 1000L
    private const val USER_AGENT = "SacredTeamCoach-Android"
    private val REDIRECT_CODES = setOf(301, 302, 303, 307, 308)
  }
}
