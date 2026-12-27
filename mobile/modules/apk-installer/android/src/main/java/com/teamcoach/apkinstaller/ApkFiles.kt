package com.teamcoach.apkinstaller

import android.net.Uri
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
}
