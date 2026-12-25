package com.teamcoach.apkinstaller

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.os.Bundle
import android.util.Log

/**
 * Target of the PackageInstaller session callback. When Android needs the
 * user to confirm the update, the confirmation intent is started from here.
 */
class ApkInstallActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    handle(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    handle(intent)
  }

  private fun handle(intent: Intent?) {
    if (intent == null) {
      finish()
      return
    }
    val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
    when (status) {
      PackageInstaller.STATUS_PENDING_USER_ACTION -> {
        val confirm = confirmationIntent(intent)
        if (confirm == null) {
          Log.e(TAG, "Install confirmation intent missing")
        } else {
          try {
            confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(confirm)
          } catch (e: Exception) {
            Log.e(TAG, "Could not open install confirmation", e)
          }
        }
      }
      PackageInstaller.STATUS_SUCCESS -> Log.i(TAG, "Update installed")
      else -> {
        val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)
        Log.e(TAG, "Update install failed: status=$status message=$message")
      }
    }
    finish()
  }

  private fun confirmationIntent(intent: Intent): Intent? {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
    } else {
      @Suppress("DEPRECATION")
      intent.getParcelableExtra(Intent.EXTRA_INTENT)
    }
  }

  companion object {
    private const val TAG = "ApkInstaller"
  }
}
