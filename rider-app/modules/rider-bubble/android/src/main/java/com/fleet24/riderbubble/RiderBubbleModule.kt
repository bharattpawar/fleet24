package com.fleet24.riderbubble

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.view.WindowManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * A small floating button shown while an online rider has another app open.
 *
 * Some phones (Infinix, Tecno, itel) freeze an app seconds after it leaves the screen, even with a
 * location service running. They leave apps with a floating window alone, so this keeps the
 * rider's location updates going, and one tap brings the rider back to Fleet24.
 *
 * It also sends "onTick" while the app is in the background: React Native stops its own timers there,
 * and Android delays the jobs that background location tasks wait for.
 */
class RiderBubbleModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private val main = Handler(Looper.getMainLooper())
  private var bubble: RiderBubble? = null
  private var enabled = false
  private var keepAwake = false
  private var inForeground = true
  private var tickMs = 0L
  private var wakeLock: PowerManager.WakeLock? = null

  private val tick = object : Runnable {
    override fun run() {
      sendEvent("onTick")
      main.postDelayed(this, tickMs)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("RiderBubble")

    Events("onTick")

    Function("hasPermission") { Settings.canDrawOverlays(context) }

    Function("openPermissionSettings") {
      context.startActivity(
        Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}"))
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      )
    }

    /**
     * 0 turns it off. A delivery also keeps the screen from switching itself off, in this app and
     * behind others: with the screen off, Infinix phones freeze the app even with a floating window.
     * The processor stays on too, for phones that do let the app run then.
     */
    Function("setMode") { intervalMs: Int, isDelivering: Boolean ->
      main.post {
        enabled = intervalMs > 0
        tickMs = intervalMs.toLong()
        keepAwake = isDelivering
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
        enabled = false
        update()
        bubble?.hide()
        bubble = null
      }
    }
  }

  /** Main thread only. */
  private fun update() {
    main.removeCallbacks(tick)
    if (enabled && !inForeground) main.postDelayed(tick, tickMs)
    holdWakeLock(enabled && keepAwake && !inForeground)
    keepScreenOn(enabled && keepAwake)

    val context = appContext.reactContext?.applicationContext ?: return
    if (enabled && !inForeground && Settings.canDrawOverlays(context)) {
      val current = bubble ?: RiderBubble(context).also { bubble = it }
      current.show(keepAwake)
    } else {
      bubble?.hide()
    }
  }

  private fun keepScreenOn(keep: Boolean) {
    val window = appContext.currentActivity?.window ?: return
    if (keep) {
      window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    } else {
      window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
  }

  private fun holdWakeLock(hold: Boolean) {
    if (!hold) {
      wakeLock?.let { if (it.isHeld) it.release() }
      wakeLock = null
      return
    }
    if (wakeLock?.isHeld == true) return
    val power = appContext.reactContext?.applicationContext?.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
    wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Fleet24:delivery").apply {
      setReferenceCounted(false)
      acquire(MAX_DELIVERY_MS)
    }
  }

  private companion object {
    /** Released by the system after this even if the app never gets to it. */
    const val MAX_DELIVERY_MS = 2 * 60 * 60 * 1000L
  }
}
