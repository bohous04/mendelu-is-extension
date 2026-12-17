package cz.bohous04.isplus

import android.content.Context
import android.content.res.Configuration

/**
 * The dashboard's Vzhled setting (bridge op `theme.set`) for the native side: "light", "dark", or null to
 * follow the system. Kept in SharedPreferences, so a cold start already draws the chosen scheme.
 *
 * Not UiModeManager.setApplicationNightMode (Android 12+), although that would reach the launch splash:
 * it has no "follow the system" value (MODE_NIGHT_AUTO and CUSTOM go by the time of day) and keeps its
 * mode until the app's data is cleared, so "system" could never be restored.
 */
object AppTheme {
    private const val PREFS = "isplus"
    private const val KEY = "theme"

    fun saved(context: Context): String? = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)

    /** False when the scheme is already the saved one, so the page's report on every load changes nothing. */
    fun save(context: Context, scheme: String?): Boolean {
        if (saved(context) == scheme) return false
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().apply {
            if (scheme == null) remove(KEY) else putString(KEY, scheme)
        }.commit()
        return true
    }

    /** The uiMode night bits for a configuration override, or null to keep the system's. */
    fun nightBits(scheme: String?): Int? = when (scheme) {
        "dark" -> Configuration.UI_MODE_NIGHT_YES
        "light" -> Configuration.UI_MODE_NIGHT_NO
        else -> null
    }
}
