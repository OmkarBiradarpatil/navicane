package com.navicane.mobile.emergency

import com.navicane.mobile.bluetooth.SosEventFrame

enum class SosDeliveryState {
    IDLE,
    EMERGENCY_INITIATED,
    LOCATION_PENDING,
    LOCATION_AVAILABLE,
    LOCATION_UNAVAILABLE,
    BACKEND_DELIVERY_PENDING,
    BACKEND_DELIVERY_CONFIRMED,
    DELIVERY_FAILED
}

data class ActiveSosRecord(
    val eventId: String,
    val seq: Long,
    val receivedAtMs: Long,
    val locationStatus: String,
    val latitude: Double?,
    val longitude: Double?,
    val deliveryState: SosDeliveryState
)

/**
 * Pure, testable SOS event orchestrator.
 * Deduplicates incoming SOS events, preserves active emergency even if GPS is
 * unavailable or device is offline, and queues records for Phase 6 backend sync.
 */
class SosEventHandler {
    private val processedEventIds = LinkedHashSet<String>()
    private val offlineQueue = ArrayDeque<ActiveSosRecord>()
    var activeSos: ActiveSosRecord? = null
        private set

    fun handleSosEvent(
        frame: SosEventFrame,
        location: PhoneLocationResult?,
        online: Boolean,
        nowMs: Long = System.currentTimeMillis()
    ): ActiveSosRecord? {
        if (frame.eventId.isBlank() || processedEventIds.contains(frame.eventId)) {
            return null // Idempotent duplicate rejection
        }
        processedEventIds.add(frame.eventId)
        if (processedEventIds.size > 64) {
            processedEventIds.remove(processedEventIds.first())
        }

        val locAvailable = location?.available == true && location.latitude != null && location.longitude != null
        val locStatus = if (locAvailable) {
            if (location!!.stale) "STALE" else "FRESH"
        } else {
            location?.reason ?: "UNAVAILABLE"
        }

        val deliveryState = when {
            !online -> SosDeliveryState.BACKEND_DELIVERY_PENDING
            locAvailable -> SosDeliveryState.BACKEND_DELIVERY_PENDING
            else -> SosDeliveryState.LOCATION_UNAVAILABLE
        }

        val record = ActiveSosRecord(
            eventId = frame.eventId,
            seq = frame.seq,
            receivedAtMs = nowMs,
            locationStatus = locStatus,
            latitude = location?.latitude,
            longitude = location?.longitude,
            deliveryState = deliveryState
        )

        activeSos = record
        if (offlineQueue.size >= 32) offlineQueue.removeFirst()
        offlineQueue.addLast(record)
        return record
    }

    fun pendingQueueSize(): Int = offlineQueue.size
    fun clearActiveEmergency() {
        activeSos = null
    }
}
