#ifndef NAVICANE_LED_CONTROLLER_H
#define NAVICANE_LED_CONTROLLER_H

#include "../hal/interfaces.h"
#include "../alerts/alert_types.h"
#include <stdint.h>

namespace navicane {

enum class LedState : uint8_t {
    OFF = 0,
    READY,
    INFORMATION,
    CAUTION,
    WARNING,
    CRITICAL,
    EMERGENCY,
    FAULT
};

class LedController {
public:
    LedController(IGpio* gpio = nullptr, uint8_t pin = 255)
        : gpio_(gpio),
          pin_(pin),
          available_(false),
          state_(LedState::OFF),
          isOn_(false),
          lastToggleMs_(0),
          blinkPeriodMs_(0) {}

    bool init() {
        if (!gpio_ || pin_ == 255) {
            available_ = false;
            return false;
        }
        gpio_->setMode(pin_, IGpio::Mode::OUTPUT_PIN);
        gpio_->write(pin_, false);
        available_ = true;
        return true;
    }

    void setCategory(AlertCategory cat, uint32_t nowMs) {
        switch (cat) {
            case AlertCategory::EMERGENCY:
                state_ = LedState::EMERGENCY;
                blinkPeriodMs_ = 100;
                break;
            case AlertCategory::CRITICAL:
                state_ = LedState::CRITICAL;
                blinkPeriodMs_ = 200;
                break;
            case AlertCategory::WARNING:
                state_ = LedState::WARNING;
                blinkPeriodMs_ = 400;
                break;
            case AlertCategory::CAUTION:
            case AlertCategory::SENSOR_DEGRADED:
            case AlertCategory::SENSOR_UNAVAILABLE:
                state_ = LedState::CAUTION;
                blinkPeriodMs_ = 800;
                break;
            case AlertCategory::INFORMATION:
                state_ = LedState::INFORMATION;
                blinkPeriodMs_ = 1000;
                break;
            default:
                state_ = LedState::READY;
                blinkPeriodMs_ = 0; // Solid ready
                break;
        }
        isOn_ = (state_ != LedState::OFF);
        lastToggleMs_ = nowMs;
        if (available_ && gpio_) gpio_->write(pin_, isOn_);
    }

    void update(uint32_t nowMs) {
        if (!available_ || blinkPeriodMs_ == 0) return;
        if ((nowMs - lastToggleMs_) >= blinkPeriodMs_) {
            lastToggleMs_ = nowMs;
            isOn_ = !isOn_;
            if (gpio_) gpio_->write(pin_, isOn_);
        }
    }

    void stop() {
        state_ = LedState::OFF;
        isOn_ = false;
        blinkPeriodMs_ = 0;
        if (available_ && gpio_) gpio_->write(pin_, false);
    }

    bool isAvailable() const { return available_; }
    LedState state() const { return state_; }

private:
    IGpio* gpio_;
    uint8_t pin_;
    bool available_;
    LedState state_;
    bool isOn_;
    uint32_t lastToggleMs_;
    uint16_t blinkPeriodMs_;
};

} // namespace navicane

#endif // NAVICANE_LED_CONTROLLER_H
