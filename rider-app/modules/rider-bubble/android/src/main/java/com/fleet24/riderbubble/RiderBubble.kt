package com.fleet24.riderbubble

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Outline
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.util.Log
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewOutlineProvider
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageView
import kotlin.math.abs
import kotlin.math.roundToInt

/** The round window itself: drag to move it (it settles on the nearer edge), tap to open the app. */
internal class RiderBubble(private val context: Context) {
  private val windows = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
  private val density = context.resources.displayMetrics.density
  private val size = dp(56)
  private var view: View? = null

  private val params = WindowManager.LayoutParams(
    size,
    size,
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    } else {
      @Suppress("DEPRECATION") WindowManager.LayoutParams.TYPE_PHONE
    },
    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
    PixelFormat.TRANSLUCENT
  ).apply {
    gravity = Gravity.TOP or Gravity.START
    x = screenWidth() - size - dp(8)
    y = context.resources.displayMetrics.heightPixels / 3
  }

  fun show(keepScreenOn: Boolean) {
    val keepOn = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
    val flags = if (keepScreenOn) params.flags or keepOn else params.flags and keepOn.inv()
    val changed = flags != params.flags
    params.flags = flags
    view?.let {
      if (changed) windows.updateViewLayout(it, params)
      return
    }
    val created = createView()
    try {
      windows.addView(created, params)
      view = created
    } catch (error: RuntimeException) {
      // The permission can be taken away at any moment; the app works without the bubble.
      Log.w("RiderBubble", "Could not show the bubble", error)
    }
  }

  fun hide() {
    val shown = view ?: return
    view = null
    try {
      windows.removeView(shown)
    } catch (error: IllegalArgumentException) {
      Log.w("RiderBubble", "The bubble was already gone", error)
    }
  }

  private fun createView(): View {
    val icon = ImageView(context).apply {
      setImageDrawable(context.packageManager.getApplicationIcon(context.packageName))
      scaleType = ImageView.ScaleType.CENTER_CROP
      outlineProvider = object : ViewOutlineProvider() {
        override fun getOutline(view: View, outline: Outline) = outline.setOval(0, 0, view.width, view.height)
      }
      clipToOutline = true
    }
    return FrameLayout(context).apply {
      background = GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        setColor(Color.parseColor("#D9F078")) // Fleet24 lime ring
      }
      contentDescription = "Open Fleet24 Rider"
      isClickable = true
      setOnClickListener { openApp() }
      val ring = dp(3)
      addView(icon, FrameLayout.LayoutParams(size - 2 * ring, size - 2 * ring, Gravity.CENTER))
      setOnTouchListener(DragListener())
    }
  }

  private fun openApp() {
    val intent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
    context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }

  private fun screenWidth() = context.resources.displayMetrics.widthPixels

  private fun dp(value: Int) = (value * density).roundToInt()

  private inner class DragListener : View.OnTouchListener {
    private val slop = ViewConfiguration.get(context).scaledTouchSlop
    private var startX = 0
    private var startY = 0
    private var downX = 0f
    private var downY = 0f
    private var dragging = false

    @SuppressLint("ClickableViewAccessibility") // a tap still goes through performClick
    override fun onTouch(target: View, event: MotionEvent): Boolean {
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          startX = params.x
          startY = params.y
          downX = event.rawX
          downY = event.rawY
          dragging = false
        }
        MotionEvent.ACTION_MOVE -> {
          val dx = event.rawX - downX
          val dy = event.rawY - downY
          if (!dragging && (abs(dx) > slop || abs(dy) > slop)) dragging = true
          if (dragging) moveTo(target, startX + dx.roundToInt(), startY + dy.roundToInt())
        }
        MotionEvent.ACTION_UP -> if (dragging) settle(target) else target.performClick()
        MotionEvent.ACTION_CANCEL -> if (dragging) settle(target)
      }
      return true
    }

    private fun settle(target: View) {
      val right = screenWidth() - size - dp(8)
      moveTo(target, if (params.x + size / 2 < screenWidth() / 2) dp(8) else right, params.y)
    }

    private fun moveTo(target: View, x: Int, y: Int) {
      params.x = x
      params.y = y.coerceIn(0, context.resources.displayMetrics.heightPixels - size)
      if (target.isAttachedToWindow) windows.updateViewLayout(target, params)
    }
  }
}
