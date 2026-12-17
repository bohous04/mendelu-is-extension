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
 * MUTATING list, and records each in files/test-blocked.txt (method and URL without its query) and logcat.
 *
 * The IS session cookie comes from files/test-cookies.txt (Netscape format), streamed in with
 * `adb shell run-as cz.bohous04.isplus sh -c 'cat > files/test-cookies.txt'` and deleted here as soon
 * as it is read. Its contents are never logged.
 */
object TestMode {
    private const val TAG = "IsplusTest"

    fun from(context: Context, intent: Intent): TestSession? {
        if (!intent.getBooleanExtra("isplus.test", false)) return null
        val start = intent.getStringExtra("isplus.url")?.let { url ->
            val uri = Uri.parse(url)
            require(IsUrls.isIs(uri) && !IsUrls.MUTATING.containsMatchIn(url)) { "test mode: isplus.url must be a non-mutating IS url" }
            url
        }
        return Session(context.filesDir, start)
    }

    private class Session(private val dir: File, override val startUrl: String?) : TestSession {
        private val blockedLog = File(dir, "test-blocked.txt").apply { writeText("") }

        init {
            Log.i(TAG, "test mode on")
        }

        override fun prepare(done: () -> Unit) {
            val file = File(dir, "test-cookies.txt")
            if (!file.exists()) {
                Log.i(TAG, "no cookie file, keeping the stored session")
                done()
                return
            }
            val lines = try {
                file.readLines()
            } finally {
                file.delete()
            }
            val cookies = lines.mapNotNull(::parseNetscape)
            Log.i(TAG, "cookie file read and deleted: ${cookies.size} IS cookie(s)")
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
            val entry = "${request.method} ${url.replace(Regex("[?;].*"), "")}"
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
