package com.sillyrealms.android

import android.animation.ValueAnimator
import android.graphics.Color
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.webkit.*
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import org.json.JSONObject
import java.util.Locale

/** A short-lived local renderer. No management bridge, storage, network or arbitrary asset paths. */
internal class LaunchOverlay(
    private val root: WindowContent,
    private val restore: Boolean,
    private val language: String,
    private val retry: (String) -> Unit
) : FrameLayout(root.context) {
    companion object {
        private const val ORIGIN = "https://appassets.androidplatform.net"
        private const val URL = "$ORIGIN/splash/index.html"
        private const val PORT = "SRLaunchPort"
        private val stages = listOf("opening","workspace","themes","plugins","preinstall","content","updates","ready")
    }
    private var page: WebView? = null
    private var port: JavaScriptReplyProxy? = null
    private var phase = "opening"
    private var error: String? = null
    private var active = false
    private var staticOnly = false
    private var exiting = false
    private var introComplete = false
    private var onDismissed: (() -> Unit)? = null
    val ending get() = exiting || onDismissed != null
    private val introTimeout = Runnable { useStatic() }
    private val exitTimeout = Runnable { finish() }
    private var sequence = 0
    private val started = SystemClock.uptimeMillis()
    private var revealAt = 0L
    private val base = context.getColor(R.color.sr_base)
    private val mark = ImageView(context).apply { setImageResource(R.drawable.sr_mark) }
    private val reveal = Runnable { if (active && !exiting) render() }
    private val fallback = Runnable { if (page?.alpha == 0f && !exiting) useStatic() }

    init {
        isClickable = true
        isFocusableInTouchMode = true
        addView(mark, LayoutParams(-2,-2,Gravity.CENTER))
        if (restore) mark.visibility = INVISIBLE else cover()
        root.addView(this)
        requestFocus()
    }

    fun cover() {
        setBackgroundColor(base)
        if (port == null) mark.visibility = VISIBLE
    }

    fun foreground(value: Boolean) {
        active = value
        removeCallbacks(reveal)
        removeCallbacks(introTimeout)
        removeCallbacks(fallback)
        if (exiting) return
        if (active) {
            page?.onResume()
            if (page == null && !staticOnly) {
                val now = SystemClock.uptimeMillis()
                if (revealAt == 0L) revealAt = now + if (restore) 600L else 0L
                if (error != null) post(reveal) else postDelayed(reveal,(revealAt - now).coerceAtLeast(0))
            }
            if (page?.alpha == 0f) postDelayed(fallback,3000)
        } else page?.onPause()
        send()
        if (active) {
            if (page?.alpha == 1f && !introComplete && error == null) postDelayed(introTimeout,3000)
            dismissIfReady()
        }
    }

    fun progress(next: String) {
        if (exiting || error != null || stages.indexOf(next) <= stages.indexOf(phase)) return
        phase = next
        send()
    }

    fun failure(kind: String) {
        if (exiting || error != null) return
        error = kind
        removeCallbacks(introTimeout)
        cover()
        if (staticOnly) showRetry()
        else if (page == null && active) render()
        else send()
    }

    private fun retryOnce() {
        val kind = error ?: return
        if (exiting || !active) return
        error = null
        retry(kind)
    }

    private fun showRetry() {
        mark.visibility = GONE
        addView(LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            addView(TextView(context).apply { text = if (error == "page") "页面暂时无法打开" else "暂时无法连接" })
            addView(Button(context).apply {
                text = if (error == "page") "重新加载" else "重新连接"
                setOnClickListener { retryOnce() }
            })
        })
    }

    private fun send(type: String = "state") {
        val channel = port ?: return
        val state = JSONObject().put("protocol",1).put("type",type).put("id",started)
            .put("seq",++sequence).put("mode",if (restore) "restore" else "launch")
            .put("phase",phase).put("paused",!active || page?.alpha == 0f).put("error",error)
            .put("language",language.ifEmpty { Locale.getDefault().toLanguageTag() })
            .put("reducedMotion",!ValueAnimator.areAnimatorsEnabled())
        try { channel.postMessage(state.toString()) } catch (_: Exception) { useStatic() }
    }

    private fun render() {
        if (page != null || staticOnly || exiting) return
        cover()
        try {
            val loader = WebViewAssetLoader.Builder().addPathHandler("/splash/") { path ->
                if (path != "index.html") null else runCatching {
                    WebResourceResponse("text/html","UTF-8",context.assets.open("splash/index.html"))
                }.getOrNull()
            }.build()
            val view = WebView(context)
            page = view
            view.settings.apply {
                javaScriptEnabled = true
                allowFileAccess = false
                allowContentAccess = false
                domStorageEnabled = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                cacheMode = WebSettings.LOAD_NO_CACHE
            }
            view.setBackgroundColor(Color.TRANSPARENT)
            view.alpha = 0f
            view.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest) = true
                override fun shouldInterceptRequest(v: WebView, request: WebResourceRequest): WebResourceResponse {
                    if (request.isForMainFrame && request.url.toString() == URL && request.method == "GET")
                        loader.shouldInterceptRequest(request.url)?.let { return it }
                    return WebResourceResponse("text/plain","UTF-8",403,"Denied",emptyMap(),null)
                }
                override fun onRenderProcessGone(v: WebView, detail: RenderProcessGoneDetail): Boolean {
                    if (page === v) useStatic()
                    return true
                }
            }
            WebViewCompat.addWebMessageListener(view, PORT, setOf(ORIGIN)) { v,msg,origin,top,reply ->
                if (!top || page !== v || origin.scheme != "https" || origin.encodedAuthority != "appassets.androidplatform.net" || v.url != URL)
                    return@addWebMessageListener
                if (exiting) {
                    if (msg.data == "dismissComplete") finish()
                    return@addWebMessageListener
                }
                when (msg.data) {
                    "mounted" -> if (port == null) {
                        port = reply
                        send()
                        v.postVisualStateCallback(0, object : WebView.VisualStateCallback() {
                            override fun onComplete(requestId: Long) {
                                if (page !== v || exiting) return
                                removeCallbacks(fallback)
                                mark.visibility = INVISIBLE
                                v.alpha = 1f
                                if (active && error == null) postDelayed(introTimeout,3000)
                                send()
                            }
                        })
                    }
                    "introComplete" -> if (port != null && error == null && v.alpha == 1f) {
                        introComplete = true
                        removeCallbacks(introTimeout)
                        dismissIfReady()
                    }
                    "retry" -> if (port != null) retryOnce()
                }
            }
            addView(view)
            postDelayed(fallback,3000)
            view.loadUrl(URL)
        } catch (_: Exception) { useStatic() }
    }

    fun useStatic() {
        if (staticOnly) return
        staticOnly = true
        releasePage()
        cover()
        if (exiting) finish()
        else if (error != null) showRetry()
        else dismissIfReady()
    }

    private fun releasePage() {
        removeCallbacks(introTimeout)
        removeCallbacks(exitTimeout)
        removeCallbacks(reveal)
        removeCallbacks(fallback)
        port = null
        val view = page ?: return
        page = null
        removeView(view)
        runCatching { WebViewCompat.removeWebMessageListener(view, PORT) }
        view.destroy()
    }

    fun dismiss(complete: () -> Unit) {
        if (ending) return
        onDismissed = complete
        dismissIfReady()
    }

    private fun dismissIfReady() {
        if (onDismissed == null || exiting || error != null || !active) return
        // A fast reconnect should never reveal a restore page just to wait for it.
        if (staticOnly || !ValueAnimator.areAnimatorsEnabled() || (restore && page?.alpha != 1f)) {
            finish()
            return
        }
        if (!introComplete) return
        exiting = true
        // Only the HTML layer fades. Its transparent pixels reveal the committed business page.
        setBackgroundColor(Color.TRANSPARENT)
        postDelayed(exitTimeout,1500)
        send("dismiss")
    }

    private fun finish() {
        val complete = onDismissed ?: return
        exiting = true
        onDismissed = null
        removeCallbacks(exitTimeout)
        complete()
    }

    fun dispose() {
        exiting = true
        onDismissed = null
        releasePage()
        root.removeView(this)
    }
}
