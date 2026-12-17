package cz.bohous04.isplus

import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileNotFoundException

/**
 * chrome.storage.local for the bridge: one JSON object in an app-private file, rewritten atomically
 * (AtomicFile: temp file, fsync, rename) on every change. Holds the student's personal data, so it is
 * never logged. Not thread safe: the bridge calls it from one thread.
 */
class JsonStore(file: File) {
    private val file = AtomicFile(file)
    private var data: JSONObject? = null

    private fun load(): JSONObject {
        data?.let { return it }
        val loaded = try {
            JSONObject(String(file.readFully(), Charsets.UTF_8))
        } catch (_: FileNotFoundException) {
            JSONObject()
        }
        data = loaded
        return loaded
    }

    /** The stored values of [keys] that exist, or everything for null. */
    fun get(keys: JSONArray?): JSONObject {
        val all = load()
        if (keys == null) return JSONObject(all.toString())
        val out = JSONObject()
        for (i in 0 until keys.length()) {
            val key = keys.getString(i)
            if (all.has(key)) out.put(key, all.get(key))
        }
        return out
    }

    fun set(items: JSONObject) = change { next -> items.keys().forEach { next.put(it, items.get(it)) } }

    fun remove(keys: JSONArray) = change { next -> for (i in 0 until keys.length()) next.remove(keys.getString(i)) }

    // The new state reaches memory only after it is on disk, so a failed write changes nothing.
    private fun change(edit: (JSONObject) -> Unit) {
        val next = JSONObject(load().toString())
        edit(next)
        val out = file.startWrite()
        try {
            out.write(next.toString().toByteArray(Charsets.UTF_8))
            file.finishWrite(out)
        } catch (e: Exception) {
            file.failWrite(out)
            throw e
        }
        data = next
    }
}
