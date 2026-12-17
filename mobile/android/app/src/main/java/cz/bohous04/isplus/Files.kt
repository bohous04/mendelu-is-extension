package cz.bohous04.isplus

import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Intent
import android.media.MediaScannerConnection
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

/** Saving files to Downloads and opening them in a viewer, for the bridge's file.* ops and for IS downloads. */
class Files(private val activity: MainActivity) {
    private val incomingDir = File(activity.cacheDir, "incoming")
    private val sharedDir = File(activity.cacheDir, "shared")

    private class Incoming(val name: String, val mime: String, val size: Long, val action: String, val file: File) {
        var written = 0L
    }

    private val incoming = HashMap<String, Incoming>()

    init {
        // Files handed to a viewer must outlive the hand-over (and a recreated activity), so they are
        // cleared once per process, on the next launch.
        synchronized(Files) {
            if (!cleaned) {
                incomingDir.deleteRecursively()
                sharedDir.deleteRecursively()
                cleaned = true
            }
        }
    }

    fun begin(name: String, mime: String, size: Long, action: String): String {
        require(action == "save" || action == "open") { "Neznámá akce se souborem: $action" }
        require(size >= 0) { "Neplatná velikost souboru: $size" }
        incomingDir.mkdirs()
        val id = UUID.randomUUID().toString()
        incoming[id] = Incoming(cleanName(name), mime, size, action, File(incomingDir, id))
        return id
    }

    fun chunk(id: String, data: String) {
        val f = incoming[id] ?: throw IllegalStateException("Neznámý přenos souboru")
        val bytes = Base64.decode(data, Base64.DEFAULT)
        check(f.written + bytes.size <= f.size) { "Soubor je delší, než bylo ohlášeno" }
        FileOutputStream(f.file, true).use { it.write(bytes) }
        f.written += bytes.size
    }

    /** Runs on the bridge thread; returns once the save is done or the viewer is up. */
    fun end(id: String) {
        val f = incoming.remove(id) ?: throw IllegalStateException("Neznámý přenos souboru")
        try {
            check(f.written == f.size) { "Soubor nedorazil celý (${f.written} z ${f.size} B)" }
            if (f.action == "save") {
                saveToDownloads(f.file, f.name, f.mime)
                activity.onMain { activity.toast("Uloženo do Stažených souborů: ${f.name}") }
            } else {
                open(f.file, f.name, f.mime)
            }
        } finally {
            f.file.delete()
        }
    }

    fun abort(id: String) {
        incoming.remove(id)?.file?.delete()
    }

    /** Copies [source] into the public Downloads folder under [name] (the system adds a number when taken). */
    fun saveToDownloads(source: File, name: String, mime: String) {
        val type = realMime(mime, name)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = activity.contentResolver
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, name)
                put(MediaStore.Downloads.MIME_TYPE, type)
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                ?: throw IllegalStateException("Systém nepovolil vytvořit soubor ve Stažených souborech")
            try {
                (resolver.openOutputStream(uri) ?: throw IllegalStateException("Soubor ve Stažených souborech nejde otevřít"))
                    .use { out -> source.inputStream().use { it.copyTo(out) } }
                resolver.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
            } catch (e: Exception) {
                resolver.delete(uri, null, null)
                throw e
            }
        } else {
            check(activity.awaitLegacyWritePermission()) { "Bez oprávnění k úložišti nejde soubor uložit" }
            @Suppress("DEPRECATION")
            val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS).apply { mkdirs() }
            val target = freeFile(dir, name)
            source.copyTo(target)
            MediaScannerConnection.scanFile(activity, arrayOf(target.path), arrayOf(type), null)
        }
    }

    private fun open(source: File, name: String, mime: String) {
        // Its own folder, so the viewer shows the real file name.
        val dir = File(sharedDir, UUID.randomUUID().toString()).apply { mkdirs() }
        val file = File(dir, name)
        source.copyTo(file)
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.files", file)
        val intent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, realMime(mime, name))
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        activity.onMain {
            try {
                activity.startActivity(intent)
            } catch (_: ActivityNotFoundException) {
                throw IllegalStateException("V telefonu není aplikace, která by soubor $name otevřela")
            }
        }
    }

    companion object {
        private var cleaned = false

        fun cleanName(name: String): String {
            val clean = name.replace(Regex("[/\\\\:*?\"<>|\\u0000-\\u001f]"), "_").trim().trim('.').take(150)
            return clean.ifEmpty { "soubor" }
        }

        /** The declared type, or the one the extension implies when the page only knew octet-stream. */
        fun realMime(mime: String, name: String): String {
            if (mime.isNotBlank() && mime != "application/octet-stream") return mime.substringBefore(';').trim()
            val ext = name.substringAfterLast('.', "").lowercase()
            return MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
        }

        private fun freeFile(dir: File, name: String): File {
            val base = name.substringBeforeLast('.')
            val ext = name.substringAfterLast('.', "").let { if (it.isEmpty() || it == name) "" else ".$it" }
            var file = File(dir, name)
            var n = 1
            while (file.exists()) file = File(dir, "$base (${n++})$ext")
            return file
        }
    }
}
