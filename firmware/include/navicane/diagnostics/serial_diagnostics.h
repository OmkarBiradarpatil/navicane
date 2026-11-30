#ifndef NAVICANE_SERIAL_DIAGNOSTICS_H
#define NAVICANE_SERIAL_DIAGNOSTICS_H

#include "../config/hardware_profile.h"
#include "../environment/environment_state.h"
#include "../actuators/servo_controller.h"
#include <stdio.h>
#include <stdint.h>

namespace navicane {

enum class LogLevel : uint8_t {
    NONE  = 0,
    ERROR = 1,
    INFO  = 2,
    DEBUG = 3
};

/**
 * @brief Structured, rate-limited serial diagnostics formatter.
 * Works with any output callback (Serial.printf on ESP32 or stdout in host tests).
 */
class SerialDiagnostics {
public:
    using PrintFn = void (*)(const char* line);

    explicit SerialDiagnostics(LogLevel level = LogLevel::INFO, PrintFn printer = nullptr)
        : level_(level), printer_(printer), lastReportMs_(0), reportIntervalMs_(500) {}

    void setLevel(LogLevel level) { level_ = level; }
    LogLevel level() const { return level_; }
    void setReportIntervalMs(uint32_t ms) { reportIntervalMs_ = ms; }

    void logStartup(const HardwareProfile& profile, const char* boardTarget) const {
        if (level_ < LogLevel::INFO || !printer_) return;
        char buf[256];
        snprintf(buf, sizeof(buf),
                 "[NAVICANE] fw=%s target=%s profile=%s hw_verified=%s",
                 profile.firmwareVersion, boardTarget, profile.profileName,
                 profile.hardwareVerified ? "YES" : "NO(PROVISIONAL)");
        printer_(buf);

        snprintf(buf, sizeof(buf),
                 "[GPIO_PROVISIONAL] L=(%u,%u) F=(%u,%u) R=(%u,%u) D=(%u,%u) SERVO=%u",
                 profile.left.trigPin, profile.left.echoPin,
                 profile.front.trigPin, profile.front.echoPin,
                 profile.right.trigPin, profile.right.echoPin,
                 profile.downward.trigPin, profile.downward.echoPin,
                 profile.servoSignalPin);
        printer_(buf);
    }

    void logSnapshotIfDue(uint32_t nowMs, const EnvironmentSnapshot& snap,
                          uint32_t cycleMs, const ServoController* servo = nullptr) {
        if (level_ < LogLevel::INFO || !printer_) return;
        if ((nowMs - lastReportMs_) < reportIntervalMs_) return;
        lastReportMs_ = nowMs;

        logChannel("FRONT", snap.front);
        if (snap.hasLeftSensor) logChannel("LEFT", snap.left);
        if (snap.hasRightSensor) logChannel("RIGHT", snap.right);
        if (snap.hasDownwardSensor) logChannel("DOWNWARD", snap.downward);

        char buf[128];
        if (servo != nullptr && servo->isInitialized()) {
            snprintf(buf, sizeof(buf), "[ACQ] cycle=%lums servo=%.1fdeg(%luus)",
                     static_cast<unsigned long>(cycleMs),
                     servo->currentAngleDeg(),
                     static_cast<unsigned long>(servo->lastPulseUs()));
        } else {
            snprintf(buf, sizeof(buf), "[ACQ] cycle=%lums",
                     static_cast<unsigned long>(cycleMs));
        }
        printer_(buf);
    }

private:
    void logChannel(const char* name, const FilteredObservation& obs) const {
        char buf[128];
        const char* status = obs.degraded ? "DEGRADED" : (obs.stale ? "STALE" : (obs.valid ? "OK" : "INVALID"));
        snprintf(buf, sizeof(buf), "[SENS_%s] d=%.2fm status=%s t=%lums",
                 name, obs.distanceMeters, status, static_cast<unsigned long>(obs.timestampMs));
        printer_(buf);
    }

    LogLevel level_;
    PrintFn printer_;
    uint32_t lastReportMs_;
    uint32_t reportIntervalMs_;
};

} // namespace navicane

#endif // NAVICANE_SERIAL_DIAGNOSTICS_H
