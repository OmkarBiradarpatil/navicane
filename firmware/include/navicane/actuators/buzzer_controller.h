#ifndef NAVICANE_BUZZER_CONTROLLER_H
#define NAVICANE_BUZZER_CONTROLLER_H

#include "../hal/interfaces.h"
#include "../alerts/alert_types.h"
#include <stdint.h>

namespace navicane {

struct BuzzerPattern {
    uint16_t freqHz;
    uint8_t dutyPercent;
    uint16_t onMs;
    uint16_t offMs;
};

class BuzzerController {
public:
    explicit BuzzerController(IBuzzerActuator* actuator = nullptr)
        : actuator_(actuator),
          available_(false),
          active_(false),
          isOn_(false),
          lastToggleMs_(0),
          pattern_{0, 0, 0, 0} {}

    bool init() {
        if (!actuator_) {
            available_ = false;
            return false;
        }
        available_ = actuator_->init();
        if (available_) actuator_->off();
        return available_;
    }

    void setCategory(AlertCategory cat, uint32_t nowMs) {
        if (!available_) return;
        switch (cat) {
            case AlertCategory::EMERGENCY:
                pattern_ = {2800, 80, 150, 100};
                break;
            case AlertCategory::CRITICAL:
                pattern_ = {2700, 70, 100, 100};
                break;
            case AlertCategory::WARNING:
                pattern_ = {2400, 50, 150, 350};
                break;
            case AlertCategory::CAUTION:
            case AlertCategory::SENSOR_DEGRADED:
            case AlertCategory::SENSOR_UNAVAILABLE:
                pattern_ = {2000, 30, 50, 1950};
                break;
            case AlertCategory::INFORMATION:
                pattern_ = {2200, 30, 40, 960};
                break;
            default:
                stop();
                return;
        }
        if (!active_) {
            active_ = true;
            isOn_ = true;
            lastToggleMs_ = nowMs;
            actuator_->tone(pattern_.freqHz, pattern_.dutyPercent);
        }
    }

    void update(uint32_t nowMs) {
        if (!available_ || !active_) return;
        uint16_t interval = isOn_ ? pattern_.onMs : pattern_.offMs;
        if ((nowMs - lastToggleMs_) >= interval) {
            lastToggleMs_ = nowMs;
            isOn_ = !isOn_;
            if (isOn_) {
                actuator_->tone(pattern_.freqHz, pattern_.dutyPercent);
            } else {
                actuator_->off();
            }
        }
    }

    void stop() {
        active_ = false;
        isOn_ = false;
        if (available_ && actuator_) actuator_->off();
    }

    bool isAvailable() const { return available_; }
    bool isOutputActive() const { return isOn_; }

private:
    IBuzzerActuator* actuator_;
    bool available_;
    bool active_;
    bool isOn_;
    uint32_t lastToggleMs_;
    BuzzerPattern pattern_;
};

} // namespace navicane

#endif // NAVICANE_BUZZER_CONTROLLER_H
