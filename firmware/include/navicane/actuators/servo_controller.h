#ifndef NAVICANE_SERVO_CONTROLLER_H
#define NAVICANE_SERVO_CONTROLLER_H

#include "../hal/interfaces.h"
#include <math.h>
#include <stdint.h>

namespace navicane {

struct ServoConfig {
    uint8_t signalPin = 18;
    uint32_t freqHz = 50;
    uint8_t resolutionBits = 16;
    uint16_t minPulseUs = 500;
    uint16_t maxPulseUs = 2400;
    float minAngleDeg = 0.0f;
    float maxAngleDeg = 180.0f;
    float safeInitAngleDeg = 90.0f;
};

/**
 * @brief Configurable PWM servo motor abstraction.
 * Power must be supplied by an external regulated 5V source with common GND.
 * Does not implement automatic scanning or safety decisions.
 */
class ServoController {
public:
    ServoController(IPwm* pwm, const ServoConfig& cfg = ServoConfig{})
        : pwm_(pwm),
          config_(cfg),
          initialized_(false),
          currentAngleDeg_(cfg.safeInitAngleDeg),
          lastPulseUs_(0) {}

    bool init() {
        if (pwm_ == nullptr || config_.freqHz == 0 ||
            config_.minPulseUs >= config_.maxPulseUs ||
            config_.minAngleDeg >= config_.maxAngleDeg) {
            initialized_ = false;
            return false;
        }
        if (!pwm_->attach(config_.signalPin, config_.freqHz, config_.resolutionBits)) {
            initialized_ = false;
            return false;
        }
        initialized_ = true;
        return setAngle(config_.safeInitAngleDeg);
    }

    /**
     * @brief Sets servo target angle in degrees.
     * @return false if uninitialized or angle is NaN/Inf/out-of-range.
     */
    bool setAngle(float angleDeg) {
        if (!initialized_ || pwm_ == nullptr) {
            return false;
        }
        if (isnan(angleDeg) || isinf(angleDeg) ||
            angleDeg < config_.minAngleDeg || angleDeg > config_.maxAngleDeg) {
            return false;
        }

        float ratio = (angleDeg - config_.minAngleDeg) /
                      (config_.maxAngleDeg - config_.minAngleDeg);
        uint32_t pulseUs = config_.minPulseUs +
            static_cast<uint32_t>(ratio * static_cast<float>(config_.maxPulseUs - config_.minPulseUs));

        uint32_t periodUs = 1000000UL / config_.freqHz;
        uint32_t maxTicks = pwm_->maxDutyTicks();
        uint32_t dutyTicks = static_cast<uint32_t>(
            (static_cast<uint64_t>(pulseUs) * maxTicks) / periodUs);

        pwm_->writeDuty(dutyTicks);
        currentAngleDeg_ = angleDeg;
        lastPulseUs_ = pulseUs;
        return true;
    }

    bool isInitialized() const { return initialized_; }
    float currentAngleDeg() const { return currentAngleDeg_; }
    uint32_t lastPulseUs() const { return lastPulseUs_; }

private:
    IPwm* pwm_;
    ServoConfig config_;
    bool initialized_;
    float currentAngleDeg_;
    uint32_t lastPulseUs_;
};

} // namespace navicane

#endif // NAVICANE_SERVO_CONTROLLER_H
