#ifndef NAVICANE_ENVIRONMENT_STATE_H
#define NAVICANE_ENVIRONMENT_STATE_H

#include "../hal/types.h"
#include <stdint.h>

namespace navicane {

/**
 * @brief Forward-compatible obstacle states for Phase 3 Decision Engine.
 */
enum class ObstacleState : uint8_t {
    UNKNOWN = 0,
    CLEAR_MONITORING,
    HAZARD_WARNING,
    HAZARD_CRITICAL,
    COVERAGE_DEGRADED
};

/**
 * @brief Forward-compatible wall-awareness states for Phase 3 Wall Logic.
 */
enum class WallState : uint8_t {
    UNKNOWN = 0,
    WALL_TRACKING,
    WALL_TRANSITION_CANDIDATE,
    WALL_END_CONFIRMED,
    REASSESSING
};

/**
 * @brief Filtered, validated observation for a single sensor channel.
 */
struct FilteredObservation {
    SensorChannel channel;
    float distanceMeters;
    uint32_t timestampMs;
    bool valid;
    bool degraded;
    bool stale;
};

/**
 * @brief Snapshot of all available sensor channels for Phase 3 consumption.
 */
struct EnvironmentSnapshot {
    FilteredObservation front;
    FilteredObservation left;
    FilteredObservation right;
    FilteredObservation downward;
    bool hasLeftSensor;
    bool hasRightSensor;
    bool hasDownwardSensor;
};

} // namespace navicane

#endif // NAVICANE_ENVIRONMENT_STATE_H
