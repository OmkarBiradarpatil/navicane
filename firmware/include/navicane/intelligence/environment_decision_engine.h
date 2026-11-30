#ifndef NAVICANE_ENVIRONMENT_DECISION_ENGINE_H
#define NAVICANE_ENVIRONMENT_DECISION_ENGINE_H

#include "obstacle_detector.h"
#include "wall_tracker.h"
#include "ground_monitor.h"
#include <stdint.h>

namespace navicane {

enum class EnvironmentState : uint8_t {
    INITIALIZING = 0,
    NORMAL_OBSERVATION,
    OBSTACLE_PRESENT,
    MULTIPLE_OBSTACLES,
    WALL_TRACKING,
    POSSIBLE_WALL_END,
    REASSESSING,
    SENSOR_DEGRADED,
    ENVIRONMENT_UNKNOWN
};

enum class EnvironmentEventType : uint8_t {
    NONE = 0,
    OBSTACLE_DETECTED,
    OBSTACLE_CLEARED_FROM_OBSERVATION,
    WALL_TRACKING_STARTED,
    POSSIBLE_WALL_END,
    WALL_END_CONFIRMED,
    ENVIRONMENT_REASSESSMENT_STARTED,
    ENVIRONMENT_REASSESSED,
    SENSOR_DEGRADED,
    SENSOR_RECOVERED,
    GROUND_DISTANCE_CHANGED
};

struct EnvironmentEvent {
    uint32_t eventId;
    EnvironmentEventType type;
    SensorChannel source;
    uint32_t timestampMs;
    float distanceMeters;
};

struct EnvironmentDecision {
    EnvironmentState state;
    DirectionalObservation front;
    DirectionalObservation left;
    DirectionalObservation right;
    WallStatus leftWall;
    WallStatus rightWall;
    GroundStatus ground;
    EnvironmentEvent latestEvent;
    uint32_t timestampMs;
    uint32_t sequence;
    uint8_t qualityScore; // 0..100
};

/**
 * @brief Local deterministic environment decision engine.
 * Operates completely independently of BLE, phone, internet, or backend.
 */
class EnvironmentDecisionEngine {
public:
    static constexpr uint8_t kMaxEventHistory = 16;

    EnvironmentDecisionEngine()
        : frontDet_(SensorChannel::FRONT),
          leftDet_(SensorChannel::LEFT),
          rightDet_(SensorChannel::RIGHT),
          leftWall_(SensorChannel::LEFT),
          rightWall_(SensorChannel::RIGHT),
          state_(EnvironmentState::INITIALIZING),
          sequence_(0),
          nextEventId_(1),
          eventCount_(0),
          eventHead_(0),
          prevFrontDeg_(false),
          prevFrontObs_(false),
          prevLeftWallState_(WallState::UNKNOWN),
          prevRightWallState_(WallState::UNKNOWN),
          prevGroundState_(GroundState::UNKNOWN) {}

