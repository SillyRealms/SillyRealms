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
    var ending = false
        private set
    private var sequence = 0
    private val started = SystemClock.uptimeMillis()
    private var revealAt = 0L
    private val base = context.getColor(R.color.sr_base)
    private val mark = ImageView(context).apply { setImageResource(R.drawable.sr_mark) }
    private val reveal = Runnable { if (active && !ending) render() }
    private val fallback = Runnable { if (page?.alpha == 0f && !ending) useStatic() }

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
        if (ending) return
        if (active) {
            page?.onResume()
            if (page == null && !staticOnly) {
                val now = SystemClock.uptimeMillis()
                if (revealAt == 0L) revealAt = now + if (restore) 600L else 0L
                if (error != null) post(reveal) else postDelayed(reveal,(revealAt - now).coerceAtLeast(0))
            }
        } else page?.onPause()
        send()
    }

    fun progress(next: String) {
        if (ending || error != null || stages.indexOf(next) <= stages.indexOf(phase)) return
        phase = next
        send()
    }

    fun failure(kind: String) {
        if (ending || error != null) return
        error = kind
        cover()
        if (staticOnly) showRetry()
        else if (page == null && active) render()
        else send()
    }

    private fun retryOnce() {
        val kind = error ?: return
        if (ending || !active) return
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
            .put("phase",phase).put("paused",!active).put("error",error)
            .put("language",language.ifEmpty { Locale.getDefault().toLanguageTag() })
            .put("reducedMotion",!ValueAnimator.areAnimatorsEnabled())
        try { channel.postMessage(state.toString()) } catch (_: Exception) { useStatic() }
    }

    private fun render() {
        if (page != null || staticOnly || ending) return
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
                if (!top || page !== v || ending || origin.scheme != "https" || origin.encodedAuthority != "appassets.androidplatform.net" || v.url != URL)
                    return@addWebMessageListener
                when (msg.data) {
                    "mounted" -> if (port == null) {
                        port = reply
                        send()
                        v.postVisualStateCallback(0, object : WebView.VisualStateCallback() {
                            override fun onComplete(requestId: Long) {
                                if (page !== v || ending) return
                                removeCallbacks(fallback)
                                mark.visibility = INVISIBLE
                                v.alpha = 1f
                            }
                        })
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
        if (error != null && !ending) showRetry()
    }

    private fun releasePage() {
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
        ending = true
        if (active && port != null && ValueAnimator.areAnimatorsEnabled()) {
            send("dismiss")
            animate().alpha(0f).setDuration(180).start()
            postDelayed({ complete() },185)
        } else complete()
    }

    fun dispose() {
        ending = true
        animate().cancel()
        releasePage()
        root.removeView(this)
    }
}
