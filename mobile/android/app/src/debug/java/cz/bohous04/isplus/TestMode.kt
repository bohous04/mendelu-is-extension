package cz.bohous04.isplus

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import android.webkit.CookieManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.File
import java.io.IOException
import java.io.InputStream

/**
 * Test mode, debug builds only: `adb shell am start -n cz.bohous04.isplus/.MainActivity --ez isplus.test true
 * [--es isplus.url <IS url>]`. It blocks every non-GET request and every URL matching scripts/shot.mjs's
 * MUTATING list, and records each in files/test-blocked.txt (method and URL without its query) and logcat. In the
 * WebISKAM login window it blocks every non-GET request and records only the method.
 *
 * The IS session cookie comes from files/test-cookies.txt (Netscape format), streamed in with
 * `adb shell run-as cz.bohous04.isplus sh -c 'cat > files/test-cookies.txt'` and deleted at the very start
 * of the next launch, test mode or not. Its contents are never logged. After a run, `adb shell pm clear
 * cz.bohous04.isplus` removes the session from the WebView's cookie store.
 */
object TestMode {
    private const val TAG = "IsplusTest"

    private var blockedLogReset = false

    fun from(context: Context, intent: Intent): TestSession? {
        // The cookie file goes first, whatever else happens: it must not outlive this start.
        val cookieLines = consumeCookieFile(File(context.filesDir, "test-cookies.txt"))
        if (!intent.getBooleanExtra("isplus.test", false)) return null
        val start = intent.getStringExtra("isplus.url")?.let { url ->
            val uri = Uri.parse(url)
            require(IsUrls.isIs(uri) && !IsUrls.MUTATING.containsMatchIn(url)) { "test mode: isplus.url must be a non-mutating IS url" }
            url
        }
        val blockedLog = File(context.filesDir, "test-blocked.txt")
        // Once per process: a recreated activity keeps the record of the run.
        synchronized(this) {
            if (!blockedLogReset) blockedLog.writeText("")
            blockedLogReset = true
        }
        Log.i(TAG, "test mode on")
        return Session(blockedLog, start, cookieLines)
    }

    private fun consumeCookieFile(file: File): List<String>? {
        if (!file.exists()) return null
        val lines = try {
            file.readLines()
        } finally {
            check(file.delete()) { "test mode: could not delete ${file.name}" }
        }
        Log.i(TAG, "cookie file read and deleted")
        return lines
    }

    private class Session(
        private val blockedLog: File,
        override val startUrl: String?,
        private val cookieLines: List<String>?,
    ) : TestSession {
        override fun prepare(done: () -> Unit) {
            if (cookieLines == null) {
                Log.i(TAG, "no cookie file, keeping the stored session")
                done()
                return
            }
            val cookies = cookieLines.mapNotNull(::parseNetscape)
            Log.i(TAG, "${cookies.size} IS cookie(s) to set")
            val manager = CookieManager.getInstance()
            var left = cookies.size
            if (left == 0) {
                done()
                return
            }
            cookies.forEach { cookie ->
                manager.setCookie(IsUrls.ORIGIN, cookie) {
                    if (--left == 0) {
                        manager.flush()
                        done()
                    }
                }
            }
        }

        /** One line of a Netscape cookie file as a Set-Cookie value, for is.mendelu.cz cookies only. */
        private fun parseNetscape(line: String): String? {
            val httpOnly = line.startsWith("#HttpOnly_")
            if (line.isBlank() || (line.startsWith("#") && !httpOnly)) return null
            val f = line.removePrefix("#HttpOnly_").split('\t')
            if (f.size < 7 || f[0].trimStart('.') != "is.mendelu.cz") return null
            val (path, secure, expires, name, value) = listOf(f[2], f[3], f[4], f[5], f[6])
            return buildString {
                append("$name=$value; Path=$path")
                if (secure.equals("TRUE", true)) append("; Secure")
                if (httpOnly) append("; HttpOnly")
                val expiresAt = expires.toLongOrNull() ?: 0
                if (expiresAt > 0) append("; Max-Age=${expiresAt - System.currentTimeMillis() / 1000}")
            }
        }

        override fun intercept(request: WebResourceRequest): WebResourceResponse? {
            val url = request.url.toString()
            if (request.method.equals("GET", true) && !IsUrls.MUTATING.containsMatchIn(url)) return null
            return block("${request.method} ${url.replace(Regex("[?;].*"), "")}")
        }

        override fun interceptLoginWindow(request: WebResourceRequest): WebResourceResponse? {
            if (request.method.equals("GET", true)) return null
            // Only the method: the login's URLs carry SAML and are never recorded.
            return block("${request.method} (WebISKAM login window)")
        }

        private fun block(entry: String): WebResourceResponse {
            Log.w(TAG, "blocked $entry")
            synchronized(this) { blockedLog.appendText("$entry\n") }
            // A stream that fails before the headers makes WebView fail the request as a network error, so the
            // page sees what shot.mjs's route.abort('blockedbyclient') gives it, not an IS answer (a 403 would read
            // as an expired session).
            return WebResourceResponse("text/plain", "utf-8", FailingStream)
        }
    }
}

private object FailingStream : InputStream() {
    override fun available(): Int = throw IOException("blocked by test mode")
    override fun read(): Int = throw IOException("blocked by test mode")
}