    EnvironmentDecision evaluate(const EnvironmentSnapshot& snap, uint32_t nowMs) {
        sequence_++;

        DirectionalObservation f = frontDet_.update(snap.front);
        DirectionalObservation l = snap.hasLeftSensor
            ? leftDet_.update(snap.left)
            : DirectionalObservation{SensorChannel::LEFT, ChannelObstacleState::UNKNOWN, ObstacleZone::UNKNOWN, 0.0f, nowMs, false, false, false, 0};
        DirectionalObservation r = snap.hasRightSensor
            ? rightDet_.update(snap.right)
            : DirectionalObservation{SensorChannel::RIGHT, ChannelObstacleState::UNKNOWN, ObstacleZone::UNKNOWN, 0.0f, nowMs, false, false, false, 0};

        WallStatus lw = snap.hasLeftSensor
            ? leftWall_.update(snap.left)
            : WallStatus{SensorChannel::LEFT, WallState::UNKNOWN, 0.0f, 0.0f, 0, nowMs};
        WallStatus rw = snap.hasRightSensor
            ? rightWall_.update(snap.right)
            : WallStatus{SensorChannel::RIGHT, WallState::UNKNOWN, 0.0f, 0.0f, 0, nowMs};

        GroundStatus g = snap.hasDownwardSensor
            ? groundMon_.update(snap.downward)
            : GroundStatus{GroundState::UNAVAILABLE, 0.0f, 0.0f, true, nowMs};

        // Generate debounced transition events
        if (f.degraded && !prevFrontDeg_) {
            pushEvent(EnvironmentEventType::SENSOR_DEGRADED, SensorChannel::FRONT, nowMs, 0.0f);
        } else if (!f.degraded && prevFrontDeg_) {
            pushEvent(EnvironmentEventType::SENSOR_RECOVERED, SensorChannel::FRONT, nowMs, f.distanceMeters);
        }
        prevFrontDeg_ = f.degraded;

        bool frontObsNow = (f.state == ChannelObstacleState::OBSTACLE_DETECTED);
        if (frontObsNow && !prevFrontObs_) {
            pushEvent(EnvironmentEventType::OBSTACLE_DETECTED, SensorChannel::FRONT, nowMs, f.distanceMeters);
        } else if (!frontObsNow && prevFrontObs_ && f.state == ChannelObstacleState::NO_OBSTACLE_DETECTED) {
            pushEvent(EnvironmentEventType::OBSTACLE_CLEARED_FROM_OBSERVATION, SensorChannel::FRONT, nowMs, f.distanceMeters);
        }
        prevFrontObs_ = frontObsNow;

        trackWallEvents(lw, prevLeftWallState_, SensorChannel::LEFT, nowMs);
        prevLeftWallState_ = lw.state;
        trackWallEvents(rw, prevRightWallState_, SensorChannel::RIGHT, nowMs);
        prevRightWallState_ = rw.state;

        if (g.state == GroundState::DISTANCE_CHANGED && prevGroundState_ != GroundState::DISTANCE_CHANGED) {
            pushEvent(EnvironmentEventType::GROUND_DISTANCE_CHANGED, SensorChannel::DOWNWARD, nowMs, g.currentM);
        }
        prevGroundState_ = g.state;

        // Deterministic priority rules:
        // 1. Degraded critical front sensor
        // 2. Multiple obstacles
        // 3. Single obstacle present
        // 4. Wall-ending / reassessment
        // 5. Wall tracking
        // 6. Normal observation or Unknown
        uint8_t obsCount = (f.state == ChannelObstacleState::OBSTACLE_DETECTED ? 1 : 0) +
                           (l.state == ChannelObstacleState::OBSTACLE_DETECTED ? 1 : 0) +
                           (r.state == ChannelObstacleState::OBSTACLE_DETECTED ? 1 : 0);

        if (f.degraded) {
            state_ = EnvironmentState::SENSOR_DEGRADED;
        } else if (obsCount >= 2) {
            state_ = EnvironmentState::MULTIPLE_OBSTACLES;
        } else if (obsCount == 1) {
            state_ = EnvironmentState::OBSTACLE_PRESENT;
        } else if (lw.state == WallState::REASSESSING || rw.state == WallState::REASSESSING) {
            state_ = EnvironmentState::REASSESSING;
        } else if (lw.state == WallState::WALL_TRANSITION_CANDIDATE || rw.state == WallState::WALL_TRANSITION_CANDIDATE ||
                   lw.state == WallState::WALL_END_CONFIRMED || rw.state == WallState::WALL_END_CONFIRMED) {
            state_ = EnvironmentState::POSSIBLE_WALL_END;
        } else if (lw.state == WallState::WALL_TRACKING || rw.state == WallState::WALL_TRACKING) {
            state_ = EnvironmentState::WALL_TRACKING;
        } else if (f.state == ChannelObstacleState::NO_OBSTACLE_DETECTED) {
            state_ = EnvironmentState::NORMAL_OBSERVATION;
        } else {
            state_ = EnvironmentState::ENVIRONMENT_UNKNOWN;
        }

        uint8_t qScore = f.degraded ? 10 : (f.valid ? 90 : 30);
        EnvironmentEvent latest = eventCount_ > 0 ? events_[(eventHead_ + kMaxEventHistory - 1) % kMaxEventHistory]
                                                  : EnvironmentEvent{0, EnvironmentEventType::NONE, SensorChannel::FRONT, nowMs, 0.0f};

        return {state_, f, l, r, lw, rw, g, latest, nowMs, sequence_, qScore};
    }

    EnvironmentState state() const { return state_; }
    uint8_t eventCount() const { return eventCount_; }

private:
    void trackWallEvents(const WallStatus& w, WallState prev, SensorChannel ch, uint32_t nowMs) {
        if (w.state == prev) return;
        if (w.state == WallState::WALL_TRACKING && prev == WallState::UNKNOWN) {
            pushEvent(EnvironmentEventType::WALL_TRACKING_STARTED, ch, nowMs, w.currentDistanceM);
        } else if (w.state == WallState::WALL_TRANSITION_CANDIDATE) {
            pushEvent(EnvironmentEventType::POSSIBLE_WALL_END, ch, nowMs, w.currentDistanceM);
        } else if (w.state == WallState::WALL_END_CONFIRMED) {
            pushEvent(EnvironmentEventType::WALL_END_CONFIRMED, ch, nowMs, w.currentDistanceM);
        } else if (w.state == WallState::REASSESSING) {
            pushEvent(EnvironmentEventType::ENVIRONMENT_REASSESSMENT_STARTED, ch, nowMs, 0.0f);
        }
    }

    void pushEvent(EnvironmentEventType type, SensorChannel src, uint32_t ts, float distM) {
        events_[eventHead_] = {nextEventId_++, type, src, ts, distM};
        eventHead_ = (eventHead_ + 1) % kMaxEventHistory;
        if (eventCount_ < kMaxEventHistory) eventCount_++;
    }

    ChannelObstacleDetector frontDet_;
    ChannelObstacleDetector leftDet_;
    ChannelObstacleDetector rightDet_;
    WallTracker leftWall_;
    WallTracker rightWall_;
    GroundMonitor groundMon_;
    EnvironmentState state_;
    uint32_t sequence_;
    uint32_t nextEventId_;
    EnvironmentEvent events_[kMaxEventHistory];
    uint8_t eventCount_;
    uint8_t eventHead_;
    bool prevFrontDeg_;
    bool prevFrontObs_;
    WallState prevLeftWallState_;
    WallState prevRightWallState_;
    GroundState prevGroundState_;
};

} // namespace navicane

#endif // NAVICANE_ENVIRONMENT_DECISION_ENGINE_H
