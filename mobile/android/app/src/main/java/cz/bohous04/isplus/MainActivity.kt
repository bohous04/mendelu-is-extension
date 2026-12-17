package cz.bohous04.isplus

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Rect
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Looper
import android.view.Gravity
import android.view.MotionEvent
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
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
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.graphics.ColorUtils
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import androidx.core.view.WindowCompat
import androidx.core.view.updateLayoutParams
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.net.URISyntaxException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutionException
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit

class MainActivity : ComponentActivity() {
    private lateinit var web: PullableWebView
    private lateinit var refresh: PullToRefresh
    private lateinit var loadError: View
    private lateinit var loadErrorText: TextView
    private lateinit var topBar: View
    private lateinit var bottomBar: View
    private var test: TestSession? = null
    private var firstPageShown = false
    private var inEidLogin = false

    private var permissionAnswer: ((Boolean) -> Unit)? = null
    private val writePermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        permissionAnswer?.invoke(granted)
        permissionAnswer = null
    }

    // Back closes an open dialog of the page first (as Esc would), then goes back in the WebView, then leaves.
    private val back = object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
            web.evaluateJavascript(CLOSE_DIALOG_JS) { closed ->
                when {
                    closed == "true" -> matchBarsToPage()
                    web.canGoBack() -> web.goBack()
                    else -> {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                        isEnabled = true
                    }
                }
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        val splash = installSplashScreen()
        super.onCreate(savedInstanceState)
        // The splash stays until IS (or the dashboard) has painted, so the launch never flashes an empty WebView.
        splash.setKeepOnScreenCondition { !firstPageShown }
        enableEdgeToEdge()

        val missing = missingWebViewFeatures()
        if (missing != null) {
            firstPageShown = true
            setContentView(messageScreen(
                title = "Aplikaci nejde spustit",
                body = "IS Mendelu+ potřebuje novější Android System WebView ($missing). Aktualizuj ho v Obchodě Play a spusť aplikaci znovu.",
                action = "Aktualizovat WebView",
            ) { openWebViewUpdate() })
            return
        }

        test = TestMode.from(this, intent)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        setContentView(buildContent())
        // Never keep the splash over a network that does not answer.
        web.postDelayed({ firstPageShown = true }, SPLASH_MAX_MS)
        onBackPressedDispatcher.addCallback(this, back)
        setUpWebView()

        val start = {
            val restored = savedInstanceState?.let { web.restoreState(it) } != null
            if (!restored) web.loadUrl(test?.startUrl ?: IsUrls.HOME)
        }
        test?.prepare(start) ?: start()
    }

    private fun missingWebViewFeatures(): String? {
        if (WebViewCompat.getCurrentWebViewPackage(this) == null) return "WebView není nainstalovaný"
        val missing = listOf(WebViewFeature.DOCUMENT_START_SCRIPT, WebViewFeature.WEB_MESSAGE_LISTENER)
            .filterNot(WebViewFeature::isFeatureSupported)
        return if (missing.isEmpty()) null else "chybí ${missing.joinToString()}"
    }

    private fun openWebViewUpdate() {
        val pkg = WebViewCompat.getCurrentWebViewPackage(this)?.packageName ?: "com.google.android.webview"
        openExternally(Uri.parse("market://details?id=$pkg"))
    }

    private fun buildContent(): View {
        web = PullableWebView(this).apply {
            setBackgroundColor(color(R.color.bg))
            // A tap can open a dialog or a sheet that dims the page, so the bars follow after each gesture.
            onGestureEnd = ::matchBarsToPage
        }
        refresh = PullToRefresh(this, web).apply {
            addView(web, MATCH_PARENT, MATCH_PARENT)
            setColorSchemeColors(color(R.color.accent))
            setProgressBackgroundColorSchemeColor(color(R.color.surface))
            setOnRefreshListener { reload() }
        }
        loadErrorText = TextView(this)
        loadError = messageScreen("IS se nepodařilo načíst", null, "Zkusit znovu", loadErrorText) { reload() }
            .apply { isVisible = false }
        topBar = View(this)
        bottomBar = View(this)
        val root = FrameLayout(this).apply {
            setBackgroundColor(color(R.color.bg))
            addView(refresh, MATCH_PARENT, MATCH_PARENT)
            addView(loadError, MATCH_PARENT, MATCH_PARENT)
            addView(topBar, FrameLayout.LayoutParams(MATCH_PARENT, 0, Gravity.TOP))
            addView(bottomBar, FrameLayout.LayoutParams(MATCH_PARENT, 0, Gravity.BOTTOM))
        }
        paintBars(color(R.color.bg), color(R.color.bg))
        // Edge to edge: the page sits between the system bars, whose areas take the colour of the page's
        // edge (paintBars). The keyboard counts too, so a focused field on the IS login is never hidden.
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val bottom = maxOf(bars.bottom, insets.getInsets(WindowInsetsCompat.Type.ime()).bottom)
            for (content in listOf(refresh, loadError)) {
                content.updateLayoutParams<FrameLayout.LayoutParams> { setMargins(bars.left, bars.top, bars.right, bottom) }
            }
            topBar.updateLayoutParams { height = bars.top }
            bottomBar.updateLayoutParams { height = bottom }
            WindowInsetsCompat.CONSUMED
        }
        return root
    }

    private fun paintBars(top: Int, bottom: Int) {
        topBar.setBackgroundColor(top)
        bottomBar.setBackgroundColor(bottom)
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = ColorUtils.calculateLuminance(top) > 0.5
            isAppearanceLightNavigationBars = ColorUtils.calculateLuminance(bottom) > 0.5
        }
    }

    /**
     * Gives the status and navigation bar areas the colour of the page right next to them (the IS header,
     * the dashboard's tab bar), read from the screen, so the page seems to run under the bars. Android
     * WebView reports no safe-area inset for the system bars, so the page cannot do this itself.
     */
    private fun matchBarsToPage() {
        web.removeCallbacks(sampleBars)
        web.postDelayed(sampleBars, BAR_SAMPLE_DELAY_MS)
    }

    private val sampleBars = Runnable {
        if (web.width == 0 || web.height < dp(40) || loadError.isVisible) return@Runnable
        val at = IntArray(2).also(web::getLocationInWindow)
        // A little below the top edge: IS draws a thin accent line along it.
        val rows = listOf(at[1] + dp(12), at[1] + web.height - 1)
        val colors = IntArray(2)
        var done = 0
        rows.forEachIndexed { i, y ->
            val bitmap = Bitmap.createBitmap(web.width, 1, Bitmap.Config.ARGB_8888)
            PixelCopy.request(window, Rect(at[0], y, at[0] + web.width, y + 1), bitmap, { result ->
                if (result == PixelCopy.SUCCESS) colors[i] = dominantColor(bitmap)
                bitmap.recycle()
                if (++done == 2 && colors.all { it != 0 }) paintBars(colors[0], colors[1])
            }, web.handler)
        }
    }

    private fun dominantColor(row: Bitmap): Int {
        val pixels = IntArray(row.width).also { row.getPixels(it, 0, row.width, 0, 0, row.width, 1) }
        return pixels.groupBy { it }.maxBy { it.value.size }.key
    }

    private fun reload() {
        loadError.isVisible = false
        if (web.url == null) web.loadUrl(IsUrls.HOME) else web.reload()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setUpWebView() {
        val bridge = Bridge(this)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            // target="_blank" and window.open load in this WebView, so back returns from them.
            setSupportMultipleWindows(false)
            setSupportZoom(true)
            builtInZoomControls = true
            displayZoomControls = false
            // IS takes the WebView's "Version/4.0" for the old Android browser: it serves a reduced home
            // without #menitko (so the dashboard steps aside) under an "unsupported browser" notice.
            userAgentString = userAgentString.replace(Regex(" Version/[\\d.]+"), "")
        }
        CookieManager.getInstance().setAcceptCookie(true)
        WebViewCompat.addWebMessageListener(web, "isplusAndroid", setOf(IsUrls.ORIGIN), bridge)
        WebViewCompat.addDocumentStartJavaScript(web, assets.open("isplus.js").bufferedReader().use { it.readText() }, setOf(IsUrls.ORIGIN))
        web.setDownloadListener(IsDownloads(this, bridge.files))
        web.webChromeClient = WebChromeClient()
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (!request.isForMainFrame) return false
                val uri = request.url
                if (IsUrls.isIsHost(uri)) {
                    inEidLogin = uri.path == IsUrls.EID_LOGIN_PATH
                    return false
                }
                if (uri.scheme == "about" || uri.scheme == "blob" || uri.scheme == "data") return false
                // The eID login (IS → NIA → the identity provider the student picks → back to IS) must run in
                // this WebView, or IS never gets the answer; its pages are not known in advance.
                if (inEidLogin && uri.scheme == "https") return false
                openExternally(uri)
                return true
            }

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                test?.intercept(request)

            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                loadError.isVisible = false
            }

            override fun onPageCommitVisible(view: WebView, url: String?) {
                firstPageShown = true
                matchBarsToPage()
            }

            override fun onPageFinished(view: WebView, url: String?) {
                refresh.isRefreshing = false
                CookieManager.getInstance().flush()
                matchBarsToPage()
            }

            override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
                matchBarsToPage()
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (!request.isForMainFrame) return
                // The native screen replaces the WebView's own error page.
                loadErrorText.text = "Zkontroluj připojení k internetu.\n(${error.description})"
                loadError.isVisible = true
                paintBars(color(R.color.bg), color(R.color.bg))
                refresh.isRefreshing = false
                firstPageShown = true
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                // The WebView is unusable after its renderer died; a fresh activity starts a new one.
                recreate()
                return true
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (::web.isInitialized) web.saveState(outState)
    }

    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush()
    }

    override fun onDestroy() {
        if (::web.isInitialized) web.destroy()
        super.onDestroy()
    }

    /** Links that leave IS: the system browser, mail or phone app. */
    fun openExternally(uri: Uri) {
        try {
            val intent = if (uri.scheme == "intent") {
                // An app link from a page (e.g. an identity provider's app); only what a browser would open.
                Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME).apply { component = null; selector = null }
            } else {
                Intent(Intent.ACTION_VIEW, uri)
            }
            startActivity(intent.addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (_: URISyntaxException) {
            toast("Odkaz $uri nejde otevřít")
        } catch (_: ActivityNotFoundException) {
            toast("Odkaz $uri nemá v telefonu aplikaci, která by ho otevřela")
        }
    }

    fun toast(text: String) {
        Toast.makeText(this, text, Toast.LENGTH_LONG).show()
    }

    /** Runs [block] on the main thread and waits for it, passing its result or exception back. */
    fun <T> onMain(block: () -> T): T {
        if (Looper.myLooper() == Looper.getMainLooper()) return block()
        val task = FutureTask(block)
        runOnUiThread(task)
        try {
            return task.get()
        } catch (e: ExecutionException) {
            throw e.cause ?: e
        }
    }

    /** Android 9 and older: asks for storage access to write to Downloads. Called off the main thread. */
    fun awaitLegacyWritePermission(): Boolean {
        val permission = Manifest.permission.WRITE_EXTERNAL_STORAGE
        if (ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED) return true
        val answered = CountDownLatch(1)
        var granted = false
        runOnUiThread {
            permissionAnswer = { granted = it; answered.countDown() }
            writePermission.launch(permission)
        }
        return answered.await(2, TimeUnit.MINUTES) && granted
    }

    private fun color(id: Int) = ContextCompat.getColor(this, id)

    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    /** A centred native message with one action, for states where there is no page to show. */
    private fun messageScreen(title: String, body: String?, action: String, bodyView: TextView = TextView(this), onAction: () -> Unit): View {
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(32), dp(32), dp(32), dp(32))
            setBackgroundColor(color(R.color.bg))
        }
        column.addView(TextView(this).apply {
            text = title
            textSize = 22f
            setTextColor(color(R.color.text))
            typeface = android.graphics.Typeface.create("sans-serif-medium", android.graphics.Typeface.NORMAL)
            gravity = Gravity.CENTER
        })
        column.addView(bodyView.apply {
            if (body != null) text = body
            textSize = 15f
            setTextColor(color(R.color.muted))
            gravity = Gravity.CENTER
            setLineSpacing(0f, 1.2f)
        }, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { topMargin = dp(10) })
        column.addView(TextView(this).apply {
            text = action
            textSize = 15f
            setTextColor(color(R.color.on_accent))
            typeface = android.graphics.Typeface.create("sans-serif-medium", android.graphics.Typeface.NORMAL)
            setPadding(dp(24), dp(12), dp(24), dp(12))
            background = GradientDrawable().apply { setColor(color(R.color.accent)); cornerRadius = dp(24).toFloat() }
            isClickable = true
            isFocusable = true
            setOnClickListener { onAction() }
        }, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { topMargin = dp(24) })
        return column
    }

    companion object {
        private const val SPLASH_MAX_MS = 4000L
        private const val BAR_SAMPLE_DELAY_MS = 300L

        /** Closes the topmost open modal <dialog> (in IS or the dashboard's shadow root) the way Esc does. */
        private val CLOSE_DIALOG_JS = """
            (() => {
              const roots = [document, document.getElementById('isplus-root')?.shadowRoot].filter(Boolean);
              const open = roots.flatMap((r) => [...r.querySelectorAll('dialog[open]')]).filter((d) => d.matches(':modal'));
              const top = open[open.length - 1];
              if (!top) return false;
              if (top.dispatchEvent(new Event('cancel', { cancelable: true }))) top.close();
              return true;
            })()
        """.trimIndent()
    }
}

