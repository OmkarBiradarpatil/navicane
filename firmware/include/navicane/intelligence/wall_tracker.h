#ifndef NAVICANE_WALL_TRACKER_H
#define NAVICANE_WALL_TRACKER_H

#include "../environment/environment_state.h"
#include <math.h>
#include <stdint.h>

namespace navicane {

struct WallTrackerConfig {
    // All thresholds PROVISIONAL until physical calibration
    float minWallDistanceM = 0.30f;
    float maxWallDistanceM = 1.20f;
    float wallLostThresholdM = 1.40f;
    float maxStepDeltaM = 0.35f;
    uint8_t confirmTrackSamples = 4;
    uint8_t confirmEndSamples = 3;
    uint32_t reassessmentWindowMs = 500;
};

struct WallStatus {
    SensorChannel channel;
    WallState state;
    float baselineDistanceM;
    float currentDistanceM;
    uint8_t confidence; // 0..100
    uint32_t timestampMs;
};

/**
 * @brief Independent lateral wall tracker and wall-ending state machine.
 * Safety invariant: WALL_END_CONFIRMED never implies a clear/safe path.
 */
class WallTracker {
public:
    explicit WallTracker(
        SensorChannel ch = SensorChannel::LEFT,
        const WallTrackerConfig& cfg = WallTrackerConfig{})
        : channel_(ch),
          config_(cfg),
          state_(WallState::UNKNOWN),
          baselineM_(0.0f),
          currentM_(0.0f),
          trackCount_(0),
          lossCount_(0),
          reassessStartMs_(0),
          lastTsMs_(0) {}

    WallStatus update(const FilteredObservation& obs) {
        lastTsMs_ = obs.timestampMs;

        if (obs.degraded) {
            state_ = WallState::UNKNOWN;
            trackCount_ = 0;
            lossCount_ = 0;
            return {channel_, state_, baselineM_, 0.0f, 0, obs.timestampMs};
        }

        if (!obs.valid || obs.stale) {
            if (state_ == WallState::WALL_TRACKING) {
                // Single missing sample enters candidate, never immediate wall-end
                lossCount_++;
                state_ = WallState::WALL_TRANSITION_CANDIDATE;
                if (lossCount_ >= config_.confirmEndSamples) {
                    state_ = WallState::WALL_END_CONFIRMED;
                }
            } else if (state_ == WallState::WALL_TRANSITION_CANDIDATE) {
                lossCount_++;
                if (lossCount_ >= config_.confirmEndSamples) {
                    state_ = WallState::WALL_END_CONFIRMED;
                }
            } else if (state_ == WallState::WALL_END_CONFIRMED) {
                state_ = WallState::REASSESSING;
                reassessStartMs_ = obs.timestampMs;
            } else if (state_ == WallState::REASSESSING &&
                       (obs.timestampMs - reassessStartMs_) >= config_.reassessmentWindowMs) {
                state_ = WallState::UNKNOWN;
            }
            return {channel_, state_, baselineM_, 0.0f, 0, obs.timestampMs};
        }

        float d = obs.distanceMeters;
        currentM_ = d;
        bool wallLike = (d >= config_.minWallDistanceM && d <= config_.maxWallDistanceM);

        switch (state_) {
            case WallState::UNKNOWN:
                if (wallLike) {
                    trackCount_++;
                    if (trackCount_ >= config_.confirmTrackSamples) {
                        state_ = WallState::WALL_TRACKING;
                        baselineM_ = d;
                        lossCount_ = 0;
                    }
                } else {
                    trackCount_ = 0;
                }
                break;

            case WallState::WALL_TRACKING:
                if (wallLike && fabsf(d - baselineM_) <= config_.maxStepDeltaM) {
                    // Smoothly adapt baseline
                    baselineM_ = 0.8f * baselineM_ + 0.2f * d;
                    lossCount_ = 0;
                } else if (d > config_.wallLostThresholdM || fabsf(d - baselineM_) > config_.maxStepDeltaM) {
                    lossCount_ = 1;
                    state_ = WallState::WALL_TRANSITION_CANDIDATE;
                }
                break;

            case WallState::WALL_TRANSITION_CANDIDATE:
                if (wallLike && fabsf(d - baselineM_) <= config_.maxStepDeltaM) {
                    // False alarm: wall reacquired
                    lossCount_ = 0;
                    state_ = WallState::WALL_TRACKING;
                } else {
                    lossCount_++;
                    if (lossCount_ >= config_.confirmEndSamples) {
                        state_ = WallState::WALL_END_CONFIRMED;
                    }
                }
                break;

            case WallState::WALL_END_CONFIRMED:
                state_ = WallState::REASSESSING;
                reassessStartMs_ = obs.timestampMs;
                trackCount_ = 0;
                lossCount_ = 0;
                break;

            case WallState::REASSESSING:
                if ((obs.timestampMs - reassessStartMs_) >= config_.reassessmentWindowMs) {
                    if (wallLike) {
                        trackCount_++;
                        if (trackCount_ >= config_.confirmTrackSamples) {
                            state_ = WallState::WALL_TRACKING;
                            baselineM_ = d;
                        }
                    } else {
                        state_ = WallState::UNKNOWN;
                    }
                }
                break;
        }

        uint8_t conf = (state_ == WallState::WALL_TRACKING) ? 85 :
                       (state_ == WallState::WALL_END_CONFIRMED ? 80 : 40);
        return {channel_, state_, baselineM_, currentM_, conf, obs.timestampMs};
    }

    WallState state() const { return state_; }

private:
    SensorChannel channel_;
    WallTrackerConfig config_;
    WallState state_;
    float baselineM_;
    float currentM_;
    uint8_t trackCount_;
    uint8_t lossCount_;
    uint32_t reassessStartMs_;
    uint32_t lastTsMs_;
};

} // namespace navicane

#endif // NAVICANE_WALL_TRACKER_H
