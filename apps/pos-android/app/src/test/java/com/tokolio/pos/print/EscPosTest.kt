package com.tokolio.pos.print

import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class EscPosTest {
    @Test
    fun stylesEachLineAndCuts() {
        val bytes = EscPos.encode(listOf(SlipLine("A-014", 'c', bold = true, double = true)), drawer = false)
        val hex = bytes.joinToString(" ") { "%02x".format(it) }
        assertTrue(hex.startsWith("1b 40 1b 61 01 1b 45 01 1d 21 11 41 2d 30 31 34 0a"))
        assertTrue(hex.endsWith("1b 64 04 1d 56 42 00"))
    }

    @Test
    fun opensTheDrawerOnlyWhenAsked() {
        val pulse = EscPos.drawerPulse()
        val withDrawer = EscPos.encode(emptyList(), drawer = true)
        assertArrayEquals(pulse, withDrawer.copyOfRange(2, 2 + pulse.size))
        val without = EscPos.encode(emptyList(), drawer = false)
        assertEquals(withDrawer.size - pulse.size, without.size)
    }

    @Test
    fun printsAnythingOutsideAsciiAsQuestionMark() {
        assertEquals("Es ?", String(EscPos.ascii("Es é")))
    }

    @Test
    fun readsAPrinterFromThePageAndRefusesNonsense() {
        val p = Printer.fromJson(JSONObject("""{"name":" Printer Bar ","kind":"lan","address":"192.168.1.50","paper":80,"receipt":false,"drawer":true,"stations":["s1",""]}"""))!!
        assertEquals("Printer Bar", p.name)
        assertEquals(80, p.paper)
        assertEquals(false, p.drawer) // no drawer without receipts
        assertEquals(listOf("s1"), p.stations)
        assertTrue(p.id.isNotBlank())
        assertNull(Printer.fromJson(JSONObject("""{"name":"X","kind":"fax"}""")))
    }

    @Test
    fun readsAJob() {
        val job = Job.fromJson(JSONObject("""{"printerId":"p1","drawer":true,"lines":[{"t":"Total","a":"r","b":true},{"t":"A-1","s":2}]}"""))
        assertEquals(listOf(SlipLine("Total", 'r', bold = true), SlipLine("A-1", double = true)), job.lines)
        assertTrue(job.drawer)
    }

    @Test
    fun splitsALanAddress() {
        assertEquals("192.168.1.50" to 9100, lanTarget("192.168.1.50"))
        assertEquals("10.0.0.2" to 9101, lanTarget("10.0.0.2:9101"))
    }
}
