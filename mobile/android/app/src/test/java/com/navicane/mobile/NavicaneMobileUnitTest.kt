package com.navicane.mobile

import com.navicane.mobile.bluetooth.*
import com.navicane.mobile.emergency.*
import org.junit.Assert.*
import org.junit.Test

class NavicaneMobileUnitTest {

    @Test
    fun validTelemetryAndNullDistanceParseCorrectly() {
        val json = """{"v":1,"type":"SENSOR_TELEMETRY","seq":10,"ts":5000,"s":[{"id":"F","cm":115,"q":"OK","h":"OK","t":4990},{"id":"L","cm":null,"q":"TO","h":"OK","t":4995},{"id":"R","cm":150,"q":"OK","h":"OK","t":4998},{"id":"D","cm":null,"q":"FLT","h":"DEG","t":5000}]}"""
        val res = TelemetryParser.parse(json)
        assertTrue(res is ParseResult.Telemetry)
        val frame = (res as ParseResult.Telemetry).frame
        assertEquals(10L, frame.seq)
        assertEquals(115.0, frame.sensors[SensorChannel.FRONT]?.distanceCm!!, 0.01)
        assertNull(frame.sensors[SensorChannel.LEFT]?.distanceCm)
        assertEquals("DEG", frame.sensors[SensorChannel.DOWNWARD]?.health)
    }

    @Test
    fun invalidVersionAndMalformedJsonRejected() {
        assertTrue(TelemetryParser.parse("""{"v":99,"type":"SENSOR_TELEMETRY","seq":1,"ts":1,"s":[]}""") is ParseResult.Invalid)
        assertTrue(TelemetryParser.parse("{broken-json") is ParseResult.Invalid)
        assertTrue(TelemetryParser.parse("""{"v":1,"type":"SENSOR_TELEMETRY","seq":1,"ts":1,"s":[{"id":"F","cm":-5,"q":"OK","h":"OK","t":1}]}""") is ParseResult.Invalid)
    }

    @Test
    fun sequenceTrackerRejectsDuplicatesAndOutOfOrder() {
        val tracker = SequenceTracker()
        assertTrue(tracker.accept(1))
        assertFalse(tracker.accept(1))
        assertFalse(tracker.accept(0))
        assertTrue(tracker.accept(2))
        tracker.reset()
        assertTrue(tracker.accept(0))
    }

    @Test
    fun sosEventHandlerDeduplicatesAndPreservesOfflineWithoutGps() {
        val sosJson = """{"v":1,"type":"SOS_EVENT","seq":42,"ts":9000,"eventId":"evt-42"}"""
        val parsed = TelemetryParser.parse(sosJson)
        assertTrue(parsed is ParseResult.Sos)

        val handler = SosEventHandler()
        val noGps = PhoneLocationResult(false, null, null, null, 9001L, true, "GPS_FIX_UNAVAILABLE")

        val first = handler.handleSosEvent((parsed as ParseResult.Sos).frame, noGps, online = false, nowMs = 9002L)
        assertNotNull(first)
        assertEquals("GPS_FIX_UNAVAILABLE", first?.locationStatus)
        assertEquals(SosDeliveryState.BACKEND_DELIVERY_PENDING, first?.deliveryState)
        assertEquals(1, handler.pendingQueueSize())

        // Duplicate eventId rejected idempotently
        val dup = handler.handleSosEvent(parsed.frame, noGps, online = false, nowMs = 9003L)
        assertNull(dup)
        assertEquals(1, handler.pendingQueueSize())
    }

    @Test
    fun durableSosQueueSerializationAndRecovery() {
        val handler = SosEventHandler()
        val frame = SosEventFrame(1, 101L, 12000L, "sos-evt-101")
        val loc = PhoneLocationResult(true, 12.971598, 77.594562, 8.5f, 12000L, false, "FRESH_FIX")

        handler.handleSosEvent(frame, loc, online = false)
        assertEquals(1, handler.pendingQueueSize())

        // Serialize to JSON
        val serialized = handler.serializeQueue()
        assertTrue(serialized.contains("sos-evt-101"))
        assertTrue(serialized.contains("12.971598"))

        // Simulate app restart / new handler instance
        val newHandler = SosEventHandler()
        assertEquals(0, newHandler.pendingQueueSize())
        newHandler.restoreQueue(serialized)

        assertEquals(1, newHandler.pendingQueueSize())
        val restored = newHandler.activeSos
        assertNotNull(restored)
        assertEquals("sos-evt-101", restored?.eventId)
        assertEquals(12.971598, restored?.latitude!!, 0.0001)
        assertEquals(77.594562, restored?.longitude!!, 0.0001)

        // State update: mark backend confirmed
        val confirmed = newHandler.markBackendConfirmed("sos-evt-101", "sess-xyz-999")
        assertNotNull(confirmed)
        assertEquals(SosDeliveryState.BACKEND_DELIVERY_CONFIRMED, confirmed?.deliveryState)
        assertEquals("sess-xyz-999", confirmed?.sessionId)
    }
}
