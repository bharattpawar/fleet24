package com.fleet24.riderbubble

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * A small floating button shown while an online rider has another app open.
 *
 * Some phones (Infinix, Tecno, itel) freeze an app seconds after it leaves the screen, even with a
 * location service running. They leave apps with a floating window alone, so this keeps the
 * rider's location updates going, and one tap brings the rider back to Fleet24.
 */
class RiderBubbleModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private val main = Handler(Looper.getMainLooper())
  private var bubble: RiderBubble? = null
  private var enabled = false
  private var inForeground = true

  override fun definition() = ModuleDefinition {
    Name("RiderBubble")

    Function("hasPermission") { Settings.canDrawOverlays(context) }

    Function("openPermissionSettings") {
      context.startActivity(
        Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}"))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      )
    }

    Function("setEnabled") { value: Boolean ->
      main.post {
        enabled = value
        update()
      }
    }

    OnActivityEntersForeground {
      main.post {
        inForeground = true
        update()
      }
    }

    OnActivityEntersBackground {
      main.post {
        inForeground = false
        update()
      }
    }

    OnDestroy {
      main.post {
        bubble?.hide()
        bubble = null
      }
    }
  }

  /** Main thread only. */
  private fun update() {
    val appContext = appContext.reactContext?.applicationContext ?: return
    if (enabled && !inForeground && Settings.canDrawOverlays(appContext)) {
      val current = bubble ?: RiderBubble(appContext).also { bubble = it }
      current.show()
    } else {
      bubble?.hide()
    }
  }
}
