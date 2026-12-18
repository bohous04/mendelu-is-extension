package cz.bohous04.isplus

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.wifi.WifiEnterpriseConfig
import android.net.wifi.WifiManager
import android.net.wifi.WifiNetworkSuggestion
import android.os.Build
import android.provider.Settings
import android.util.Base64
import androidx.activity.result.ActivityResult
import androidx.annotation.RequiresApi
import org.json.JSONException
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.security.PrivateKey
import java.security.cert.CertificateException
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate

/**
 * eduroam.* of mobile/BRIDGE.md: the system saves the eduroam network from IS's certificate. The PKCS#12 is
 * opened in memory only and handed to the Wi-Fi stack, which keeps it in its own keystore; nothing is written
 * here or logged. Android 11+ shows the system's "save this network?" dialog (the network then belongs to the
 * user, as if added in Settings); Android 10 has only app suggestions, which the user allows from a notification
 * once the network is in range. Older versions keep the manual steps (available is false).
 */
class Eduroam(private val activity: MainActivity) {
    /** A refusal whose message is meant for the student as is. */
    class Refused(message: String) : Exception(message)

    fun available(): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q

    /** Answers `done` once with saved / already / cancelled / failed, or a failure. Any thread but the main one. */
    fun install(args: JSONObject, done: (Result<String>) -> Unit) {
        if (!available()) return done(Result.failure(Refused("Tahle verze Androidu síť z aplikace neuloží, nastav ji ručně.")))
        val suggestion = try {
            suggestion(args)
        } catch (e: Exception) {
            return done(Result.failure(e))
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            activity.runOnUiThread { activity.addNetworks(addNetworksIntent(suggestion)) { done(it.map(::addResult)) } }
        } else {
            done(runCatching { suggest(suggestion) })
        }
    }

    private fun suggestion(args: JSONObject): WifiNetworkSuggestion = try {
        build(args)
    } catch (_: JSONException) {
        throw Refused("Aplikace dostala neúplný certifikát.")
    } catch (_: GeneralSecurityException) {
        throw Refused("Certifikát z IS nejde otevřít.")
    }

    private fun build(args: JSONObject): WifiNetworkSuggestion {
        val password = args.getString("password").toCharArray()
        val keys = KeyStore.getInstance("PKCS12")
        try {
            keys.load(ByteArrayInputStream(decode(args.getString("p12"))), password)
        } catch (_: IOException) {
            // PKCS12 reports a wrong password as an IOException; the bytes are IS's own file, so that is the likely cause.
            throw Refused("Certifikát z IS nejde otevřít jeho heslem.")
        }
        val alias = keys.aliases().toList().firstOrNull { keys.isKeyEntry(it) } ?: throw Refused("V certifikátu z IS chybí klíč.")
        val key = keys.getKey(alias, password) as? PrivateKey ?: throw Refused("V certifikátu z IS chybí klíč.")
        val cert = keys.getCertificate(alias) as? X509Certificate ?: throw Refused("V certifikátu z IS chybí certifikát.")
        val ca = try {
            CertificateFactory.getInstance("X.509").generateCertificate(ByteArrayInputStream(decode(args.getString("ca")))) as X509Certificate
        } catch (_: CertificateException) {
            throw Refused("Kořenový certifikát z IS nejde přečíst.")
        }
        val enterprise = WifiEnterpriseConfig().apply {
            eapMethod = WifiEnterpriseConfig.Eap.TLS
            caCertificate = ca
            // The university's Android guide checks the server by its domain, not by a certificate name.
            domainSuffixMatch = args.getString("domain")
            identity = args.getString("identity")
            setClientKeyEntry(key, cert)
        }
        return WifiNetworkSuggestion.Builder()
            .setSsid(args.getString("ssid"))
            .setWpa2EnterpriseConfig(enterprise)
            .build()
    }

    private fun decode(base64: String): ByteArray = try {
        Base64.decode(base64, Base64.DEFAULT)
    } catch (_: IllegalArgumentException) {
        throw Refused("Certifikát z IS přišel poškozený.")
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private fun addNetworksIntent(suggestion: WifiNetworkSuggestion) =
        Intent(Settings.ACTION_WIFI_ADD_NETWORKS).putParcelableArrayListExtra(Settings.EXTRA_WIFI_NETWORK_LIST, arrayListOf(suggestion))

    @RequiresApi(Build.VERSION_CODES.R)
    private fun addResult(result: ActivityResult): String {
        if (result.resultCode != Activity.RESULT_OK) return "cancelled"
        return when (result.data?.getIntegerArrayListExtra(Settings.EXTRA_WIFI_NETWORK_RESULT_LIST)?.firstOrNull()) {
            Settings.ADD_WIFI_RESULT_SUCCESS -> "saved"
            Settings.ADD_WIFI_RESULT_ALREADY_EXISTS -> "already"
            else -> "failed"
        }
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    private fun suggest(suggestion: WifiNetworkSuggestion): String {
        val wifi = activity.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        // A suggestion is the same one by SSID and security alone, so a renewed certificate would be refused as a duplicate.
        wifi.removeNetworkSuggestions(listOf(suggestion))
        return when (wifi.addNetworkSuggestions(listOf(suggestion))) {
            WifiManager.STATUS_NETWORK_SUGGESTIONS_SUCCESS -> "saved"
            WifiManager.STATUS_NETWORK_SUGGESTIONS_ERROR_ADD_DUPLICATE -> "already"
            // The user turned this app's network suggestions off earlier.
            WifiManager.STATUS_NETWORK_SUGGESTIONS_ERROR_APP_DISALLOWED ->
                throw Refused("Telefon návrhy sítí od IS Mendelu+ nepovoluje. Povol je v nastavení Wi-Fi a klepni znovu.")
            else -> "failed"
        }
    }
}
