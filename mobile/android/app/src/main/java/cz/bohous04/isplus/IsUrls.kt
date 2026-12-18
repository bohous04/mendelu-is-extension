package cz.bohous04.isplus

import android.net.Uri
import java.net.URI

object IsUrls {
    const val ORIGIN = "https://is.mendelu.cz"
    const val HOME = "$ORIGIN/auth/"

    /** The demo document (mobile/BRIDGE.md, "Demo mode"): served from memory while the demo runs, never asked of IS. */
    const val DEMO = "$ORIGIN/auth/?isplus-demo=1"

    /** The login form's "eID (NIA)" button: IS redirects from here to nia.identita.gov.cz (SAML). */
    const val EID_LOGIN_PATH = "/system/nia.pl"

    /** Origins fetchText may read, the same list as src/background.ts. */
    val FETCH_ORIGINS = setOf("https://sklubpixie.cz", "https://skm.mendelu.cz")

    /** scripts/is-guard.mjs's MUTATING list, copied into BuildConfig at build time so the two cannot drift. */
    val MUTATING = Regex(BuildConfig.MUTATING_PATTERN, RegexOption.IGNORE_CASE)

    fun origin(uri: Uri): String? = origin(uri.scheme, uri.host, uri.port)

    /**
     * The origin of a URL the app itself connects to. java.net.URI is strict: it refuses what
     * android.net.Uri and HttpURLConnection would read differently (`https://evil\@is.mendelu.cz/`),
     * so the origin checked is the host contacted.
     */
    fun origin(uri: URI): String? = origin(uri.scheme, uri.host, uri.port)

    private fun origin(scheme: String?, host: String?, port: Int): String? {
        val s = scheme?.lowercase() ?: return null
        val h = host?.lowercase() ?: return null
        val defaultPort = if (s == "https") 443 else if (s == "http") 80 else -1
        return if (port == -1 || port == defaultPort) "$s://$h" else "$s://$h:$port"
    }

    fun isIs(uri: Uri): Boolean = origin(uri) == ORIGIN

    /** The IS home the dashboard replaces (/auth/ or /auth/index.pl), whatever its query and hash. */
    fun isHome(uri: Uri): Boolean = isIs(uri) && (uri.path == "/auth/" || uri.path == "/auth/index.pl")

    /** http://is.mendelu.cz only redirects to https, so it stays in the app too. */
    fun isIsHost(uri: Uri): Boolean = uri.host.equals("is.mendelu.cz", ignoreCase = true) &&
        (uri.scheme.equals("https", true) || uri.scheme.equals("http", true))
}
