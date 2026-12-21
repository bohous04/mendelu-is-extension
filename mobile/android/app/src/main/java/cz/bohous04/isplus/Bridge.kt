package cz.bohous04.isplus

import android.content.Context
import android.net.Uri
import android.util.Log
import android.webkit.CookieManager
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URISyntaxException
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.Executors

/**
 * The native side of mobile/BRIDGE.md: `{ id, op, args }` in, `{ id, ok, value? | error }` out, one
 * reply for every request. Storage and file ops run in order on one thread; fetchText and webiskam.konta run apart
 * so a slow site does not hold up storage.
 */
class Bridge(private val activity: MainActivity) : WebViewCompat.WebMessageListener {
    val files = Files(activity)
    private val eduroam = Eduroam(activity)
    private val store = storeOf(activity)
    private val userAgent = MainActivity.userAgent(activity)

    /** A refusal whose message is meant for the student as is. */
    private class Refused(message: String) : Exception(message)

    override fun onPostMessage(
        view: WebView,
        message: WebMessageCompat,
        sourceOrigin: Uri,
        isMainFrame: Boolean,
        replyProxy: JavaScriptReplyProxy,
    ) {
        val request = try {
            JSONObject(message.data ?: "")
        } catch (_: Exception) {
            // Without an id there is nothing a reply could be matched to.
            Log.w(TAG, "bridge: a message that is not a request")
            return
        }
        val id = request.opt("id")
        val reply = { result: Result<Any?> -> activity.runOnUiThread { replyProxy.postMessage(encode(id, result)) } }
        if (!isMainFrame || IsUrls.origin(sourceOrigin) != IsUrls.ORIGIN) {
            reply(Result.failure(Refused("Most aplikace je dostupný jen hlavní stránce IS")))
            return
        }
        val op = request.optString("op")
        val args = request.optJSONObject("args") ?: JSONObject()
        val answer = { block: () -> Any? -> reply(runCatching(block)) }
        // The demo document answers these itself (src/mobile/demo/session.ts); any page that asks while the demo runs
        // gets no access to the student's stored data, the network, WebISKAM or the scheme (a recreate would end the demo).
        if (activity.demoActive && (op.startsWith("storage.") || op.startsWith("webiskam.") || op == "fetchText" || op == "theme.set" || op == "session.hash")) {
            reply(Result.failure(Refused("V ukázce nedostupné: $op")))
            return
        }
        when (op) {
            "demo.start" -> answer { activity.startDemo(args.getString("html")); null }
            "demo.active" -> answer { activity.demoActive }
            "demo.stop" -> answer { activity.stopDemo(); null }
            "storage.get" -> serial.execute { answer { store.get(args.optJSONArray("keys")) } }
            "storage.set" -> serial.execute { answer { store.set(args.getJSONObject("items")); null } }
            "storage.remove" -> serial.execute { answer { store.remove(args.getJSONArray("keys")); null } }
            "fetchText" -> network.execute { answer { JSONObject().put("text", fetchText(args.getString("url"))) } }
            "file.begin" -> serial.execute {
                answer {
                    val id = files.begin(args.getString("name"), args.optString("mime"), args.getLong("size"), args.getString("action"))
                    JSONObject().put("id", id)
                }
            }
            "file.chunk" -> serial.execute { answer { files.chunk(args.getString("id"), args.getString("data")); null } }
            "file.end" -> serial.execute { answer { files.end(args.getString("id")); null } }
            "file.abort" -> serial.execute { answer { files.abort(args.getString("id")); null } }
            "toast" -> answer { activity.toast(args.getString("text")); null }
            "theme.set" -> answer {
                val scheme = if (args.isNull("scheme")) null else args.getString("scheme")
                if (!args.has("scheme") || (scheme != null && AppTheme.nightBits(scheme) == null)) {
                    throw Refused("theme.set: scheme musí být \"light\", \"dark\" nebo null")
                }
                activity.applyScheme(scheme)
                null
            }
            "session.hash" -> network.execute { answer { JSONObject().put("hash", sessionHash() ?: JSONObject.NULL) } }
            "webiskam.konta" -> network.execute { answer { webiskamKonta() } }
            // Answered when the window closes, not now.
            "webiskam.login" -> if (activity.webiskamLoginOpen) {
                reply(Result.failure(Refused("Přihlášení do WebISKAM už je otevřené.")))
            } else {
                runCatching { activity.openWebiskamLogin { result -> reply(Result.success(JSONObject().put("result", result))) } }
                    .onFailure { reply(Result.failure(it)) }
            }
            "eduroam.available" -> answer { JSONObject().put("available", eduroam.available()) }
            // The arguments carry the student's certificate and its password: never logged, never stored here.
            "eduroam.install" -> network.execute {
                eduroam.install(args) { result -> reply(result.map { JSONObject().put("result", it) }) }
            }
            else -> reply(Result.failure(Refused("Aplikace nezná požadavek $op")))
        }
    }

