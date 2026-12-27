package com.teamcoach.apkinstaller

import android.content.Context
import org.json.JSONObject
import java.io.File

internal object ApkDownloadStore {
  private const val PREFS = "sacred-apk-download"
  private const val KEY_STATUS = "status"
  private const val KEY_PROGRESS = "progress"
  private const val KEY_URL = "url"
  private const val KEY_VERSION = "version"
  private const val KEY_DEST = "dest"
  private const val KEY_URI = "uri"
  private const val KEY_ERROR = "error"

  const val IDLE = "idle"
  const val RUNNING = "running"
  const val DONE = "done"
  const val FAILED = "failed"

  data class State(
    val status: String,
    val progress: Double,
    val url: String?,
    val version: String?,
    val dest: String?,
    val uri: String?,
    val error: String?,
  )

  fun read(context: Context): State {
    val prefs = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    return State(
      status = prefs.getString(KEY_STATUS, IDLE) ?: IDLE,
      progress = prefs.getFloat(KEY_PROGRESS, 0f).toDouble(),
      url = prefs.getString(KEY_URL, null),
      version = prefs.getString(KEY_VERSION, null),
      dest = prefs.getString(KEY_DEST, null),
      uri = prefs.getString(KEY_URI, null),
      error = prefs.getString(KEY_ERROR, null),
    )
  }

  fun markRunning(context: Context, url: String, version: String, dest: File) {
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
      .putString(KEY_STATUS, RUNNING)
      .putFloat(KEY_PROGRESS, 0f)
      .putString(KEY_URL, url)
      .putString(KEY_VERSION, version)
      .putString(KEY_DEST, dest.absolutePath)
      .remove(KEY_URI)
      .remove(KEY_ERROR)
      .apply()
  }

  fun markProgress(context: Context, progress: Double) {
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
      .putString(KEY_STATUS, RUNNING)
      .putFloat(KEY_PROGRESS, progress.toFloat().coerceIn(0f, 1f))
      .apply()
  }

  fun markDone(context: Context, dest: File, version: String, url: String) {
    val uri = ApkFiles.fileUri(dest)
    writeMeta(dest.parentFile, version, url, uri)
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
      .putString(KEY_STATUS, DONE)
      .putFloat(KEY_PROGRESS, 1f)
      .putString(KEY_URL, url)
      .putString(KEY_VERSION, version)
      .putString(KEY_DEST, dest.absolutePath)
      .putString(KEY_URI, uri)
      .remove(KEY_ERROR)
      .apply()
  }

  fun markFailed(context: Context, message: String) {
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
      .putString(KEY_STATUS, FAILED)
      .putString(KEY_ERROR, message)
      .apply()
  }

  private fun writeMeta(dir: File?, version: String, url: String, uri: String) {
    if (dir == null) return
    val meta = JSONObject()
      .put("version", version)
      .put("apkUrl", url)
      .put("uri", uri)
    File(dir, ApkFiles.META_NAME).writeText(meta.toString())
  }
}
