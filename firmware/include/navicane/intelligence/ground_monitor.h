#ifndef NAVICANE_GROUND_MONITOR_H
#define NAVICANE_GROUND_MONITOR_H

#include "../environment/environment_state.h"
#include <math.h>
#include <stdint.h>

namespace navicane {

enum class GroundState : uint8_t {
    UNKNOWN = 0,
    BASELINE_NORMAL,
    DISTANCE_CHANGED,
    UNAVAILABLE
};

struct GroundMonitorConfig {
    // EXPERIMENTAL: Do not claim stair/pit/terrain classification
    float changeThresholdM = 0.25f;
    uint8_t confirmSamples = 3;
};

struct GroundStatus {
    GroundState state;
    float baselineM;
    float currentM;
    bool experimental;
    uint32_t timestampMs;
};

class GroundMonitor {
public:
    explicit GroundMonitor(const GroundMonitorConfig& cfg = GroundMonitorConfig{})
        : config_(cfg),
          state_(GroundState::UNKNOWN),
          baselineM_(0.0f),
          hasBaseline_(false),
          changeCount_(0) {}

    GroundStatus update(const FilteredObservation& obs) {
        if (!obs.valid || obs.stale || obs.degraded) {
            state_ = GroundState::UNAVAILABLE;
            changeCount_ = 0;
            return {state_, baselineM_, 0.0f, true, obs.timestampMs};
        }

        float d = obs.distanceMeters;
        if (!hasBaseline_) {
            baselineM_ = d;
            hasBaseline_ = true;
            state_ = GroundState::BASELINE_NORMAL;
            return {state_, baselineM_, d, true, obs.timestampMs};
        }

        if (fabsf(d - baselineM_) >= config_.changeThresholdM) {
            changeCount_++;
            if (changeCount_ >= config_.confirmSamples) {
                state_ = GroundState::DISTANCE_CHANGED;
            }
        } else {
            changeCount_ = 0;
            state_ = GroundState::BASELINE_NORMAL;
            baselineM_ = 0.9f * baselineM_ + 0.1f * d;
        }

        return {state_, baselineM_, d, true, obs.timestampMs};
    }

private:
    GroundMonitorConfig config_;
    GroundState state_;
    float baselineM_;
    bool hasBaseline_;
    uint8_t changeCount_;
};

} // namespace navicane

#endif // NAVICANE_GROUND_MONITOR_H
