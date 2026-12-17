package cz.bohous04.isplus

import android.net.Uri
import android.util.Log
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * The native side of mobile/BRIDGE.md: `{ id, op, args }` in, `{ id, ok, value? | error }` out, one
 * reply for every request. Storage and file ops run in order on one thread; fetchText runs apart so a
 * slow menza site does not hold up storage.
 */
class Bridge(private val activity: MainActivity) : WebViewCompat.WebMessageListener {
    private val store = JsonStore(File(activity.filesDir, "storage.json"))
    val files = Files(activity)
    private val serial = Executors.newSingleThreadExecutor()
    private val network = Executors.newCachedThreadPool()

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
        when (op) {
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
            else -> reply(Result.failure(Refused("Aplikace nezná požadavek $op")))
        }
    }

    private fun encode(id: Any?, result: Result<Any?>): String {
        val out = JSONObject().put("id", id ?: JSONObject.NULL)
        result.fold(
            onSuccess = { value -> out.put("ok", true).put("value", value) },
            onFailure = { e ->
                // Only the kind of failure is logged: messages can carry the student's data.
                if (e !is Refused) Log.w(TAG, "bridge: ${e.javaClass.simpleName}")
                out.put("ok", false).put("error", e.message ?: e.javaClass.simpleName)
            },
        )
        return out.toString()
    }

    /** GET without cookies from the allow-listed origins; redirects are followed only within them. */
    private fun fetchText(url: String): String {
        var target = URL(url)
        repeat(MAX_REDIRECTS + 1) {
            val origin = IsUrls.origin(Uri.parse(target.toString()))
            if (origin !in IsUrls.FETCH_ORIGINS) throw Refused("origin not allowed: $origin")
            val conn = target.openConnection() as HttpURLConnection
            try {
                conn.instanceFollowRedirects = false
                conn.connectTimeout = TIMEOUT_MS
                conn.readTimeout = TIMEOUT_MS
                conn.setRequestProperty("Accept", "text/html,application/xhtml+xml,*/*")
                val status = conn.responseCode
                if (status in 300..399 && conn.getHeaderField("Location") != null) {
                    target = URL(target, conn.getHeaderField("Location"))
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

    companion object {
        private const val TAG = "Isplus"
        private const val MAX_REDIRECTS = 5
        private const val TIMEOUT_MS = 20_000
    }
}
