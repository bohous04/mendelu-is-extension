package cz.bohous04.isplus

import android.app.UiModeManager
import android.content.Context
import android.content.res.Configuration
import android.os.Build

/**
 * The dashboard's Vzhled setting (bridge op `theme.set`) for the native side: "light", "dark", or null to
 * follow the system. Kept in SharedPreferences, so a cold start already draws the chosen scheme.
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

    /**
     * Android 12+ keeps the app's night mode itself and applies it to the launch splash too, which a
     * configuration override cannot reach. The change recreates the activity.
     */
    fun tellSystem(context: Context, scheme: String?) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        val mode = when (scheme) {
            "dark" -> UiModeManager.MODE_NIGHT_YES
            "light" -> UiModeManager.MODE_NIGHT_NO
            else -> UiModeManager.MODE_NIGHT_AUTO
        }
        context.getSystemService(UiModeManager::class.java).setApplicationNightMode(mode)
    }
}
