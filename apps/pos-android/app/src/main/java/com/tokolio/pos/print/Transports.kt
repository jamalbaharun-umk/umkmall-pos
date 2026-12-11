package com.tokolio.pos.print

import android.annotation.SuppressLint
import android.bluetooth.BluetoothManager
import android.content.Context
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbManager
import com.sunmi.peripheral.printer.InnerPrinterCallback
import com.sunmi.peripheral.printer.InnerPrinterManager
import com.sunmi.peripheral.printer.SunmiPrinterService
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import java.util.UUID

/** Why a print failed, in pos-web's words (`PrintError` in lib/native-printer.ts). */
class PrintFailure(val code: String) : Exception(code)

/** Sends ESC/POS bytes to one printer; throws [PrintFailure] or [IOException]. */
fun interface Transport {
    fun send(bytes: ByteArray, drawer: Boolean)
}

/** Sunmi's built-in printer through Sunmi's printer service. Bound once when the app starts. */
object Sunmi {
    @Volatile
    var service: SunmiPrinterService? = null
        private set

    fun bind(context: Context) {
        try {
            InnerPrinterManager.getInstance().bindService(context.applicationContext, object : InnerPrinterCallback() {
                override fun onConnected(s: SunmiPrinterService) {
                    service = s
                }

                override fun onDisconnected() {
                    service = null
                }
            })
        } catch (_: Exception) {
            service = null // not a Sunmi device
        }
    }

    val transport = Transport { bytes, drawer ->
        val s = service ?: throw PrintFailure("offline")
        // updatePrinterState: 1 ready, 4 out of paper, 2/3/5+ not ready (Sunmi's documented codes).
        when (s.updatePrinterState()) {
            1 -> Unit
            4 -> throw PrintFailure("no_paper")
            else -> throw PrintFailure("offline")
        }
        s.sendRAWData(bytes, null)
        if (drawer) runCatching { s.openDrawer(null) }
    }
}

private val SPP: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")

@SuppressLint("MissingPermission") // the bridge checks BLUETOOTH_CONNECT before it gets here
fun bluetoothTransport(context: Context, address: String) = Transport { bytes, _ ->
    val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter ?: throw PrintFailure("offline")
    if (!adapter.isEnabled) throw PrintFailure("offline")
    val device = adapter.getRemoteDevice(address)
    adapter.cancelDiscovery()
    device.createRfcommSocketToServiceRecord(SPP).use { socket ->
        socket.connect()
        socket.outputStream.write(bytes)
        socket.outputStream.flush()
        Thread.sleep(400) // some printers drop the tail of a job when the link closes at once
    }
}

fun lanTransport(address: String) = Transport { bytes, _ ->
    val (host, port) = lanTarget(address)
    Socket().use { socket ->
        socket.connect(InetSocketAddress(host, port), 4000)
        socket.soTimeout = 4000
        socket.getOutputStream().write(bytes)
        socket.getOutputStream().flush()
    }
}

fun usbTransport(context: Context, deviceName: String) = Transport { bytes, _ ->
    val usb = context.getSystemService(UsbManager::class.java) ?: throw PrintFailure("offline")
    val device = usb.deviceList[deviceName] ?: throw PrintFailure("offline")
    if (!usb.hasPermission(device)) throw PrintFailure("offline")
    val (iface, endpoint) = bulkOut(device) ?: throw PrintFailure("offline")
    val conn = usb.openDevice(device) ?: throw PrintFailure("offline")
    try {
        if (!conn.claimInterface(iface, true)) throw PrintFailure("busy")
        var at = 0
        while (at < bytes.size) {
            val n = minOf(4096, bytes.size - at)
            val sent = conn.bulkTransfer(endpoint, bytes, at, n, 3000)
            if (sent <= 0) throw IOException("usb write")
            at += sent
        }
        conn.releaseInterface(iface)
    } finally {
        conn.close()
    }
}

/** The first interface with a bulk OUT endpoint: a USB printer (class 7) or a printer behind a serial chip. */
fun bulkOut(device: android.hardware.usb.UsbDevice): Pair<android.hardware.usb.UsbInterface, android.hardware.usb.UsbEndpoint>? {
    for (i in 0 until device.interfaceCount) {
        val iface = device.getInterface(i)
        for (e in 0 until iface.endpointCount) {
            val ep = iface.getEndpoint(e)
            if (ep.type == UsbConstants.USB_ENDPOINT_XFER_BULK && ep.direction == UsbConstants.USB_DIR_OUT) return iface to ep
        }
    }
    return null
}
