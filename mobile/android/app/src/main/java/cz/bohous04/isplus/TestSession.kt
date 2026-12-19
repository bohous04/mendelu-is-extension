package cz.bohous04.isplus

import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse

/** A test run against live IS (mobile/BRIDGE.md, Safety). Only debug builds can start one, see TestMode. */
interface TestSession {
    /** Where the run starts instead of the IS home. */
    val startUrl: String?

    /** Puts the run's IS cookie into the WebView, then calls [done] on the main thread. */
    fun prepare(done: () -> Unit)

    /** A blocking response for a request the run must not send, or null to let it through. */
    fun intercept(request: WebResourceRequest): WebResourceResponse?

    /** The same for the WebISKAM login window (WebiskamLogin): every non-GET request, so a test never signs in. */
    fun interceptLoginWindow(request: WebResourceRequest): WebResourceResponse?
}