/** A WebView that notes when a drag pulls past the top of the page that nothing inside the page took. */
class PullableWebView(context: Context) : WebView(context) {
    var pulledPastTop = false
    var onGestureEnd: () -> Unit = {}

    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        if (ev.actionMasked == MotionEvent.ACTION_UP || ev.actionMasked == MotionEvent.ACTION_CANCEL) onGestureEnd()
        return super.dispatchTouchEvent(ev)
    }

    override fun onOverScrolled(scrollX: Int, scrollY: Int, clampedX: Boolean, clampedY: Boolean) {
        super.onOverScrolled(scrollX, scrollY, clampedX, clampedY)
        if (clampedY && scrollY == 0) pulledPastTop = true
    }
}

/**
 * Pull to refresh only for a pull that the page itself let through: an inner list scrolled to its top
 * chains to the page and refreshes, a map or a sheet that keeps the drag does not.
 */
class PullToRefresh(context: Context, private val web: PullableWebView) : SwipeRefreshLayout(context) {
    private var atDown = false

    init {
        // At the down event the page has not answered yet; arming then and deciding on the moves
        // keeps SwipeRefreshLayout's own drag tracking intact.
        setOnChildScrollUpCallback { _, _ -> web.scrollY > 0 || (!atDown && !web.pulledPastTop) }
    }

    override fun onInterceptTouchEvent(ev: MotionEvent): Boolean {
        atDown = ev.actionMasked == MotionEvent.ACTION_DOWN
        if (atDown) web.pulledPastTop = false
        return super.onInterceptTouchEvent(ev)
    }
}
