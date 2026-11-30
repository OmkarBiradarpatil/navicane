#ifndef NAVICANE_ULTRASONIC_SENSOR_H
#define NAVICANE_ULTRASONIC_SENSOR_H

#include "../hal/interfaces.h"
#include <math.h>
#include <stdint.h>

namespace navicane {

struct UltrasonicConfig {
    SensorChannel channel = SensorChannel::FRONT;
    uint8_t trigPin = 0;
    uint8_t echoPin = 0;
    uint32_t triggerPulseUs = 10;
    uint32_t echoTimeoutUs = 20000;
    float minRangeMeters = 0.05f;
    float maxRangeMeters = 2.00f;
    float speedOfSoundCmPerUs = 0.0343f;
    uint8_t faultThreshold = 3;
};

/**
 * @brief Reusable, hardware-independent ultrasonic distance sensor driver.
 * Uses IGpio for TRIG/ECHO so it is interchangeable between ESP32 and host unit tests.
 */
class UltrasonicSensor : public ISensor {
public:
    UltrasonicSensor(IGpio* gpio, const UltrasonicConfig& cfg)
        : gpio_(gpio),
          config_(cfg),
          initialized_(false),
          consecutiveTimeouts_(0),
          lastDistanceCm_(0.0f) {}

    bool init() override {
        if (gpio_ == nullptr) {
            initialized_ = false;
            return false;
        }
        gpio_->setMode(config_.trigPin, IGpio::Mode::OUTPUT_PIN);
        gpio_->setMode(config_.echoPin, IGpio::Mode::INPUT_PIN);
        gpio_->write(config_.trigPin, false);
        initialized_ = true;
        consecutiveTimeouts_ = 0;
        return true;
    }

    SensorReading read(uint32_t nowMs) override {
        if (!initialized_ || gpio_ == nullptr) {
            return {config_.channel, 0.0f, nowMs, SensorQuality::UNINITIALIZED, false};
        }

        // Ensure clean low state before trigger pulse
        gpio_->write(config_.trigPin, false);
        gpio_->delayMicroseconds(2);

        // Generate 10us trigger pulse
        gpio_->write(config_.trigPin, true);
        gpio_->delayMicroseconds(config_.triggerPulseUs);
        gpio_->write(config_.trigPin, false);

        // Bounded ECHO measurement (0 = timeout / no echo)
        uint32_t durationUs = gpio_->measurePulseHighUs(config_.echoPin, config_.echoTimeoutUs);
        if (durationUs == 0) {
            if (consecutiveTimeouts_ < 255) {
                consecutiveTimeouts_++;
            }
            return {config_.channel, 0.0f, nowMs, SensorQuality::TIMEOUT, false};
        }

        float distanceCm = (static_cast<float>(durationUs) * config_.speedOfSoundCmPerUs) * 0.5f;
        float distanceMeters = distanceCm * 0.01f;
        lastDistanceCm_ = distanceCm;

        if (isnan(distanceMeters) || isinf(distanceMeters) ||
            distanceMeters < config_.minRangeMeters ||
            distanceMeters > config_.maxRangeMeters) {
            return {config_.channel, distanceMeters, nowMs, SensorQuality::OUT_OF_RANGE, false};
        }

        consecutiveTimeouts_ = 0;
        return {config_.channel, distanceMeters, nowMs, SensorQuality::VALID, true};
    }

    SensorChannel channel() const override {
        return config_.channel;
    }

    bool isHealthy() const override {
        return initialized_ && (consecutiveTimeouts_ < config_.faultThreshold);
    }

    float lastDistanceCm() const { return lastDistanceCm_; }
    uint8_t consecutiveTimeouts() const { return consecutiveTimeouts_; }

private:
    IGpio* gpio_;
    UltrasonicConfig config_;
    bool initialized_;
    uint8_t consecutiveTimeouts_;
    float lastDistanceCm_;
};

} // namespace navicane

#endif // NAVICANE_ULTRASONIC_SENSOR_H
