package com.navicane.mobile.bluetooth

import java.util.UUID

object BleUuids {
    val SERVICE_NAVICANE: UUID = UUID.fromString("0000fe60-6e61-7669-6361-6e6500000000")
    val CHAR_SENSOR_TELEMETRY: UUID = UUID.fromString("0000fe61-6e61-7669-6361-6e6500000000")
    val CHAR_DEVICE_CONTROL: UUID = UUID.fromString("0000fe62-6e61-7669-6361-6e6500000000")
    val CHAR_DEVICE_STATUS: UUID = UUID.fromString("0000fe63-6e61-7669-6361-6e6500000000")
    val CHAR_SOS_EVENT: UUID = UUID.fromString("0000fe64-6e61-7669-6361-6e6500000000")
    val CHAR_BUTTON_EVENT: UUID = UUID.fromString("0000fe65-6e61-7669-6361-6e6500000000")
    val CCCD_DESCRIPTOR: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
}

enum class BleConnectionState {
    BLUETOOTH_UNAVAILABLE,
    PERMISSION_REQUIRED,
    SCANNING,
    DEVICE_FOUND,
    CONNECTING,
    DISCOVERING_SERVICES,
    CONNECTED,
    DISCONNECTED,
    RECONNECTING,
    CONNECTION_FAILED
}

enum class SensorChannel {
    FRONT, LEFT, RIGHT, DOWNWARD;

    companion object {
        fun fromWireId(id: String): SensorChannel? = when (id) {
            "F" -> FRONT
            "L" -> LEFT
            "R" -> RIGHT
            "D" -> DOWNWARD
            else -> null
        }
    }
}

data class SensorObservation(
    val channel: SensorChannel,
    val distanceCm: Double?,
    val quality: String,
    val health: String,
    val timestampMs: Long
)

data class SensorTelemetryFrame(
    val version: Int,
    val seq: Long,
    val deviceTimestampMs: Long,
    val sensors: Map<SensorChannel, SensorObservation>,
    val source: String = "ESP32_BLE"
)

data class EnvironmentStateFrame(
    val version: Int,
    val seq: Long,
    val deviceTimestampMs: Long,
    val state: String,
    val qualityScore: Int,
    val leftWallState: String,
    val rightWallState: String,
    val source: String = "ESP32_BLE"
)

data class AlertStateFrame(
    val version: Int,
    val seq: Long,
    val deviceTimestampMs: Long,
    val alertId: Long,
    val categoryCode: Int,
    val priority: Int,
    val sourceCode: Int,
    val lifecycleCode: Int
)

data class SosEventFrame(
    val version: Int,
    val seq: Long,
    val deviceTimestampMs: Long,
    val eventId: String
)

data class DiscoveredDevice(
    val name: String,
    val address: String,
    val rssi: Int
)
