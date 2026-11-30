package com.navicane.mobile.emergency

import com.navicane.mobile.bluetooth.SosEventFrame
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

enum class SosDeliveryState {
    IDLE,
    LOCAL_TRIGGERED,
    EVENT_QUEUED,
    LOCATION_PENDING,
    LOCATION_AVAILABLE,
    LOCATION_UNAVAILABLE,
    BACKEND_DELIVERY_PENDING,
    BACKEND_DELIVERY_CONFIRMED,
    CAREGIVER_NOTIFIED,
    LOCATION_UPDATED,
    SHARING_STOPPED,
    DELIVERY_FAILED
}

data class ActiveSosRecord(
    val eventId: String,
    val seq: Long,
    val receivedAtMs: Long,
    val locationStatus: String,
    val latitude: Double?,
    val longitude: Double?,
    val deliveryState: SosDeliveryState,
    val sessionId: String? = null
) {
    fun toJson(): JSONObject {
        return JSONObject().apply {
            put("eventId", eventId)
            put("seq", seq)
            put("receivedAtMs", receivedAtMs)
            put("locationStatus", locationStatus)
            if (latitude != null) put("latitude", latitude)
            if (longitude != null) put("longitude", longitude)
            put("deliveryState", deliveryState.name)
            if (sessionId != null) put("sessionId", sessionId)
        }
    }

    companion object {
        fun fromJson(json: JSONObject): ActiveSosRecord {
            return ActiveSosRecord(
                eventId = json.optString("eventId", ""),
                seq = json.optLong("seq", 0L),
                receivedAtMs = json.optLong("receivedAtMs", 0L),
                locationStatus = json.optString("locationStatus", "UNAVAILABLE"),
                latitude = if (json.isNull("latitude")) null else json.optDouble("latitude"),
                longitude = if (json.isNull("longitude")) null else json.optDouble("longitude"),
                deliveryState = try {
                    SosDeliveryState.valueOf(json.optString("deliveryState", SosDeliveryState.BACKEND_DELIVERY_PENDING.name))
                } catch (_: Exception) {
                    SosDeliveryState.BACKEND_DELIVERY_PENDING
                },
                sessionId = if (json.isNull("sessionId")) null else json.optString("sessionId")
            )
        }
    }
}

/**
 * Pure, testable SOS event orchestrator with durable persistence.
 * Deduplicates incoming SOS events, preserves active emergency even if GPS is
 * unavailable or device is offline, and persists records across app restarts.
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

    fun markBackendConfirmed(eventId: String, sessionId: String): ActiveSosRecord? {
        val current = activeSos
        if (current != null && current.eventId == eventId) {
            val updated = current.copy(
                deliveryState = SosDeliveryState.BACKEND_DELIVERY_CONFIRMED,
                sessionId = sessionId
            )
            activeSos = updated
            // Update queue
            val updatedList = offlineQueue.map {
                if (it.eventId == eventId) updated else it
            }
            offlineQueue.clear()
            offlineQueue.addAll(updatedList)
            return updated
        }
        return null
    }

    fun markDeliveryFailed(eventId: String): ActiveSosRecord? {
        val current = activeSos
        if (current != null && current.eventId == eventId) {
            val updated = current.copy(deliveryState = SosDeliveryState.DELIVERY_FAILED)
            activeSos = updated
            return updated
        }
        return null
    }

    fun markSharingStopped(): ActiveSosRecord? {
        val current = activeSos ?: return null
        val updated = current.copy(deliveryState = SosDeliveryState.SHARING_STOPPED)
        activeSos = updated
        return updated
    }

    fun pendingQueueSize(): Int = offlineQueue.size

    fun getPendingQueue(): List<ActiveSosRecord> = offlineQueue.toList()

    fun removeCompleted(eventId: String) {
        offlineQueue.removeAll { it.eventId == eventId }
    }

    fun clearActiveEmergency() {
        activeSos = null
    }

    /**
     * Persist offline queue to JSON string for durable recovery across process death.
     */
    fun serializeQueue(): String {
        val arr = JSONArray()
        for (rec in offlineQueue) {
            arr.put(rec.toJson())
        }
        return arr.toString()
    }

    /**
     * Restore offline queue from persisted JSON string.
     */
    fun restoreQueue(jsonStr: String) {
        if (jsonStr.isBlank()) return
        try {
            val arr = JSONArray(jsonStr)
            offlineQueue.clear()
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val rec = ActiveSosRecord.fromJson(obj)
                offlineQueue.add(rec)
                processedEventIds.add(rec.eventId)
            }
            if (activeSos == null && offlineQueue.isNotEmpty()) {
                activeSos = offlineQueue.last()
            }
        } catch (_: Exception) {}
    }

    fun saveToStorage(storageDir: File) {
        try {
            val file = File(storageDir, "navicane_sos_queue.json")
            file.writeText(serializeQueue())
        } catch (_: Exception) {}
    }

    fun loadFromStorage(storageDir: File) {
        try {
            val file = File(storageDir, "navicane_sos_queue.json")
            if (file.exists()) {
                restoreQueue(file.readText())
            }
        } catch (_: Exception) {}
    }
}
