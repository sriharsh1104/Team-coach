package com.teamcoach.apkinstaller

import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.RandomAccessFile

class ApkInstallerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ApkInstaller")

    Function("canRequestInstalls") {
      val context = appContext.reactContext ?: return@Function false
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return@Function true
      context.packageManager.canRequestPackageInstalls()
    }

    Function("openInstallPermissionSettings") {
      val context = appContext.reactContext ?: return@Function false
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return@Function false
      val intent = Intent(
        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
        Uri.parse("package:${context.packageName}"),
      ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
      true
    }

    AsyncFunction("installApk") { fileUri: String ->
      val context = appContext.reactContext
        ?: throw IllegalStateException("App is not ready to install the update")
      val path = Uri.parse(fileUri).path
        ?: throw IllegalArgumentException("Invalid APK path")
      val apk = File(path)
      if (!isCompleteApk(apk)) {
        throw IllegalStateException("Downloaded update is incomplete")
      }

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
        !context.packageManager.canRequestPackageInstalls()
      ) {
        val settings = Intent(
          Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
          Uri.parse("package:${context.packageName}"),
        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(settings)
        return@AsyncFunction "permission-required"
      }

      val installer = context.packageManager.packageInstaller
      val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
      params.setAppPackageName(context.packageName)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED)
      }
      val sessionId = installer.createSession(params)
      val session = installer.openSession(sessionId)
      try {
        session.openWrite("sacred-update.apk", 0, apk.length()).use { output ->
          apk.inputStream().use { input -> input.copyTo(output) }
          session.fsync(output)
        }

        val callback = Intent(context, ApkInstallActivity::class.java).apply {
          action = "${context.packageName}.APK_INSTALL_STATUS"
        }
        var flags = PendingIntent.FLAG_UPDATE_CURRENT
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
          flags = flags or PendingIntent.FLAG_MUTABLE
        }
        val pending = PendingIntent.getActivity(context, sessionId, callback, flags)
        session.commit(pending.intentSender)
        "installer-opened"
      } catch (e: Exception) {
        session.abandon()
        throw e
      } finally {
        session.close()
      }
    }
  }

  /** A complete APK is a zip archive: it starts with PK and ends with the central directory. */
  private fun isCompleteApk(file: File): Boolean {
    if (!file.isFile || file.length() < 1024) return false
    RandomAccessFile(file, "r").use { raf ->
      val header = ByteArray(2)
      raf.readFully(header)
      if (header[0] != 'P'.code.toByte() || header[1] != 'K'.code.toByte()) return false

      val length = raf.length()
      val tailSize = minOf(length, 65557L).toInt()
      val tail = ByteArray(tailSize)
      raf.seek(length - tailSize)
      raf.readFully(tail)
      for (i in tail.size - 22 downTo 0) {
        if (tail[i] == 0x50.toByte() &&
          tail[i + 1] == 0x4b.toByte() &&
          tail[i + 2] == 0x05.toByte() &&
          tail[i + 3] == 0x06.toByte()
        ) {
          return true
        }
      }
    }
    return false
  }
}
