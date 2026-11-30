#ifndef NAVICANE_HAL_INTERFACES_H
#define NAVICANE_HAL_INTERFACES_H

#include "types.h"
#include <stdint.h>

namespace navicane {

/**
 * @brief Hardware-independent time provider for deterministic unit testing.
 */
class ITimeProvider {
public:
    virtual ~ITimeProvider() = default;
    virtual uint32_t millis() const = 0;
};

/**
 * @brief Abstract distance/presence sensor interface.
 */
class ISensor {
public:
    virtual ~ISensor() = default;
    virtual bool init() = 0;
    virtual SensorReading read(uint32_t nowMs) = 0;
    virtual SensorChannel channel() const = 0;
    virtual bool isHealthy() const = 0;
};

/**
 * @brief Abstract physical button interface.
 */
class IButton {
public:
    virtual ~IButton() = default;
    virtual bool init() = 0;
    virtual ButtonEvent poll(uint32_t nowMs) = 0;
    virtual bool isPressed() const = 0;
    virtual ButtonId id() const = 0;
};

/**
 * @brief Abstract haptic vibration actuator interface.
 */
class IVibrationActuator {
public:
    virtual ~IVibrationActuator() = default;
    virtual bool init() = 0;
    virtual void setIntensity(uint8_t percent) = 0;
    virtual void off() = 0;
};

/**
 * @brief Abstract acoustic buzzer actuator interface.
 */
class IBuzzerActuator {
public:
    virtual ~IBuzzerActuator() = default;
    virtual bool init() = 0;
    virtual void tone(uint16_t freqHz, uint8_t dutyPercent) = 0;
    virtual void off() = 0;
};

} // namespace navicane

#endif // NAVICANE_HAL_INTERFACES_H
