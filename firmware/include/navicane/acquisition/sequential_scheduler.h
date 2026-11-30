#ifndef NAVICANE_SEQUENTIAL_SCHEDULER_H
#define NAVICANE_SEQUENTIAL_SCHEDULER_H

#include "../hal/interfaces.h"
#include "../filtering/median_filter.h"
#include "../environment/environment_state.h"
#include "../sensors/sensor_validation.h"
#include <stdint.h>

namespace navicane {

struct SchedulerConfig {
    uint32_t interSensorQuietMs = 15; // Acoustic cross-talk guard interval
    ValidationConfig validation = ValidationConfig{};
};

/**
 * @brief Sequential 4-sensor acquisition scheduler (FRONT, LEFT, RIGHT, DOWNWARD).
 * Guarantees that only one ultrasonic sensor fires at a time, separated by
 * interSensorQuietMs, and that a failed/timed-out sensor never blocks others.
 */
class SequentialAcquisitionScheduler {
public:
    explicit SequentialAcquisitionScheduler(const SchedulerConfig& cfg = SchedulerConfig{})
        : config_(cfg),
          activeIndex_(0),
          lastStepMs_(0),
          cycleStartMs_(0),
          lastCycleDurationMs_(0),
          hasStarted_(false) {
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
        bool anyOk = false;
        for (int i = 0; i < kMaxSensorChannels; ++i) {
            if (sensors_[i] != nullptr) {
                bool ok = sensors_[i]->init();
                validators_[i].setInitialized(ok);
                if (ok) anyOk = true;
            }
        }
        return anyOk;
    }

    /**
     * @brief Non-blocking sequential tick.
     * Samples at most one sensor per call when interSensorQuietMs has elapsed.
     * @return true if a sensor was sampled on this tick.
     */
    bool tick(uint32_t nowMs) {
        // Update staleness flags on every tick
        for (int i = 0; i < kMaxSensorChannels; ++i) {
            if (sensors_[i] != nullptr) {
                observations_[i].stale = validators_[i].isStale(nowMs);
            }
        }

        if (hasStarted_ && (nowMs - lastStepMs_) < config_.interSensorQuietMs) {
            return false;
        }

        // Find next attached sensor
        int checked = 0;
        while (checked < kMaxSensorChannels && sensors_[activeIndex_] == nullptr) {
            activeIndex_ = (activeIndex_ + 1) % kMaxSensorChannels;
            checked++;
        }
        if (checked >= kMaxSensorChannels) {
            return false; // No sensors attached
        }

        if (!hasStarted_) {
            hasStarted_ = true;
            cycleStartMs_ = nowMs;
        }

        uint8_t idx = activeIndex_;
        SensorReading raw = sensors_[idx]->read(nowMs);
        SensorReading validated = validators_[idx].validate(raw);
        const SensorHealth& h = validators_[idx].health();

        observations_[idx].channel = static_cast<SensorChannel>(idx);
        observations_[idx].timestampMs = nowMs;
        observations_[idx].degraded = h.degraded;
        observations_[idx].stale = validators_[idx].isStale(nowMs);

        if (validated.valid) {
            filters_[idx].push(validated.distanceMeters);
            observations_[idx].distanceMeters = filters_[idx].value();
            observations_[idx].valid = true;
        } else {
            observations_[idx].valid = false;
        }

        lastStepMs_ = nowMs;

        // Advance to next channel; if wrapping around, record cycle duration
        uint8_t nextIndex = (activeIndex_ + 1) % kMaxSensorChannels;
        if (nextIndex <= activeIndex_) {
            lastCycleDurationMs_ = nowMs - cycleStartMs_;
            cycleStartMs_ = nowMs;
        }
        activeIndex_ = nextIndex;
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

    uint32_t lastCycleDurationMs() const { return lastCycleDurationMs_; }
    uint8_t activeChannelIndex() const { return activeIndex_; }

private:
    SchedulerConfig config_;
    ISensor* sensors_[kMaxSensorChannels];
    SensorValidator validators_[kMaxSensorChannels];
    MedianFilter<3> filters_[kMaxSensorChannels];
    FilteredObservation observations_[kMaxSensorChannels];
    uint8_t activeIndex_;
    uint32_t lastStepMs_;
    uint32_t cycleStartMs_;
    uint32_t lastCycleDurationMs_;
    bool hasStarted_;
};

} // namespace navicane

#endif // NAVICANE_SEQUENTIAL_SCHEDULER_H
