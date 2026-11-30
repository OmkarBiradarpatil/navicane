#ifndef NAVICANE_MOCK_SENSOR_H
#define NAVICANE_MOCK_SENSOR_H

#include "../hal/interfaces.h"

namespace navicane {

/**
 * @brief Simulated sensor provider for unit tests and hardware-independent development.
 * Supports front, left, and right channels with injectable distance, timeout, and fault states.
 */
class MockSensor : public ISensor {
public:
    explicit MockSensor(SensorChannel ch)
        : channel_(ch),
          initialized_(false),
          healthy_(true),
          nextDistanceMeters_(2.0f),
          nextQuality_(SensorQuality::VALID) {}

    bool init() override {
        initialized_ = true;
        return true;
    }

    SensorReading read(uint32_t nowMs) override {
        if (!initialized_) {
            return {channel_, 0.0f, nowMs, SensorQuality::UNINITIALIZED, false};
        }
        bool isValid = (nextQuality_ == SensorQuality::VALID);
        return {channel_, nextDistanceMeters_, nowMs, nextQuality_, isValid};
    }

    SensorChannel channel() const override {
        return channel_;
    }

    bool isHealthy() const override {
        return initialized_ && healthy_ && (nextQuality_ != SensorQuality::FAULT);
    }

    // Test injection helpers
    void setDistance(float meters) {
        nextDistanceMeters_ = meters;
        nextQuality_ = SensorQuality::VALID;
        healthy_ = true;
    }

    void setTimeout() {
        nextDistanceMeters_ = 0.0f;
        nextQuality_ = SensorQuality::TIMEOUT;
    }

    void setFault() {
        nextDistanceMeters_ = 0.0f;
        nextQuality_ = SensorQuality::FAULT;
        healthy_ = false;
    }

    void setOutOfRange(float meters) {
        nextDistanceMeters_ = meters;
        nextQuality_ = SensorQuality::OUT_OF_RANGE;
    }

private:
    SensorChannel channel_;
    bool initialized_;
    bool healthy_;
    float nextDistanceMeters_;
    SensorQuality nextQuality_;
};

} // namespace navicane

#endif // NAVICANE_MOCK_SENSOR_H
