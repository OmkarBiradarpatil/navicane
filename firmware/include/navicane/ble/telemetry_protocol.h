#ifndef NAVICANE_TELEMETRY_PROTOCOL_H
#define NAVICANE_TELEMETRY_PROTOCOL_H

#include "../environment/environment_state.h"
#include "../intelligence/environment_decision_engine.h"
#include "../alerts/alert_types.h"
#include "../alerts/feedback_coordinator.h"
#include <stdio.h>
#include <stdint.h>
#include <stddef.h>

namespace navicane {

constexpr uint8_t kBleProtocolVersion = 1;
constexpr size_t kMaxBlePayloadBytes = 256; // Fits within BLE 5.0 512-byte ATT MTU

// Standardized 128-bit NAVICANE GATT UUIDs
constexpr const char* kBleServiceUuid          = "0000FE60-6E61-7669-6361-6E6500000000";
constexpr const char* kCharSensorTelemetryUuid = "0000FE61-6E61-7669-6361-6E6500000000";
constexpr const char* kCharDeviceControlUuid   = "0000FE62-6E61-7669-6361-6E6500000000";
constexpr const char* kCharDeviceStatusUuid    = "0000FE63-6E61-7669-6361-6E6500000000";
constexpr const char* kCharSosEventUuid        = "0000FE64-6E61-7669-6361-6E6500000000";
constexpr const char* kCharButtonEventUuid     = "0000FE65-6E61-7669-6361-6E6500000000";

class TelemetryEncoder {
public:
    static const char* qualityCode(const FilteredObservation& obs) {
        if (!obs.valid || obs.stale) {
            return obs.degraded ? "FLT" : (obs.stale ? "TO" : "OOR");
        }
        return "OK";
    }

    static const char* healthCode(const FilteredObservation& obs) {
        return obs.degraded ? "DEG" : "OK";
    }

    /**
     * @brief Encodes a 4-channel EnvironmentSnapshot into compact JSON.
     * Never silently truncates: returns false if output exceeds maxLen.
     */
    static bool encodeSensorTelemetry(
        const EnvironmentSnapshot& snap,
        uint32_t seq,
        uint32_t deviceTsMs,
        char* outBuf,
        size_t maxLen,
        size_t* outLen = nullptr) {
        if (!outBuf || maxLen < 64) return false;

        char fBuf[56], lBuf[56], rBuf[56], dBuf[56];
        if (!formatObs("F", snap.front, fBuf, sizeof(fBuf)) ||
            !formatObs("L", snap.left, lBuf, sizeof(lBuf)) ||
            !formatObs("R", snap.right, rBuf, sizeof(rBuf)) ||
            !formatObs("D", snap.downward, dBuf, sizeof(dBuf))) {
            return false;
        }

        int written = snprintf(
            outBuf, maxLen,
            "{\"v\":%u,\"type\":\"SENSOR_TELEMETRY\",\"seq\":%lu,\"ts\":%lu,\"s\":[%s,%s,%s,%s]}",
            kBleProtocolVersion,
            static_cast<unsigned long>(seq),
            static_cast<unsigned long>(deviceTsMs),
            fBuf, lBuf, rBuf, dBuf);

        if (written < 0 || static_cast<size_t>(written) >= maxLen) {
            return false; // Prevent silent truncation
        }
        if (outLen) *outLen = static_cast<size_t>(written);
        return true;
    }

    static bool encodeDeviceStatus(
        uint32_t seq,
        uint32_t deviceTsMs,
        uint8_t healthyCount,
        uint8_t degradedCount,
        const char* fwVersion,
        char* outBuf,
        size_t maxLen) {
        if (!outBuf || maxLen < 64) return false;
        int written = snprintf(
            outBuf, maxLen,
            "{\"v\":%u,\"type\":\"DEVICE_STATUS\",\"seq\":%lu,\"ts\":%lu,\"ok\":%u,\"deg\":%u,\"fw\":\"%s\"}",
            kBleProtocolVersion,
            static_cast<unsigned long>(seq),
            static_cast<unsigned long>(deviceTsMs),
            healthyCount,
            degradedCount,
            fwVersion ? fwVersion : "0.0.0");
        return written > 0 && static_cast<size_t>(written) < maxLen;
    }

