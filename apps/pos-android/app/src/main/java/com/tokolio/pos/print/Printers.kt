package com.tokolio.pos.print

import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/** A printer the owner set up on this device. Same shape as pos-web's `NativePrinter` (lib/native-printer.ts). */
data class Printer(
    val id: String,
    val name: String,
    val kind: String,
    val address: String,
    val paper: Int,
    val receipt: Boolean,
    val drawer: Boolean,
    val stations: List<String>,
    val connected: Boolean?,
) {
    fun toJson(): JSONObject = JSONObject()
        .put("id", id)
        .put("name", name)
        .put("kind", kind)
        .put("address", address)
        .put("paper", paper)
        .put("receipt", receipt)
        .put("drawer", drawer)
        .put("stations", JSONArray(stations))
        .put("connected", connected ?: JSONObject.NULL)

    companion object {
        val KINDS = setOf("sunmi", "bluetooth", "lan", "usb")

        /** A printer from the page's JSON; null when it is not one. A new printer gets an id here. */
        fun fromJson(o: JSONObject, keepConnected: Boolean? = null): Printer? {
            val kind = o.optString("kind")
            val name = o.optString("name").trim().take(40)
            if (kind !in KINDS || name.isEmpty()) return null
            val id = o.optString("id").ifBlank { UUID.randomUUID().toString() }
            val stations = o.optJSONArray("stations")?.let { a -> (0 until a.length()).map { a.optString(it) }.filter { it.isNotBlank() } }
                ?: emptyList()
            return Printer(
                id = id,
                name = name,
                kind = kind,
                address = o.optString("address").trim(),
                paper = if (o.optInt("paper") == 80) 80 else 58,
                receipt = o.optBoolean("receipt"),
                drawer = o.optBoolean("receipt") && o.optBoolean("drawer"),
                stations = stations,
                connected = if (o.has("connected") && !o.isNull("connected")) o.optBoolean("connected") else keepConnected,
            )
        }
    }
}

/** The lines and drawer flag of one print job from the page. */
data class Job(val printerId: String, val lines: List<SlipLine>, val drawer: Boolean) {
    companion object {
        fun fromJson(o: JSONObject): Job {
            val arr = o.optJSONArray("lines") ?: JSONArray()
            val lines = (0 until arr.length()).mapNotNull { i ->
                val l = arr.optJSONObject(i) ?: return@mapNotNull null
                SlipLine(
                    text = l.optString("t"),
                    align = l.optString("a", "l").firstOrNull() ?: 'l',
                    bold = l.optBoolean("b"),
                    double = l.optInt("s") == 2,
                )
            }
            return Job(o.optString("printerId"), lines, o.optBoolean("drawer"))
        }
    }
}

/** "192.168.1.50" or "192.168.1.50:9100" to host and port; 9100 is the usual raw printing port. */
fun lanTarget(address: String): Pair<String, Int> {
    val parts = address.trim().split(":")
    val port = parts.getOrNull(1)?.toIntOrNull()?.takeIf { it in 1..65535 } ?: 9100
    return parts[0] to port
}
