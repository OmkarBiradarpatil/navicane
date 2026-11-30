#ifndef NAVICANE_OBSTACLE_DETECTOR_H
#define NAVICANE_OBSTACLE_DETECTOR_H

#include "../environment/environment_state.h"
#include <stdint.h>

namespace navicane {

enum class ObstacleZone : uint8_t {
    UNKNOWN = 0,
    IMMEDIATE,     // <= 0.55m entry / >= 0.65m exit (provisional)
    NEAR,          // <= 1.00m
    MID_RANGE,     // <= 1.50m entry / >= 1.60m exit (provisional)
    FAR,           // > 1.50m
    OUT_OF_RANGE
};

enum class ChannelObstacleState : uint8_t {
    UNKNOWN = 0,
    NO_OBSTACLE_DETECTED,
    OBSTACLE_DETECTED,
    DEGRADED
};

struct ObstacleDetectorConfig {
    // All thresholds are PROVISIONAL until physical cane calibration
    float immediateEnterM = 0.55f;
    float immediateExitM  = 0.65f;
    float midEnterM       = 1.45f;
    float midExitM        = 1.55f;
    float nearBoundaryM   = 1.00f;
    uint8_t confirmEnterSamples = 2;
    uint8_t confirmExitSamples  = 3;
};

struct DirectionalObservation {
    SensorChannel channel;
    ChannelObstacleState state;
    ObstacleZone zone;
    float distanceMeters;
    uint32_t timestampMs;
    bool valid;
    bool stale;
    bool degraded;
    uint8_t confidence; // 0..100
};

class ChannelObstacleDetector {
public:
    explicit ChannelObstacleDetector(
        SensorChannel ch = SensorChannel::FRONT,
        const ObstacleDetectorConfig& cfg = ObstacleDetectorConfig{})
        : channel_(ch),
          config_(cfg),
          state_(ChannelObstacleState::UNKNOWN),
          zone_(ObstacleZone::UNKNOWN),
          enterCount_(0),
          exitCount_(0) {}

    DirectionalObservation update(const FilteredObservation& obs) {
        DirectionalObservation out{
            channel_, state_, zone_, obs.distanceMeters,
            obs.timestampMs, obs.valid, obs.stale, obs.degraded, 0
        };

        if (obs.degraded) {
            state_ = ChannelObstacleState::DEGRADED;
            zone_ = ObstacleZone::UNKNOWN;
            enterCount_ = 0;
            exitCount_ = 0;
            out.state = state_;
            out.zone = zone_;
            return out;
        }

        if (!obs.valid || obs.stale) {
            // Never treat invalid or stale readings as a clear path
            state_ = ChannelObstacleState::UNKNOWN;
            zone_ = ObstacleZone::UNKNOWN;
            enterCount_ = 0;
            exitCount_ = 0;
            out.state = state_;
            out.zone = zone_;
            return out;
        }

        float d = obs.distanceMeters;
        bool obstacleCandidate = (state_ == ChannelObstacleState::OBSTACLE_DETECTED)
            ? (d <= config_.midExitM)
            : (d <= config_.midEnterM);

        if (obstacleCandidate) {
            exitCount_ = 0;
            if (enterCount_ < 255) enterCount_++;
            if (enterCount_ >= config_.confirmEnterSamples) {
                state_ = ChannelObstacleState::OBSTACLE_DETECTED;
            } else if (state_ == ChannelObstacleState::UNKNOWN) {
                state_ = ChannelObstacleState::NO_OBSTACLE_DETECTED;
            }
        } else {
            enterCount_ = 0;
            if (state_ == ChannelObstacleState::OBSTACLE_DETECTED) {
                if (exitCount_ < 255) exitCount_++;
                if (exitCount_ >= config_.confirmExitSamples) {
                    state_ = ChannelObstacleState::NO_OBSTACLE_DETECTED;
                }
            } else {
                state_ = ChannelObstacleState::NO_OBSTACLE_DETECTED;
            }
        }

        // Zone classification with hysteresis
        if (d <= config_.immediateEnterM ||
            (zone_ == ObstacleZone::IMMEDIATE && d <= config_.immediateExitM)) {
            zone_ = ObstacleZone::IMMEDIATE;
        } else if (d <= config_.nearBoundaryM) {
            zone_ = ObstacleZone::NEAR;
        } else if (d <= config_.midEnterM ||
                   (zone_ == ObstacleZone::MID_RANGE && d <= config_.midExitM)) {
            zone_ = ObstacleZone::MID_RANGE;
        } else {
            zone_ = ObstacleZone::FAR;
        }

        out.state = state_;
        out.zone = zone_;
        out.confidence = 90;
        return out;
    }

    ChannelObstacleState state() const { return state_; }
    ObstacleZone zone() const { return zone_; }

private:
    SensorChannel channel_;
    ObstacleDetectorConfig config_;
    ChannelObstacleState state_;
    ObstacleZone zone_;
    uint8_t enterCount_;
    uint8_t exitCount_;
};

} // namespace navicane

#endif // NAVICANE_OBSTACLE_DETECTOR_H
