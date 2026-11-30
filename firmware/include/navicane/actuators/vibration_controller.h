#ifndef NAVICANE_VIBRATION_CONTROLLER_H
#define NAVICANE_VIBRATION_CONTROLLER_H

#include "../hal/interfaces.h"
#include "../alerts/alert_types.h"
#include <stdint.h>

namespace navicane {

struct VibrationPattern {
    uint8_t intensityPercent;
    uint16_t onMs;
    uint16_t offMs;
};

class VibrationController {
public:
    explicit VibrationController(IVibrationActuator* actuator = nullptr)
        : actuator_(actuator),
          available_(false),
          active_(false),
          isOn_(false),
          lastToggleMs_(0),
          pattern_{0, 0, 0} {}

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
                pattern_ = {100, 150, 100};
                break;
            case AlertCategory::CRITICAL:
                pattern_ = {100, 500, 0}; // Continuous solid vibration
                break;
            case AlertCategory::WARNING:
                pattern_ = {75, 200, 300};
                break;
            case AlertCategory::CAUTION:
            case AlertCategory::SENSOR_DEGRADED:
            case AlertCategory::SENSOR_UNAVAILABLE:
                pattern_ = {50, 50, 1950};
                break;
            case AlertCategory::INFORMATION:
                pattern_ = {60, 80, 920};
                break;
            default:
                stop();
                return;
        }
        if (!active_) {
            active_ = true;
            isOn_ = true;
            lastToggleMs_ = nowMs;
            actuator_->setIntensity(pattern_.intensityPercent);
        }
    }

    void update(uint32_t nowMs) {
        if (!available_ || !active_ || pattern_.offMs == 0) return;
        uint16_t interval = isOn_ ? pattern_.onMs : pattern_.offMs;
        if ((nowMs - lastToggleMs_) >= interval) {
            lastToggleMs_ = nowMs;
            isOn_ = !isOn_;
            if (isOn_) {
                actuator_->setIntensity(pattern_.intensityPercent);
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
    IVibrationActuator* actuator_;
    bool available_;
    bool active_;
    bool isOn_;
    uint32_t lastToggleMs_;
    VibrationPattern pattern_;
};

} // namespace navicane

#endif // NAVICANE_VIBRATION_CONTROLLER_H
