package cz.bohous04.isplus

import android.net.Uri
import android.util.Log
import android.webkit.CookieManager
import android.webkit.DownloadListener
import android.webkit.URLUtil
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLDecoder
import java.util.concurrent.Executors

/**
 * Files IS starts by navigation (Content-Disposition: attachment, or a type the WebView cannot show):
 * fetched again natively with the IS session cookies and saved to Downloads. Downloads from other
 * origins go to the system browser, which has its own download manager.
 */
class IsDownloads(private val activity: MainActivity, private val files: Files) : DownloadListener {
    private val worker = Executors.newSingleThreadExecutor()

    override fun onDownloadStart(url: String, userAgent: String, contentDisposition: String?, mimetype: String?, contentLength: Long) {
        val uri = Uri.parse(url)
        if (!IsUrls.isIs(uri)) {
            activity.openExternally(uri)
            return
        }
        // The WebView already sent this request once; a second one must never repeat a change in IS.
        if (IsUrls.MUTATING.containsMatchIn(url)) {
            activity.toast("Tento odkaz IS mění data, aplikace ho znovu neotevře")
            return
        }
        val guessed = dispositionName(contentDisposition) ?: URLUtil.guessFileName(url, contentDisposition, mimetype)
        activity.toast("Stahuji ${Files.cleanName(guessed)}…")
        worker.execute {
            val temp = File.createTempFile("download", null, activity.cacheDir)
            try {
                val (name, type) = fetch(url, userAgent, temp, guessed, mimetype)
                files.saveToDownloads(temp, name, type)
                activity.runOnUiThread { activity.toast("Uloženo do Stažených souborů: $name") }
            } catch (e: Exception) {
                Log.w(TAG, "download failed: ${e.javaClass.simpleName}")
                activity.runOnUiThread { activity.toast("Soubor se nepodařilo stáhnout: ${e.message ?: e.javaClass.simpleName}") }
            } finally {
                temp.delete()
            }
        }
    }

    /** GETs [url] with the session cookies into [into]; returns the file name and type of the response. */
    private fun fetch(url: String, userAgent: String, into: File, guessed: String, mimetype: String?): Pair<String, String> {
        var target = URL(url)
        repeat(MAX_REDIRECTS + 1) {
            // The session cookies go to IS only, so a redirect elsewhere ends the download.
            check(IsUrls.isIs(Uri.parse(target.toString()))) { "IS přesměrovalo stahování mimo IS" }
            check(!IsUrls.MUTATING.containsMatchIn(target.toString())) { "IS přesměrovalo na odkaz, který mění data" }
            val conn = target.openConnection() as HttpURLConnection
            try {
                conn.instanceFollowRedirects = false
                conn.connectTimeout = TIMEOUT_MS
                conn.readTimeout = TIMEOUT_MS
                conn.setRequestProperty("User-Agent", userAgent)
                CookieManager.getInstance().getCookie(target.toString())?.let { conn.setRequestProperty("Cookie", it) }
                val status = conn.responseCode
                if (status in 300..399 && conn.getHeaderField("Location") != null) {
                    target = URL(target, conn.getHeaderField("Location"))
                    return@repeat
                }
                check(status in 200..299) { "HTTP $status" }
                into.outputStream().use { out -> conn.inputStream.use { it.copyTo(out) } }
                val name = Files.cleanName(dispositionName(conn.getHeaderField("Content-Disposition")) ?: guessed)
                return name to Files.realMime(conn.contentType ?: mimetype ?: "", name)
            } finally {
                conn.disconnect()
            }
        }
        throw IllegalStateException("Příliš mnoho přesměrování")
    }

    companion object {
        private const val TAG = "Isplus"
        private const val MAX_REDIRECTS = 5
        private const val TIMEOUT_MS = 30_000

        /** The file name in a Content-Disposition header; RFC 6266 filename* wins over filename (as src/mobile/shim.ts). */
        fun dispositionName(header: String?): String? {
            if (header.isNullOrBlank()) return null
            Regex("""filename\*\s*=\s*([^']*)'[^']*'([^;]+)""", RegexOption.IGNORE_CASE).find(header)?.let { m ->
                val charset = m.groupValues[1].ifBlank { "UTF-8" }
                runCatching { return URLDecoder.decode(m.groupValues[2].trim().replace("+", "%2B"), charset) }
            }
            val plain = Regex("""filename\s*=\s*("([^"]*)"|[^;]+)""", RegexOption.IGNORE_CASE).find(header) ?: return null
            return plain.groupValues[2].ifEmpty { plain.groupValues[1] }.trim().ifEmpty { null }
        }
    }
}
