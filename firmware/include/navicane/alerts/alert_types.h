#ifndef NAVICANE_ALERT_TYPES_H
#define NAVICANE_ALERT_TYPES_H

#include <stdint.h>

namespace navicane {

enum class AlertCategory : uint8_t {
    NORMAL = 0,
    SYSTEM_INITIALIZING,
    INFORMATION,
    CAUTION,
    WARNING,
    CRITICAL,
    SENSOR_DEGRADED,
    SENSOR_UNAVAILABLE,
    EMERGENCY
};

// Lower numeric value = higher priority
enum class AlertPriority : uint8_t {
    EMERGENCY   = 1,
    CRITICAL    = 2,
    WARNING     = 3,
    CAUTION     = 4,
    INFORMATION = 5,
    NORMAL      = 6
};

enum class AlertSource : uint8_t {
    ENVIRONMENT_ENGINE = 0,
    FRONT,
    LEFT,
    RIGHT,
    DOWNWARD,
    WALL_TRACKER,
    PHYSICAL_SOS_BUTTON,
    ASSISTANT_BUTTON,
    SYSTEM_DIAGNOSTICS
};

enum class AlertLifecycle : uint8_t {
    IDLE = 0,
    PENDING,
    ACTIVE,
    PREEMPTED,
    ACKNOWLEDGED,
    CLEARED,
    EXPIRED,
    FAULT
};

struct AlertRecord {
    uint32_t alertId;
    AlertCategory category;
    AlertPriority priority;
    AlertSource source;
    AlertLifecycle lifecycle;
    uint32_t createdAtMs;
    uint32_t updatedAtMs;
    uint32_t sequence;
};

} // namespace navicane

#endif // NAVICANE_ALERT_TYPES_H
