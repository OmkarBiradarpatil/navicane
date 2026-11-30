#ifndef NAVICANE_SENSOR_MANAGER_H
#define NAVICANE_SENSOR_MANAGER_H

#include "../hal/interfaces.h"
#include "../filtering/median_filter.h"
#include "../environment/environment_state.h"
#include "sensor_validation.h"
#include <stdint.h>

namespace navicane {

struct SensorManagerConfig {
    uint32_t sampleIntervalMs = 50; // 20 Hz acquisition loop per contract
    ValidationConfig validation = ValidationConfig{};
};

/**
 * @brief Schedules non-blocking sensor reads, validates raw data, applies
 * moving median filtering, and publishes EnvironmentSnapshot for Phase 3.
 */
class SensorManager {
public:
    explicit SensorManager(const SensorManagerConfig& cfg = SensorManagerConfig{})
        : config_(cfg),
          lastSampleMs_(0),
          hasSampled_(false) {
        for (int i = 0; i < kMaxSensorChannels; ++i) {
            sensors_[i] = nullptr;
            validators_[i] = SensorValidator(cfg.validation);
            observations_[i] = {static_cast<SensorChannel>(i), 0.0f, 0, false, false, true};
        }
    }

    void attachSensor(ISensor* sensor) {
        if (!sensor) return;
        uint8_t idx = static_cast<uint8_t>(sensor->channel());
        if (idx < kMaxSensorChannels) {
            sensors_[idx] = sensor;
        }
    }

    bool initAll() {
        bool frontOk = false;
        for (int i = 0; i < kMaxSensorChannels; ++i) {
            if (sensors_[i] != nullptr) {
                bool ok = sensors_[i]->init();
                validators_[i].setInitialized(ok);
                if (i == static_cast<int>(SensorChannel::FRONT)) {
                    frontOk = ok;
                }
            }
        }
        return frontOk;
    }

    /**
     * @brief Non-blocking tick; samples sensors only when sampleIntervalMs has elapsed.
     * @return true if a new sample cycle was executed.
     */
    bool update(uint32_t nowMs) {
        if (hasSampled_ && (nowMs - lastSampleMs_) < config_.sampleIntervalMs) {
            // Update staleness flags even between sample intervals
            for (int i = 0; i < kMaxSensorChannels; ++i) {
                if (sensors_[i] != nullptr) {
                    observations_[i].stale = validators_[i].isStale(nowMs);
                }
            }
            return false;
        }

        lastSampleMs_ = nowMs;
        hasSampled_ = true;

        for (int i = 0; i < kMaxSensorChannels; ++i) {
            if (sensors_[i] == nullptr) continue;

            SensorReading raw = sensors_[i]->read(nowMs);
            SensorReading validated = validators_[i].validate(raw);
            const SensorHealth& health = validators_[i].health();

            observations_[i].channel = static_cast<SensorChannel>(i);
            observations_[i].timestampMs = nowMs;
            observations_[i].degraded = health.degraded;
            observations_[i].stale = validators_[i].isStale(nowMs);

            if (validated.valid) {
                filters_[i].push(validated.distanceMeters);
                observations_[i].distanceMeters = filters_[i].value();
                observations_[i].valid = true;
            } else {
                observations_[i].valid = false;
            }
        }
        return true;
    }

    EnvironmentSnapshot snapshot() const {
        EnvironmentSnapshot snap{};
        snap.front = observations_[static_cast<int>(SensorChannel::FRONT)];
        snap.left = observations_[static_cast<int>(SensorChannel::LEFT)];
        snap.right = observations_[static_cast<int>(SensorChannel::RIGHT)];
        snap.downward = observations_[static_cast<int>(SensorChannel::DOWNWARD)];
        snap.hasLeftSensor = (sensors_[static_cast<int>(SensorChannel::LEFT)] != nullptr);
        snap.hasRightSensor = (sensors_[static_cast<int>(SensorChannel::RIGHT)] != nullptr);
        snap.hasDownwardSensor = (sensors_[static_cast<int>(SensorChannel::DOWNWARD)] != nullptr);
        return snap;
    }

    const SensorHealth& health(SensorChannel ch) const {
        return validators_[static_cast<uint8_t>(ch)].health();
    }

private:
    SensorManagerConfig config_;
    ISensor* sensors_[kMaxSensorChannels];
    SensorValidator validators_[kMaxSensorChannels];
    MedianFilter<3> filters_[kMaxSensorChannels];
    FilteredObservation observations_[kMaxSensorChannels];
    uint32_t lastSampleMs_;
    bool hasSampled_;
};

} // namespace navicane

#endif // NAVICANE_SENSOR_MANAGER_H
