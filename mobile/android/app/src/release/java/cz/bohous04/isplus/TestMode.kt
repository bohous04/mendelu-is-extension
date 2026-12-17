package cz.bohous04.isplus

import android.content.Context
import android.content.Intent

/** Release builds have no test mode. */
object TestMode {
    @Suppress("UNUSED_PARAMETER")
    fun from(context: Context, intent: Intent): TestSession? = null
}