    static const char* envStateName(EnvironmentState st) {
        switch (st) {
            case EnvironmentState::INITIALIZING: return "INITIALIZING";
            case EnvironmentState::NORMAL_OBSERVATION: return "NORMAL_OBSERVATION";
            case EnvironmentState::OBSTACLE_PRESENT: return "OBSTACLE_PRESENT";
            case EnvironmentState::MULTIPLE_OBSTACLES: return "MULTIPLE_OBSTACLES";
            case EnvironmentState::WALL_TRACKING: return "WALL_TRACKING";
            case EnvironmentState::POSSIBLE_WALL_END: return "POSSIBLE_WALL_END";
            case EnvironmentState::REASSESSING: return "REASSESSING";
            case EnvironmentState::SENSOR_DEGRADED: return "SENSOR_DEGRADED";
            default: return "ENVIRONMENT_UNKNOWN";
        }
    }

    static const char* wallStateName(WallState st) {
        switch (st) {
            case WallState::WALL_TRACKING: return "TRACKING";
            case WallState::WALL_TRANSITION_CANDIDATE: return "POSSIBLE_END";
            case WallState::WALL_END_CONFIRMED: return "END_CONFIRMED";
            case WallState::REASSESSING: return "REASSESSING";
            default: return "UNKNOWN";
        }
    }

    static bool encodeEnvironmentState(
        const EnvironmentDecision& dec,
        char* outBuf,
        size_t maxLen,
        size_t* outLen = nullptr) {
        if (!outBuf || maxLen < 64) return false;
        int written = snprintf(
            outBuf, maxLen,
            "{\"v\":%u,\"type\":\"ENVIRONMENT_STATE\",\"seq\":%lu,\"ts\":%lu,"
            "\"state\":\"%s\",\"q\":%u,\"f\":%u,\"l\":%u,\"r\":%u,"
            "\"lw\":\"%s\",\"rw\":\"%s\",\"g\":%u,\"ev\":%u}",
            kBleProtocolVersion,
            static_cast<unsigned long>(dec.sequence),
            static_cast<unsigned long>(dec.timestampMs),
            envStateName(dec.state),
            dec.qualityScore,
            static_cast<unsigned>(dec.front.state),
            static_cast<unsigned>(dec.left.state),
            static_cast<unsigned>(dec.right.state),
            wallStateName(dec.leftWall.state),
            wallStateName(dec.rightWall.state),
            static_cast<unsigned>(dec.ground.state),
            static_cast<unsigned>(dec.latestEvent.type));
        if (written < 0 || static_cast<size_t>(written) >= maxLen) return false;
        if (outLen) *outLen = static_cast<size_t>(written);
        return true;
    }

    static bool encodeAlertState(
        const AlertRecord& alert,
        const FeedbackStatus& fb,
        char* outBuf,
        size_t maxLen,
        size_t* outLen = nullptr) {
        if (!outBuf || maxLen < 64) return false;
        int written = snprintf(
            outBuf, maxLen,
            "{\"v\":%u,\"type\":\"ALERT_STATE\",\"seq\":%lu,\"ts\":%lu,"
            "\"id\":%lu,\"cat\":%u,\"prio\":%u,\"src\":%u,\"life\":%u,"
            "\"bz\":%u,\"vib\":%u,\"led\":%u}",
            kBleProtocolVersion,
            static_cast<unsigned long>(alert.sequence),
            static_cast<unsigned long>(alert.updatedAtMs),
            static_cast<unsigned long>(alert.alertId),
            static_cast<unsigned>(alert.category),
            static_cast<unsigned>(alert.priority),
            static_cast<unsigned>(alert.source),
            static_cast<unsigned>(alert.lifecycle),
            fb.buzzerAvailable ? (fb.buzzerActive ? 2 : 1) : 0,
            fb.vibrationAvailable ? (fb.vibrationActive ? 2 : 1) : 0,
            fb.ledAvailable ? static_cast<unsigned>(fb.ledState) : 0);
        if (written < 0 || static_cast<size_t>(written) >= maxLen) return false;
        if (outLen) *outLen = static_cast<size_t>(written);
        return true;
    }

private:
    static bool formatObs(const char* id, const FilteredObservation& obs, char* buf, size_t len) {
        int n;
        if (obs.valid && !obs.stale) {
            int cm = static_cast<int>(obs.distanceMeters * 100.0f + 0.5f);
            n = snprintf(buf, len, "{\"id\":\"%s\",\"cm\":%d,\"q\":\"OK\",\"h\":\"%s\",\"t\":%lu}",
                         id, cm, healthCode(obs), static_cast<unsigned long>(obs.timestampMs));
        } else {
            n = snprintf(buf, len, "{\"id\":\"%s\",\"cm\":null,\"q\":\"%s\",\"h\":\"%s\",\"t\":%lu}",
                         id, qualityCode(obs), healthCode(obs), static_cast<unsigned long>(obs.timestampMs));
        }
        return n > 0 && static_cast<size_t>(n) < len;
    }
};

} // namespace navicane

#endif // NAVICANE_TELEMETRY_PROTOCOL_H