    private fun encode(id: Any?, result: Result<Any?>): String {
        val out = JSONObject().put("id", id ?: JSONObject.NULL)
        result.fold(
            onSuccess = { value -> out.put("ok", true).put("value", value) },
            onFailure = { e ->
                // Only the kind of failure is logged: messages can carry the student's data.
                if (e !is Refused && e !is Eduroam.Refused) Log.w(TAG, "bridge: ${e.javaClass.simpleName}")
                out.put("ok", false).put("error", e.message ?: e.javaClass.simpleName)
            },
        )
        return out.toString()
    }

    /** GET without cookies from the allow-listed origins; redirects are followed only within them. */
    private fun fetchText(url: String): String {
        var target = parse(url)
        repeat(MAX_REDIRECTS + 1) {
            val origin = IsUrls.origin(target)
            if (origin !in IsUrls.FETCH_ORIGINS) throw Refused("origin not allowed: $origin")
            val conn = target.toURL().openConnection() as HttpURLConnection
            try {
                conn.instanceFollowRedirects = false
                conn.connectTimeout = TIMEOUT_MS
                conn.readTimeout = TIMEOUT_MS
                conn.setRequestProperty("Accept", "text/html,application/xhtml+xml,*/*")
                val status = conn.responseCode
                val location = conn.getHeaderField("Location")
                if (status in 300..399 && location != null) {
                    target = parse(target.resolve(location).toString())
                    return@repeat
                }
                if (status !in 200..299) throw Refused("HTTP $status")
                // UTF-8 whatever the headers say, as Response.text() in the extension's background.ts.
                return conn.inputStream.use { String(it.readBytes(), Charsets.UTF_8) }
            } catch (e: IOException) {
                throw Refused("Síťová chyba: ${e.message ?: e.javaClass.simpleName}")
            } finally {
                conn.disconnect()
            }
        }
        throw Refused("Příliš mnoho přesměrování: $url")
    }

    /**
     * One GET of WebISKAM's Konta with the web views' cookies for it; a redirect (signed out) is never followed.
     * The cookies, the page and the amounts are never logged.
     */
    private fun webiskamKonta(): JSONObject {
        val cookies = CookieManager.getInstance()
        val conn = URL(WebiskamUrls.KONTA).openConnection() as HttpURLConnection
        try {
            conn.instanceFollowRedirects = false
            conn.connectTimeout = TIMEOUT_MS
            conn.readTimeout = TIMEOUT_MS
            conn.setRequestProperty("Accept", "text/html")
            conn.setRequestProperty("User-Agent", userAgent)
            cookies.getCookie(WebiskamUrls.KONTA)?.let { conn.setRequestProperty("Cookie", it) }
            val status = conn.responseCode
            // As a browser would keep them: WebISKAM renews its login ticket this way.
            val setCookies = conn.headerFields.entries.filter { it.key.equals("Set-Cookie", ignoreCase = true) }.flatMap { it.value }
            if (setCookies.isNotEmpty()) {
                setCookies.forEach { cookies.setCookie(WebiskamUrls.KONTA, it) }
                cookies.flush()
            }
            return when (status) {
                in 300..399 -> JSONObject().put("redirected", true)
                in 200..299 -> JSONObject().put("redirected", false).put("text", conn.inputStream.use { String(it.readBytes(), Charsets.UTF_8) })
                else -> throw Refused("WebISKAM: HTTP $status")
            }
        } catch (e: IOException) {
            throw Refused("WebISKAM neodpovídá (${e.message ?: e.javaClass.simpleName})")
        } finally {
            conn.disconnect()
        }
    }

    /**
     * session.hash: the SHA-256 (lowercase hex) of the IS session cookie the web view sends to IS, null without one.
     * Only the hash leaves; the cookie is never handed to the page or logged.
     */
    private fun sessionHash(): String? {
        val values = CookieManager.getInstance().getCookie(IsUrls.HOME).orEmpty().split(';')
            .map { it.trim() }
            .filter { it.startsWith("$SESSION_COOKIE=") }
        if (values.size > 1) throw Refused("IS má ${values.size} cookies $SESSION_COOKIE.")
        val value = values.singleOrNull()?.substringAfter('=') ?: return null
        return MessageDigest.getInstance("SHA-256").digest(value.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it.toInt() and 0xff) }
    }

    private fun parse(url: String): URI = try {
        URI(url)
    } catch (_: URISyntaxException) {
        throw Refused("invalid url")
    }

    companion object {
        // One store and one ordered thread per process, not per activity: a write still queued by the page
        // of an activity being recreated must not race the new one's, or land in a stale copy of the data.
        private var store: JsonStore? = null
        private val serial = Executors.newSingleThreadExecutor()
        private val network = Executors.newCachedThreadPool()

        @Synchronized
        private fun storeOf(context: Context): JsonStore =
            store ?: JsonStore(File(context.applicationContext.filesDir, "storage.json")).also { store = it }

        private const val TAG = "Isplus"
        private const val SESSION_COOKIE = "UISAuth"
        private const val MAX_REDIRECTS = 5
        private const val TIMEOUT_MS = 20_000
    }
}
