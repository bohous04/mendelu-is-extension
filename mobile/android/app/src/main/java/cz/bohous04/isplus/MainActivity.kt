package cz.bohous04.isplus

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Rect
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Looper
import android.os.Parcel
import android.util.Log
import android.view.Gravity
import android.view.MotionEvent
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.ActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.graphics.ColorUtils
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import androidx.core.view.WindowCompat
import androidx.core.view.updateLayoutParams
import androidx.lifecycle.Lifecycle
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.io.ByteArrayInputStream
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
    private lateinit var topEdge: View
    private lateinit var bottomBar: View
    private var test: TestSession? = null
    private var firstPageShown = false
    private var inEidLogin = false

    private var rendererGone = false

    /**
     * The demo mode (mobile/BRIDGE.md, "Demo mode"): the demo document's HTML while it runs, else null. Read by
     * shouldInterceptRequest on WebView's own thread. Not kept across a recreate: the next start is the sign-in page.
     */
    @Volatile
    private var demoHtml: String? = null
    val demoActive get() = demoHtml != null

    /** Set by [stopDemo]: once the sign-in page has loaded, the demo's entries leave the history. */
    private var demoEnded = false

    /** The night bits this activity draws with: the Vzhled setting, or the system's when it follows the system. */
    private var drawnNight = 0

    private val permissionWaiters = mutableListOf<(Boolean) -> Unit>()
    private val writePermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        permissionWaiters.forEach { it(granted) }
        permissionWaiters.clear()
    }

    private var addNetworksDone: ((Result<ActivityResult>) -> Unit)? = null
    private val addNetworksLauncher = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        addNetworksDone?.invoke(Result.success(result))
        addNetworksDone = null
    }

    /** The open WebISKAM login window (bridge op `webiskam.login`), one at a time. */
    private var webiskamLogin: WebiskamLogin? = null
    val webiskamLoginOpen get() = webiskamLogin != null

    /** Opens the WebISKAM login window; [done] gets "done" or "cancelled" once. Main thread. */
    fun openWebiskamLogin(done: (String) -> Unit) {
        check(!isFinishing && !isDestroyed) { "Aplikace se právě zavírá." }
        val login = WebiskamLogin(this, test) { result ->
            done(result)
            // Null when onDestroy closed it: no recreate from an activity on its way out.
            if (webiskamLogin != null) {
                webiskamLogin = null
                // A scheme change while the window was open was put off (recreateIfNightChanged).
                recreateIfNightChanged()
            }
        }
        try {
            login.show()
        } catch (e: RuntimeException) {
            login.discard()
            throw e
        }
        webiskamLogin = login
    }

    /** Shows the system's dialog for saving Wi-Fi networks (Eduroam.kt); `done` gets its answer. Main thread. */
    fun addNetworks(intent: Intent, done: (Result<ActivityResult>) -> Unit) {
        if (addNetworksDone != null) return done(Result.failure(Eduroam.Refused("Nastavení Wi-Fi už je otevřené.")))
        addNetworksDone = done
        try {
            addNetworksLauncher.launch(intent)
        } catch (e: Exception) {
            addNetworksDone = null
            done(Result.failure(if (e is ActivityNotFoundException) Eduroam.Refused("Telefon nemá nastavení, které by síť uložilo. Nastav eduroam ručně.") else e))
        }
    }

    // Back closes an open dialog of the page first (as Esc would), then goes back in the WebView, then leaves.
    private val back = object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
            web.evaluateJavascript(CLOSE_DIALOG_JS) { closed ->
                when {
                    closed == "true" -> matchBarsToPage()
                    // Back from the demo's first view ends the demo: the entry before it is the sign-in page on IS.
                    demoActive && !backStaysInDemo() -> stopDemo()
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

    override fun attachBaseContext(newBase: Context) {
        super.attachBaseContext(newBase)
        // The Vzhled setting from the last run, before any resource is read: no flash of the other scheme.
        AppTheme.nightBits(AppTheme.saved(newBase))?.let { night -> applyOverrideConfiguration(Configuration().apply { uiMode = night }) }
    }

    /**
     * The page's Vzhled setting changed: the native chrome (window, refresh disc, error screen, bars) and
     * the WebView's own prefers-color-scheme follow it from a recreated activity.
     */
    fun applyScheme(scheme: String?) {
        if (AppTheme.save(this, scheme)) recreateIfNightChanged()
    }

    /**
     * uiMode is in the manifest's configChanges, so a system night toggle (scheduled dark theme, Battery
     * Saver) does not relaunch the activity on its own: it is recreated only when the scheme it draws with
     * changes. A pinned Vzhled therefore never reloads the page, and typing on it is never lost.
     */
    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        recreateIfNightChanged()
    }

    private fun recreateIfNightChanged() {
        // A recreate reloads the page from IS, which would end the demo, and closes the WebISKAM login window
        // (a scheduled night switch must not cancel a login mid-typing): both wait until they end.
        if (demoActive || webiskamLogin != null) return
        // The application's configuration is the system's: the activity's own carries the Vzhled override.
        val system = applicationContext.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        if ((AppTheme.nightBits(AppTheme.saved(this)) ?: system) != drawnNight) recreate()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        val splash = installSplashScreen()
        super.onCreate(savedInstanceState)
        drawnNight = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        // The splash stays until IS (or the dashboard) has painted, so the launch never flashes an empty
        // WebView. A recreated activity (Vzhled, a configuration change) never holds it: it was already shown.
        firstPageShown = savedInstanceState != null
        splash.setKeepOnScreenCondition { !firstPageShown }
        enableEdgeToEdge()
        test = TestMode.from(this, intent)

        val missing = missingWebViewFeatures()
        if (missing != null) {
            firstPageShown = true
            setContentView(messageScreen(
                title = "Aplikaci nejde spustit",
                body = "IS+ potřebuje novější Android System WebView ($missing). Aktualizuj ho v Obchodě Play a spusť aplikaci znovu.",
                action = "Aktualizovat WebView",
            ) { openWebViewUpdate() })
            return
        }

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        setContentView(buildContent())
        // Never keep the splash over a network that does not answer.
        web.postDelayed({ firstPageShown = true }, SPLASH_MAX_MS)
        onBackPressedDispatcher.addCallback(this, back)
        setUpWebView()

        val history = savedInstanceState?.getBundle(KEY_HISTORY)
        val start = {
            // The history comes back (Back keeps working after a Vzhled change) only when it was saved on a
            // dashboard page, a GET: restoreState reloads the current entry, and that must never be a form's POST.
            if (history?.let(web::restoreState) == null) {
                web.loadUrl(savedInstanceState?.getString(KEY_URL) ?: test?.startUrl ?: IsUrls.HOME)
            }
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
        // A hairline under the status bar while the page is scrolled, so content does not just end in a cut.
        topEdge = View(this).apply {
            setBackgroundColor(color(R.color.divider))
            isVisible = false
        }
        web.setOnScrollChangeListener { _, _, y, _, _ -> topEdge.isVisible = y > 0 }
        val root = FrameLayout(this).apply {
            setBackgroundColor(color(R.color.bg))
            addView(refresh, MATCH_PARENT, MATCH_PARENT)
            // Under the error screen, which covers it.
            addView(topEdge, FrameLayout.LayoutParams(MATCH_PARENT, dp(1), Gravity.TOP))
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
            topEdge.updateLayoutParams<FrameLayout.LayoutParams> { setMargins(bars.left, bars.top, bars.right, 0) }
            bottomBar.updateLayoutParams { height = bottom }
            WindowInsetsCompat.CONSUMED
        }
        return root
    }

    /** [top] null keeps the status bar as it is. */
    private fun paintBars(top: Int?, bottom: Int) {
        val bars = WindowCompat.getInsetsController(window, window.decorView)
        if (top != null) {
            topBar.setBackgroundColor(top)
            bars.isAppearanceLightStatusBars = ColorUtils.calculateLuminance(top) > 0.5
        }
        bottomBar.setBackgroundColor(bottom)
        bars.isAppearanceLightNavigationBars = ColorUtils.calculateLuminance(bottom) > 0.5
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
        // The status bar takes the page's own top (its header) or the dim of an open dialog, never whatever
        // content has been scrolled up to it.
        web.evaluateJavascript(MODAL_OPEN_JS) { modal -> sampleRows(withTop = modal == "true" || web.scrollY == 0) }
    }

    private fun sampleRows(withTop: Boolean) {
        if (!lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED) || !web.isAttachedToWindow) return
        if (web.width == 0 || web.height < dp(40) || loadError.isVisible) return
        val at = IntArray(2).also(web::getLocationInWindow)
        // A little below the top edge: IS draws a thin accent line along it.
        val rows = listOf(at[1] + dp(12), at[1] + web.height - 1).let { if (withTop) it else it.drop(1) }
        val colors = IntArray(rows.size)
        var done = 0
        rows.forEachIndexed { i, y ->
            val bitmap = Bitmap.createBitmap(web.width, 1, Bitmap.Config.ARGB_8888)
            try {
                PixelCopy.request(window, Rect(at[0], y, at[0] + web.width, y + 1), bitmap, { result ->
                    if (result == PixelCopy.SUCCESS) colors[i] = dominantColor(bitmap)
                    bitmap.recycle()
                    if (++done == rows.size && colors.all { it != 0 }) paintBars(if (withTop) colors[0] else null, colors.last())
                }, web.handler)
            } catch (_: IllegalArgumentException) {
                // The window lost its surface between the check above and the copy; the bars keep their colours.
                bitmap.recycle()
            }
        }
    }

    private fun dominantColor(row: Bitmap): Int {
        val pixels = IntArray(row.width).also { row.getPixels(it, 0, row.width, 0, 0, row.width, 1) }
        return pixels.groupBy { it }.maxBy { it.value.size }.key
    }

    /** The eID login runs from a navigation to its IS start page until the next IS page. */
    private fun noteIsPage(uri: Uri) {
        inEidLogin = uri.path == IsUrls.EID_LOGIN_PATH
    }

    /** Shows the demo document; from now on nothing of IS is loaded until [stopDemo]. */
    fun startDemo(html: String) {
        demoHtml = html
        web.loadUrl(IsUrls.DEMO)
    }

    fun stopDemo() {
        demoHtml = null
        demoEnded = true
        web.loadUrl(IsUrls.HOME)
    }

    private fun backStaysInDemo(): Boolean {
        val list = web.copyBackForwardList()
        return list.currentIndex > 0 && list.getItemAtIndex(list.currentIndex - 1).url.substringBefore('#') == IsUrls.DEMO
    }

    /**
     * In the demo: the demo document from memory, every other IS request refused (the page itself sends none; this
     * is the second fence), other sites as usual. Debug builds log each request, the record that IS got none.
     */
    private fun demoResponse(request: WebResourceRequest, html: String): WebResourceResponse? {
        val url = request.url
        if (request.isForMainFrame && url.toString() == IsUrls.DEMO) {
            if (BuildConfig.DEBUG) Log.i(DEMO_TAG, "served the demo document")
            return WebResourceResponse("text/html", "utf-8", html.byteInputStream())
        }
        if (!IsUrls.isIsHost(url)) {
            if (BuildConfig.DEBUG) Log.i(DEMO_TAG, "other site ${url.host}")
            return null
        }
        if (BuildConfig.DEBUG) Log.w(DEMO_TAG, "blocked IS ${url.path}")
        return WebResourceResponse("text/plain", "utf-8", 403, "Blocked in demo mode", emptyMap(), ByteArrayInputStream(ByteArray(0)))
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
            userAgentString = userAgent(this@MainActivity)
        }
        CookieManager.getInstance().setAcceptCookie(true)
        WebViewCompat.addWebMessageListener(web, "isplusAndroid", setOf(IsUrls.ORIGIN), bridge)
        WebViewCompat.addDocumentStartJavaScript(web, assets.open("isplus.js").bufferedReader().use { it.readText() }, setOf(IsUrls.ORIGIN))
        web.setDownloadListener(IsDownloads(this, bridge.files))
        web.webChromeClient = object : WebChromeClient() {
            // Page console messages can carry the student's data: logcat gets them in debug builds only.
            override fun onConsoleMessage(message: ConsoleMessage): Boolean = !BuildConfig.DEBUG
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (!request.isForMainFrame) return false
                val uri = request.url
                // shouldInterceptRequest sees only the first URL of a redirect chain.
                if (request.isRedirect && test?.intercept(request) != null) return true
                if (demoActive && IsUrls.isIsHost(uri) && uri.toString().substringBefore('#') != IsUrls.DEMO) {
                    toast("V ukázce se stránky IS neotevírají.")
                    return true
                }
                if (IsUrls.isIsHost(uri)) {
                    noteIsPage(uri)
                    // Cleartext is off for the app: IS's own http → https redirect would never load.
                    if (uri.scheme == "http") {
                        view.loadUrl(uri.buildUpon().scheme("https").build().toString())
                        return true
                    }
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
                demoHtml?.let { demoResponse(request, it) } ?: test?.intercept(request)

            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                loadError.isVisible = false
                // Back, reload and POST navigations skip shouldOverrideUrlLoading.
                url?.let(Uri::parse)?.takeIf(IsUrls::isIsHost)?.let(::noteIsPage)
            }

            override fun onPageCommitVisible(view: WebView, url: String?) {
                firstPageShown = true
                matchBarsToPage()
            }

            override fun onPageFinished(view: WebView, url: String?) {
                refresh.isRefreshing = false
                CookieManager.getInstance().flush()
                matchBarsToPage()
                if (demoEnded && !demoActive && url?.startsWith(IsUrls.HOME) == true) {
                    // Back must not reach the demo again: without the demo its address would be asked of IS.
                    demoEnded = false
                    web.clearHistory()
                    // A scheme change during the demo was put off (recreateIfNightChanged).
                    recreateIfNightChanged()
                }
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
                // The WebView is unusable after its renderer died: drop it at once, a fresh activity starts a new one.
                rendererGone = true
                (view.parent as ViewGroup).removeView(view)
                view.destroy()
                recreate()
                return true
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        // After a renderer crash the next start goes home rather than back to the page that crashed it; after the demo
        // it goes to the sign-in page (the demo document exists only in this activity's memory).
        if (!::web.isInitialized || rendererGone || demoActive) return
        // A mutating IS link is never loaded again by a recreate: that would resend it.
        val url = web.url?.takeIf { IsUrls.isIs(Uri.parse(it)) && !IsUrls.MUTATING.containsMatchIn(it) } ?: return
        outState.putString(KEY_URL, url)
        if (IsUrls.isHome(Uri.parse(url))) savedHistory()?.let { outState.putBundle(KEY_HISTORY, it) }
    }

    /**
     * The WebView's back/forward list, or null when it is too big for the saved state (a binder limit of ~1 MB)
     * or holds a mutating IS link: Back to it after the restore would load it again from the network.
     */
    private fun savedHistory(): Bundle? {
        val list = web.copyBackForwardList()
        if ((0 until list.size).any { IsUrls.MUTATING.containsMatchIn(list.getItemAtIndex(it).url) }) return null
        val state = Bundle()
        if (web.saveState(state) == null) return null
        val parcel = Parcel.obtain()
        try {
            state.writeToParcel(parcel, 0)
            return state.takeIf { parcel.dataSize() <= HISTORY_MAX_BYTES }
        } finally {
            parcel.recycle()
        }
    }

    override fun onResume() {
        super.onResume()
        if (::web.isInitialized) web.onResume()
    }

    override fun onPause() {
        super.onPause()
        if (::web.isInitialized) web.onPause()
        CookieManager.getInstance().flush()
    }

    override fun onStop() {
        super.onStop()
        if (::web.isInitialized) web.removeCallbacks(sampleBars)
    }

    override fun onDestroy() {
        // The page gets its answer while its WebView still exists.
        webiskamLogin?.let {
            webiskamLogin = null
            it.finish(WebiskamLogin.CANCELLED)
        }
        if (::web.isInitialized && !rendererGone) web.destroy()
        super.onDestroy()
    }

    /** Links that leave IS: the system browser, mail or phone app. */
    fun openExternally(uri: Uri) {
        try {
            val intent = if (uri.scheme == "intent") {
                // An app link from a page (e.g. an identity provider's app): only what a browser would open,
                // without the page's flags (no URI grants on our files) and never a file or content URI.
                Intent.parseUri(uri.toString(), Intent.URI_INTENT_SCHEME).apply { component = null; selector = null; flags = 0 }
            } else {
                Intent(Intent.ACTION_VIEW, uri)
            }
            if (intent.data?.scheme == "file" || intent.data?.scheme == "content") throw URISyntaxException(uri.toString(), "local file")
            startActivity(intent.addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (_: URISyntaxException) {
            toast("Odkaz $uri nejde otevřít")
        } catch (_: SecurityException) {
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
            permissionWaiters += { granted = it; answered.countDown() }
            if (permissionWaiters.size == 1) writePermission.launch(permission)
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
        /**
         * WebView's own agent without "Version/4.0": IS takes that token for the old Android browser. Shared by every
         * WebView of the app and by webiskam.konta, which must look like the login window that made the session.
         */
        fun userAgent(context: Context): String = WebSettings.getDefaultUserAgent(context).replace(Regex(" Version/[\\d.]+"), "")

        private const val DEMO_TAG = "IsplusDemo"
        private const val SPLASH_MAX_MS = 4000L
        private const val BAR_SAMPLE_DELAY_MS = 300L
        private const val KEY_URL = "url"
        private const val KEY_HISTORY = "history"
        private const val HISTORY_MAX_BYTES = 256 * 1024

        /** The open modal <dialog>s, in IS and in the dashboard's shadow root. */
        private const val MODALS_JS =
            "[document, document.getElementById('isplus-root')?.shadowRoot].filter(Boolean)" +
                ".flatMap((r) => [...r.querySelectorAll('dialog[open]')]).filter((d) => d.matches(':modal'))"

        private const val MODAL_OPEN_JS = "$MODALS_JS.length > 0"

        /** Closes the topmost open modal <dialog> the way Esc does. */
        private val CLOSE_DIALOG_JS = """
            (() => {
              const open = $MODALS_JS;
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
