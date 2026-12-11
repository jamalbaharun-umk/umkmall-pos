package com.tokolio.pos.print

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * `window.TokolioPrinter`, the contract of pos-web's lib/native-printer.ts (plan ruling R35). Every call takes and
 * answers JSON strings. A print answers a job id at once and its result later as the `tokolio-print` event. Calls are
 * honoured only while the WebView shows the POS's own origin ([isTrusted]), so a page the WebView was sent to cannot
 * print or read the printers.
 */
class PrinterBridge(
    private val activity: Activity,
    private val webView: WebView,
    private val version: String,
    private val isTrusted: () -> Boolean,
) {
    private val prefs = activity.getSharedPreferences("printers", Context.MODE_PRIVATE)
    private val main = Handler(Looper.getMainLooper())
    // One queue per printer: two jobs never talk to the same printer at once, other printers are not held up.
    private val queues = ConcurrentHashMap<String, ExecutorService>()

    @Synchronized
    private fun load(): MutableList<Printer> {
        val arr = runCatching { JSONArray(prefs.getString("list", "[]")) }.getOrDefault(JSONArray())
        return (0 until arr.length()).mapNotNull { arr.optJSONObject(it)?.let(Printer::fromJson) }.toMutableList()
    }

    @Synchronized
    private fun store(list: List<Printer>) {
        prefs.edit().putString("list", JSONArray(list.map { it.toJson() }).toString()).apply()
    }

    @Synchronized
    private fun markConnected(id: String, ok: Boolean) {
        store(load().map { if (it.id == id) it.copy(connected = ok) else it })
    }

    @JavascriptInterface
    fun info(): String {
        if (!isTrusted()) return "null"
        return JSONObject().put("version", version).put("printers", JSONArray(load().map { it.toJson() })).toString()
    }

    @SuppressLint("MissingPermission")
    @JavascriptInterface
    fun discover(kind: String): String {
        if (!isTrusted()) return """{"found":[]}"""
        val found = JSONArray()
        var needsPermission = false
        when (kind) {
            "sunmi" -> if (Sunmi.service != null) found.put(entry("sunmi", "builtin", "Printer bawaan Sunmi"))
            "bluetooth" -> {
                if (!bluetoothAllowed()) {
                    needsPermission = true
                    main.post { activity.requestPermissions(arrayOf(Manifest.permission.BLUETOOTH_CONNECT), 41) }
                } else {
                    val adapter = activity.getSystemService(BluetoothManager::class.java)?.adapter
                    adapter?.bondedDevices?.forEach { d -> found.put(entry("bluetooth", d.address, d.name ?: d.address)) }
                }
            }
            "usb" -> {
                val usb = activity.getSystemService(UsbManager::class.java)
                usb?.deviceList?.values?.filter { bulkOut(it) != null }?.forEach { d ->
                    if (!usb.hasPermission(d)) {
                        val flags = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
                        val pi = PendingIntent.getBroadcast(activity, 0, Intent("com.tokolio.pos.USB").setPackage(activity.packageName), flags)
                        usb.requestPermission(d, pi)
                    }
                    found.put(entry("usb", d.deviceName, d.productName ?: "Printer USB"))
                }
            }
        }
        return JSONObject().put("found", found).put("needsPermission", needsPermission).toString()
    }

    @JavascriptInterface
    fun save(json: String): String {
        if (!isTrusted()) return "null"
        val incoming = runCatching { JSONObject(json) }.getOrNull() ?: return "null"
        val list = load()
        val before = list.find { it.id == incoming.optString("id") }
        val p = Printer.fromJson(incoming, keepConnected = before?.connected) ?: return "null"
        val updated = if (before == null) list + p else list.map { if (it.id == p.id) p else it }
        store(updated)
        return p.toJson().toString()
    }

    @JavascriptInterface
    fun remove(id: String) {
        if (!isTrusted()) return
        store(load().filter { it.id != id })
        queues.remove(id)?.shutdown()
    }

    @JavascriptInterface
    fun print(json: String): String {
        val jobId = UUID.randomUUID().toString()
        if (!isTrusted()) return jobId // never answered: the page times out
        val job = runCatching { Job.fromJson(JSONObject(json)) }.getOrNull()
        val printer = job?.let { j -> load().find { it.id == j.printerId } }
        if (job == null || printer == null) {
            answer(jobId, false, "unknown_printer")
            return jobId
        }
        queues.getOrPut(printer.id) { Executors.newSingleThreadExecutor() }.execute {
            val error = try {
                transportOf(printer).send(EscPos.encode(job.lines, job.drawer && printer.drawer && printer.kind != "sunmi"), job.drawer && printer.drawer)
                null
            } catch (f: PrintFailure) {
                f.code
            } catch (_: IOException) {
                "offline"
            } catch (_: SecurityException) {
                "offline"
            } catch (_: Exception) {
                "failed"
            }
            markConnected(printer.id, error == null || error == "no_paper")
            answer(jobId, error == null, error)
        }
        return jobId
    }

    private fun transportOf(p: Printer): Transport = when (p.kind) {
        "sunmi" -> Sunmi.transport
        "bluetooth" -> if (bluetoothAllowed()) bluetoothTransport(activity, p.address) else Transport { _, _ -> throw PrintFailure("offline") }
        "usb" -> usbTransport(activity, p.address)
        else -> lanTransport(p.address)
    }

    private fun bluetoothAllowed() =
        Build.VERSION.SDK_INT < 31 || activity.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED

    private fun entry(kind: String, address: String, name: String) =
        JSONObject().put("kind", kind).put("address", address).put("name", name)

    private fun answer(jobId: String, ok: Boolean, error: String?) {
        val detail = JSONObject().put("jobId", jobId).put("ok", ok).put("error", error ?: JSONObject.NULL)
        main.post {
            if (isTrusted()) webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('tokolio-print',{detail:$detail}))", null)
        }
    }
}
