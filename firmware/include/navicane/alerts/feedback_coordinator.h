#ifndef NAVICANE_FEEDBACK_COORDINATOR_H
#define NAVICANE_FEEDBACK_COORDINATOR_H

#include "alert_types.h"
#include "../actuators/buzzer_controller.h"
#include "../actuators/vibration_controller.h"
#include "../actuators/led_controller.h"
#include <stdint.h>

namespace navicane {

struct FeedbackStatus {
    AlertCategory activeCategory;
    bool buzzerAvailable;
    bool buzzerActive;
    bool vibrationAvailable;
    bool vibrationActive;
    bool ledAvailable;
    LedState ledState;
    uint32_t timestampMs;
};

class FeedbackCoordinator {
public:
    FeedbackCoordinator(
        BuzzerController* buzzer = nullptr,
        VibrationController* vibration = nullptr,
        LedController* led = nullptr)
        : buzzer_(buzzer),
          vibration_(vibration),
          led_(led),
          lastCategory_(AlertCategory::NORMAL) {}

    void init() {
        if (buzzer_) buzzer_->init();
        if (vibration_) vibration_->init();
        if (led_) led_->init();
    }

    void applyAlert(const AlertRecord& alert, uint32_t nowMs) {
        if (alert.category != lastCategory_) {
            lastCategory_ = alert.category;
            if (alert.category == AlertCategory::NORMAL || alert.lifecycle == AlertLifecycle::CLEARED) {
                if (buzzer_) buzzer_->stop();
                if (vibration_) vibration_->stop();
                if (led_) led_->setCategory(AlertCategory::NORMAL, nowMs);
            } else {
                if (buzzer_) buzzer_->setCategory(alert.category, nowMs);
                if (vibration_) vibration_->setCategory(alert.category, nowMs);
                if (led_) led_->setCategory(alert.category, nowMs);
            }
        }
        if (buzzer_) buzzer_->update(nowMs);
        if (vibration_) vibration_->update(nowMs);
        if (led_) led_->update(nowMs);
    }

    FeedbackStatus status(uint32_t nowMs) const {
        return {
            lastCategory_,
            buzzer_ ? buzzer_->isAvailable() : false,
            buzzer_ ? buzzer_->isOutputActive() : false,
            vibration_ ? vibration_->isAvailable() : false,
            vibration_ ? vibration_->isOutputActive() : false,
            led_ ? led_->isAvailable() : false,
            led_ ? led_->state() : LedState::OFF,
            nowMs
        };
    }

private:
    BuzzerController* buzzer_;
    VibrationController* vibration_;
    LedController* led_;
    AlertCategory lastCategory_;
};

} // namespace navicane

#endif // NAVICANE_FEEDBACK_COORDINATOR_H
