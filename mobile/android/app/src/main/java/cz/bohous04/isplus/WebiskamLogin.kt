package cz.bohous04.isplus

import android.annotation.SuppressLint
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.ComponentDialog
import androidx.activity.addCallback
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isInvisible
import androidx.core.view.isVisible

/**
 * `webiskam.login` of mobile/BRIDGE.md: a full-screen window with its own WebView (the shared CookieManager) on
 * WebISKAM's Shibboleth login. The student signs in on the university's page; nothing of ours runs there (no
 * isplus.js, no bridge), the page and its URLs (they carry SAML) are neither read nor logged. The first WebISKAM
 * page past the login still loads (WebISKAM may make its session only on that GET), but hidden, and once it has
 * finished or failed the window closes with "done"; else it closes with "cancelled". [done] is called exactly
 * once, on the main thread.
 */
@SuppressLint("SetJavaScriptEnabled")
class WebiskamLogin(
    private val activity: MainActivity,
    private val test: TestSession?,
    private val done: (String) -> Unit,
) {
    private var finished = false

    /** The login reached WebISKAM's own pages: the WebView stays hidden from here on. */
    private var landing = false

    /** That page's load has started, so the next finish or failure of the main frame is its own. */
    private var landed = false

    // The activity's context carries the Vzhled override, so the window draws with the app's scheme.
    private val dialog = ComponentDialog(activity, R.style.Theme_Isplus)
    private val web = WebView(dialog.context)
    private val progress = ProgressBar(dialog.context, null, android.R.attr.progressBarStyleHorizontal)
    private val loadError = TextView(dialog.context)

    init {
        web.settings.apply {
            javaScriptEnabled = true
            // The university's login (Shibboleth IdP) keeps its session state in localStorage.
            domStorageEnabled = true
            setSupportMultipleWindows(false)
            // The same agent as the main WebView (MainActivity.setUpWebView): without the old-browser token.
            userAgentString = MainActivity.userAgent(activity)
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                progress.progress = newProgress
                progress.isVisible = newProgress < 100
            }

            // The login pages' console can carry their URLs: never in logcat.
            override fun onConsoleMessage(message: ConsoleMessage): Boolean = true
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (!request.isForMainFrame) return false
                if (request.url.scheme != "https") return true
                if (WebiskamUrls.isPastLogin(request.url)) hide()
                return false
            }

            // A POST navigation skips shouldOverrideUrlLoading; its page has not painted yet here either.
            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                loadError.isVisible = false
                if (landing || (url != null && WebiskamUrls.isPastLogin(Uri.parse(url)))) {
                    hide()
                    landed = true
                }
            }

            override fun onPageFinished(view: WebView, url: String?) {
                if (landed) finish(DONE)
            }

            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) {
                if (landing && request.isForMainFrame) finish(DONE)
            }

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                test?.interceptLoginWindow(request)

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (!request.isForMainFrame) return
                if (landing) return finish(DONE)
                // A native note instead of WebView's error page, which would print the address.
                loadError.text = "Přihlášení se nepodařilo načíst. Zkontroluj připojení k internetu a zkus to znovu.\n(${error.description})"
                loadError.isVisible = true
            }

            // Unhandled, a dead renderer kills the app; the window closes and its WebView is destroyed on dismiss.
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                finish(CANCELLED)
                return true
            }
        }
        dialog.onBackPressedDispatcher.addCallback(dialog) {
            if (web.canGoBack()) web.goBack() else finish(CANCELLED)
        }
        // Any other way the window goes (the system dismissing it) is a cancel too; the WebView goes with it.
        dialog.setOnDismissListener {
            finish(CANCELLED)
            web.destroy()
        }
        dialog.setContentView(content())
        dialog.window?.let { window ->
            window.setLayout(MATCH_PARENT, MATCH_PARENT)
            window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
            // Edge to edge as the activity (enableEdgeToEdge): the window's own background runs under the bars.
            WindowCompat.setDecorFitsSystemWindows(window, false)
            @Suppress("DEPRECATION")
            window.statusBarColor = Color.TRANSPARENT
            @Suppress("DEPRECATION")
            window.navigationBarColor = Color.TRANSPARENT
            val light = (dialog.context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) != Configuration.UI_MODE_NIGHT_YES
            WindowCompat.getInsetsController(window, window.decorView).apply {
                isAppearanceLightStatusBars = light
                isAppearanceLightNavigationBars = light
            }
        }
    }

    fun show() {
        dialog.show()
        web.loadUrl(WebiskamUrls.LOGIN)
    }

    private fun hide() {
        landing = true
        web.isInvisible = true
    }

    /** Destroys the WebView of a window that could not be shown. */
    fun discard() {
        web.destroy()
    }

    /** Answers once and closes the window; later calls (the dismiss that follows) do nothing. */
    fun finish(result: String) {
        if (finished) return
        finished = true
        if (result == DONE) CookieManager.getInstance().flush()
        done(result)
        dialog.dismiss()
    }

    private fun content(): View {
        val context = dialog.context
        val color = { id: Int -> ContextCompat.getColor(context, id) }
        val dp = { value: Int -> (value * context.resources.displayMetrics.density).toInt() }
        val header = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(4), dp(4), dp(4))
            addView(TextView(context).apply {
                text = "Přihlášení do WebISKAM"
                textSize = 18f
                setTextColor(color(R.color.text))
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            }, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
            addView(TextView(context).apply {
                text = "Zavřít"
                textSize = 15f
                setTextColor(color(R.color.accent))
                typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
                setPadding(dp(16), dp(12), dp(16), dp(12))
                isClickable = true
                isFocusable = true
                setOnClickListener { finish(CANCELLED) }
            })
        }
        loadError.apply {
            textSize = 15f
            setTextColor(color(R.color.muted))
            gravity = Gravity.CENTER
            setPadding(dp(32), dp(32), dp(32), dp(32))
            setBackgroundColor(color(R.color.bg))
            isVisible = false
        }
        val page = FrameLayout(context).apply {
            addView(web, MATCH_PARENT, MATCH_PARENT)
            addView(loadError, MATCH_PARENT, MATCH_PARENT)
            addView(progress, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.TOP))
        }
        val root = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(color(R.color.bg))
            addView(header, MATCH_PARENT, WRAP_CONTENT)
            addView(View(context).apply { setBackgroundColor(color(R.color.divider)) }, MATCH_PARENT, dp(1))
            addView(page, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
        }
        // The keyboard counts as a bar, so the focused field of the login form is never under it.
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val bottom = maxOf(bars.bottom, insets.getInsets(WindowInsetsCompat.Type.ime()).bottom)
            view.setPadding(bars.left, bars.top, bars.right, bottom)
            WindowInsetsCompat.CONSUMED
        }
        return root
    }

    companion object {
        const val DONE = "done"
        const val CANCELLED = "cancelled"
    }
}
