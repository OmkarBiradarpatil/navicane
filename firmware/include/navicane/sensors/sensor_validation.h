#ifndef NAVICANE_SENSOR_VALIDATION_H
#define NAVICANE_SENSOR_VALIDATION_H

#include "../hal/types.h"
#include <math.h>
#include <stdint.h>

namespace navicane {

struct ValidationConfig {
    float minRangeMeters = 0.05f;
    float maxRangeMeters = 2.00f;
    uint32_t maxAgeMs = 200;
    uint8_t faultThreshold = 3; // Consecutive failed cycles before COVERAGE_DEGRADED
};

/**
 * @brief Validates raw sensor readings against physical range, NaN/Inf, timeouts,
 * and freshness. Tracks consecutive failures to flag degraded coverage.
 */
class SensorValidator {
public:
    explicit SensorValidator(const ValidationConfig& cfg = ValidationConfig{})
        : config_(cfg),
          health_{false, 0, false, 0} {}

    void setInitialized(bool init) {
        health_.initialized = init;
        if (!init) {
            health_.degraded = true;
        }
    }

    /**
     * @brief Validates a raw reading and updates internal health state.
     * Never treats a timeout or out-of-range reading as "clear path".
     */
    SensorReading validate(const SensorReading& raw) {
        SensorReading result = raw;

        if (!health_.initialized || raw.quality == SensorQuality::UNINITIALIZED) {
            result.valid = false;
            result.quality = SensorQuality::UNINITIALIZED;
            recordFailure();
            return result;
        }

        if (raw.quality == SensorQuality::TIMEOUT || raw.quality == SensorQuality::FAULT) {
            result.valid = false;
            recordFailure();
            return result;
        }

        if (isnan(raw.distanceMeters) || isinf(raw.distanceMeters) ||
            raw.distanceMeters < config_.minRangeMeters ||
            raw.distanceMeters > config_.maxRangeMeters) {
            result.valid = false;
            result.quality = SensorQuality::OUT_OF_RANGE;
            recordFailure();
            return result;
        }

        // Valid reading
        result.valid = true;
        result.quality = SensorQuality::VALID;
        health_.consecutiveFailures = 0;
        health_.degraded = false;
        health_.lastValidTimestampMs = raw.timestampMs;
        return result;
    }

    bool isStale(uint32_t nowMs) const {
        if (health_.lastValidTimestampMs == 0) {
            return true;
        }
        return (nowMs - health_.lastValidTimestampMs) > config_.maxAgeMs;
    }

    const SensorHealth& health() const {
        return health_;
    }

private:
    void recordFailure() {
        if (health_.consecutiveFailures < 255) {
            health_.consecutiveFailures++;
        }
        if (health_.consecutiveFailures >= config_.faultThreshold) {
            health_.degraded = true;
        }
    }

    ValidationConfig config_;
    SensorHealth health_;
};

} // namespace navicane

#endif // NAVICANE_SENSOR_VALIDATION_H
