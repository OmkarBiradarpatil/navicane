#ifndef NAVICANE_BUTTON_MANAGER_H
#define NAVICANE_BUTTON_MANAGER_H

#include "../hal/interfaces.h"
#include <stdint.h>

namespace navicane {

struct ButtonConfig {
    ButtonId id = ButtonId::SOS;
    uint8_t pin = 255;
    bool activeLow = true;
    uint32_t debounceMs = 40;
    uint32_t longPressMs = 1500;
};

/**
 * @brief Non-blocking physical button debouncer and press/hold classifier.
 * Prevents repeated SOS generation while held and separates SOS from Assistant.
 */
class DebouncedButton : public IButton {
public:
    DebouncedButton(IGpio* gpio, const ButtonConfig& cfg)
        : gpio_(gpio),
          config_(cfg),
          initialized_(false),
          stablePressed_(false),
          rawLast_(false),
          lastChangeMs_(0),
          pressStartMs_(0),
          longPressFired_(false) {}

    bool init() override {
        if (!gpio_ || config_.pin == 255) {
            initialized_ = false;
            return false;
        }
        gpio_->setMode(config_.pin, IGpio::Mode::INPUT_PIN);
        initialized_ = true;
        return true;
    }

    ButtonEvent poll(uint32_t nowMs) override {
        if (!initialized_ || !gpio_) return ButtonEvent::NONE;

        bool raw = gpio_->read(config_.pin);
        bool rawPressed = config_.activeLow ? !raw : raw;

        if (rawPressed != rawLast_) {
            rawLast_ = rawPressed;
            lastChangeMs_ = nowMs;
        }

        if ((nowMs - lastChangeMs_) >= config_.debounceMs) {
            if (rawPressed != stablePressed_) {
                stablePressed_ = rawPressed;
                if (stablePressed_) {
                    pressStartMs_ = nowMs;
                    longPressFired_ = false;
                } else {
                    if (!longPressFired_) {
                        return ButtonEvent::SHORT_PRESS;
                    }
                    return ButtonEvent::RELEASED;
                }
            }
        }

        if (stablePressed_ && !longPressFired_ &&
            (nowMs - pressStartMs_) >= config_.longPressMs) {
            longPressFired_ = true;
            return ButtonEvent::LONG_PRESS;
        }

        return ButtonEvent::NONE;
    }

    bool isPressed() const override { return stablePressed_; }
    ButtonId id() const override { return config_.id; }

private:
    IGpio* gpio_;
    ButtonConfig config_;
    bool initialized_;
    bool stablePressed_;
    bool rawLast_;
    uint32_t lastChangeMs_;
    uint32_t pressStartMs_;
    bool longPressFired_;
};

} // namespace navicane

#endif // NAVICANE_BUTTON_MANAGER_H
