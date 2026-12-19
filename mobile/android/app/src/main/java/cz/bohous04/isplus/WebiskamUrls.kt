package cz.bohous04.isplus

import android.net.Uri

/** The fixed WebISKAM addresses of mobile/BRIDGE.md, "WebISKAM": no URL of these ops comes from the page. */
object WebiskamUrls {
    const val ORIGIN = "https://webiskam.mendelu.cz"
    const val KONTA = "$ORIGIN/Konta"
    const val LOGIN = "$ORIGIN/Prihlaseni/AuthShibb"

    private val LOGIN_PATHS = listOf("/prihlaseni", "/shibboleth.sso")

    /**
     * Whether a navigation of the login window has left the sign-in: a WebISKAM page outside its login and
     * Shibboleth paths. Takes the URL as the WebView reports it; a stricter parser (java.net.URI) would refuse
     * what WebView sends unencoded (`|`, spaces in a query) and miss the end of the login.
     */
    fun isPastLogin(uri: Uri): Boolean {
        if (IsUrls.origin(uri) != ORIGIN) return false
        val path = uri.path ?: ""
        return LOGIN_PATHS.none { path.startsWith(it, ignoreCase = true) }
    }
}
