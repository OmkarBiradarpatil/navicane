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
}
