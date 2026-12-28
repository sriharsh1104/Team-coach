package com.teamcoach.apkinstaller

import android.content.Context
import android.content.pm.PackageInfo
import android.net.Uri
import android.os.Build
import java.io.File
import java.io.RandomAccessFile

internal object ApkFiles {
  const val APK_NAME = "sacred-update.apk"
  const val PART_NAME = "sacred-update.apk.part"
  const val META_NAME = "sacred-update.json"

  fun fileFromUri(uriOrPath: String): File {
    val path = if (uriOrPath.startsWith("file:")) {
      Uri.parse(uriOrPath).path
    } else {
      uriOrPath
    } ?: throw IllegalArgumentException("Invalid APK path")
    return File(path)
  }

  fun fileUri(file: File): String = Uri.fromFile(file).toString()

  /** A complete APK is a zip archive: it starts with PK and ends with the central directory. */
  fun isCompleteApk(file: File): Boolean {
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

  fun archiveInfo(context: Context, file: File): PackageInfo? {
    if (!file.isFile) return null
    return try {
      val flags = 0
      val info = context.packageManager.getPackageArchiveInfo(file.absolutePath, flags) ?: return null
      info.applicationInfo?.sourceDir = file.absolutePath
      info.applicationInfo?.publicSourceDir = file.absolutePath
      info
    } catch (_: Exception) {
      null
    }
  }

  fun archiveVersionName(context: Context, file: File): String? =
    archiveInfo(context, file)?.versionName?.trim()?.takeIf { it.isNotEmpty() }

  fun archiveVersionCode(info: PackageInfo): Long =
    if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else info.versionCode.toLong()

  fun installedVersionCode(context: Context): Long {
    val info = context.packageManager.getPackageInfo(context.packageName, 0)
    return archiveVersionCode(info)
  }

  /**
   * Reuse a file already on disk only when it is a complete APK for this
   * package and this offered version. A leftover APK from the previous
   * update must be downloaded again — GitHub keeps the same download URL.
   */
  fun isReusableUpdate(context: Context, file: File, version: String): Boolean {
    if (!isCompleteApk(file)) return false
    val archived = archiveVersionName(context, file) ?: return false
    return archived == version
  }

  fun isNewerThanInstalled(context: Context, file: File): Boolean {
    val archive = archiveInfo(context, file) ?: return false
    if (archive.packageName != null && archive.packageName != context.packageName) return false
    return archiveVersionCode(archive) > installedVersionCode(context)
  }
}
