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

    Function("startApkDownload") { url: String, destUri: String, version: String ->
      val context = appContext.reactContext ?: return@Function false
      val dest = ApkFiles.fileFromUri(destUri)
      val current = ApkDownloadStore.read(context)
      val sameOffer = current.url == url && current.version == version
      if (current.status == ApkDownloadStore.RUNNING && sameOffer && current.dest == dest.absolutePath) {
        return@Function true
      }
      if (current.status != ApkDownloadStore.RUNNING) {
        dest.parentFile?.mkdirs()
        val reusable = sameOffer && ApkFiles.isReusableUpdate(context, dest, version)
        if (!reusable) {
          if (dest.exists()) dest.delete()
          File(dest.parentFile, ApkFiles.PART_NAME).let { part ->
            if (part.exists()) part.delete()
          }
        }
      }
      ApkDownloadStore.markRunning(context, url, version, dest)
      val intent = Intent(context, ApkDownloadService::class.java).apply {
        action = ApkDownloadService.ACTION_START
        putExtra(ApkDownloadService.EXTRA_URL, url)
        putExtra(ApkDownloadService.EXTRA_DEST, dest.absolutePath)
        putExtra(ApkDownloadService.EXTRA_VERSION, version)
      }
      try {
        if (Build.VERSION.SDK_INT >= 26) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
        true
      } catch (_: Exception) {
        ApkDownloadStore.markFailed(context, "could not start background download")
        false
      }
    }

    Function("getApkDownloadState") {
      val context = appContext.reactContext ?: return@Function idleState()
      val state = ApkDownloadStore.read(context)
      mapOf(
        "status" to state.status,
        "progress" to state.progress,
        "url" to state.url,
        "version" to state.version,
        "uri" to state.uri,
        "error" to state.error,
      )
    }

    Function("getApkArchiveVersion") { fileUri: String ->
      val context = appContext.reactContext ?: return@Function null
      val apk = ApkFiles.fileFromUri(fileUri)
      ApkFiles.archiveVersionName(context, apk)
    }

    AsyncFunction("installApk") { fileUri: String ->
      val context = appContext.reactContext
        ?: throw IllegalStateException("App is not ready to install the update")
      val path = Uri.parse(fileUri).path
        ?: throw IllegalArgumentException("Invalid APK path")
      val apk = File(path)
      if (!ApkFiles.isCompleteApk(apk)) {
        throw IllegalStateException("Downloaded update is incomplete")
      }
      if (!ApkFiles.isNewerThanInstalled(context, apk)) {
        throw IllegalStateException("Downloaded update is not newer than the installed app")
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

  private fun idleState(): Map<String, Any?> = mapOf(
    "status" to ApkDownloadStore.IDLE,
    "progress" to 0.0,
    "url" to null,
    "version" to null,
    "uri" to null,
    "error" to null,
  )
}
