package com.tokolio.pos.print

import java.io.ByteArrayOutputStream

/** One line of a slip as pos-web laid it out (lib/slip.ts): the text already fits the paper. */
data class SlipLine(val text: String, val align: Char = 'l', val bold: Boolean = false, val double: Boolean = false)

/**
 * ESC/POS bytes for a slip. pos-web did the layout, so this only styles each line (alignment, bold, double size),
 * feeds the paper past the cutter and cuts. Text is plain ASCII: pos-web swapped every other sign already, and anything
 * left is printed as "?".
 */
object EscPos {
    private const val ESC: Byte = 0x1B
    private const val GS: Byte = 0x1D

    fun encode(lines: List<SlipLine>, drawer: Boolean): ByteArray {
        val out = ByteArrayOutputStream()
        out.write(byteArrayOf(ESC, '@'.code.toByte())) // reset
        if (drawer) out.write(drawerPulse())
        for (line in lines) {
            out.write(byteArrayOf(ESC, 'a'.code.toByte(), alignOf(line.align)))
            out.write(byteArrayOf(ESC, 'E'.code.toByte(), if (line.bold) 1 else 0))
            out.write(byteArrayOf(GS, '!'.code.toByte(), if (line.double) 0x11 else 0x00))
            out.write(ascii(line.text))
            out.write('\n'.code)
        }
        out.write(byteArrayOf(ESC, 'a'.code.toByte(), 0, ESC, 'E'.code.toByte(), 0, GS, '!'.code.toByte(), 0))
        out.write(byteArrayOf(ESC, 'd'.code.toByte(), 4)) // feed past the cutter
        out.write(byteArrayOf(GS, 'V'.code.toByte(), 66, 0)) // partial cut where the printer has a cutter
        return out.toByteArray()
    }

    /** Opens the cash drawer on pin 2 (ESC p 0, 50 ms on, 500 ms off). */
    fun drawerPulse(): ByteArray = byteArrayOf(ESC, 'p'.code.toByte(), 0, 25, 250.toByte())

    private fun alignOf(a: Char): Byte = when (a) {
        'c' -> 1
        'r' -> 2
        else -> 0
    }

    fun ascii(text: String): ByteArray =
        text.map { c -> if (c.code in 0x20..0x7E) c.code.toByte() else '?'.code.toByte() }.toByteArray()
}
