package cz.bohous04.isplus

import android.net.Uri

object IsUrls {
    const val ORIGIN = "https://is.mendelu.cz"
    const val HOME = "$ORIGIN/auth/"

    /** The login form's "eID (NIA)" button: IS redirects from here to nia.identita.gov.cz (SAML). */
    const val EID_LOGIN_PATH = "/system/nia.pl"

    /** Origins fetchText may read, the same list as src/background.ts. */
    val FETCH_ORIGINS = setOf("https://sklubpixie.cz", "https://skm.mendelu.cz")

    /** scripts/shot.mjs's MUTATING list, copied into BuildConfig at build time so the two cannot drift. */
    val MUTATING = Regex(BuildConfig.MUTATING_PATTERN, RegexOption.IGNORE_CASE)

    fun origin(uri: Uri): String? {
        val scheme = uri.scheme?.lowercase() ?: return null
        val host = uri.host?.lowercase() ?: return null
        val defaultPort = if (scheme == "https") 443 else if (scheme == "http") 80 else -1
        return if (uri.port == -1 || uri.port == defaultPort) "$scheme://$host" else "$scheme://$host:${uri.port}"
    }

    fun isIs(uri: Uri): Boolean = origin(uri) == ORIGIN

    /** http://is.mendelu.cz only redirects to https, so it stays in the app too. */
    fun isIsHost(uri: Uri): Boolean = uri.host.equals("is.mendelu.cz", ignoreCase = true) &&
        (uri.scheme.equals("https", true) || uri.scheme.equals("http", true))
}
