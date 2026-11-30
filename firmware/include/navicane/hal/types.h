#ifndef NAVICANE_HAL_TYPES_H
#define NAVICANE_HAL_TYPES_H

#include <stdint.h>

namespace navicane {

enum class SensorChannel : uint8_t {
    FRONT    = 0,
    LEFT     = 1,
    RIGHT    = 2,
    DOWNWARD = 3
};

constexpr uint8_t kMaxSensorChannels = 4;

enum class SensorQuality : uint8_t {
    VALID = 0,
    OUT_OF_RANGE,
    TIMEOUT,
    FAULT,
    UNINITIALIZED
};

struct SensorReading {
    SensorChannel channel;
    float distanceMeters;
    uint32_t timestampMs;
    SensorQuality quality;
    bool valid;
};

struct SensorHealth {
    bool initialized;
    uint8_t consecutiveFailures;
    bool degraded;
    uint32_t lastValidTimestampMs;
};

enum class ButtonId : uint8_t {
    SOS = 0,
    ASSISTANT = 1
};

enum class ButtonEvent : uint8_t {
    NONE = 0,
    SHORT_PRESS,
    LONG_PRESS,
    RELEASED
};

} // namespace navicane

#endif // NAVICANE_HAL_TYPES_H
