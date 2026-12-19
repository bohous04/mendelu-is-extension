package cz.bohous04.isplus

import java.net.URI
import java.net.URISyntaxException

/** The fixed WebISKAM addresses of mobile/BRIDGE.md, "WebISKAM": no URL of these ops comes from the page. */
object WebiskamUrls {
    const val ORIGIN = "https://webiskam.mendelu.cz"
    const val KONTA = "$ORIGIN/Konta"
    const val LOGIN = "$ORIGIN/Prihlaseni/AuthShibb"

    private val LOGIN_PATHS = listOf("/prihlaseni", "/shibboleth.sso")

    /**
     * Whether a navigation of the login window has left the sign-in: a WebISKAM page outside its login and
     * Shibboleth paths, reached only once the redirect before it has brought the login cookies.
     */
    fun isPastLogin(url: String): Boolean {
        val uri = try {
            URI(url)
        } catch (_: URISyntaxException) {
            return false
        }
        if (IsUrls.origin(uri) != ORIGIN) return false
        val path = uri.path ?: ""
        return LOGIN_PATHS.none { path.startsWith(it, ignoreCase = true) }
    }
}
