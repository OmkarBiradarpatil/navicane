#include <assert.h>
#include <stdio.h>
#include <string.h>

#include "navicane/alerts/alert_manager.h"
#include "navicane/alerts/feedback_coordinator.h"
#include "navicane/input/button_manager.h"
#include "navicane/ble/telemetry_protocol.h"

using namespace navicane;

class MockBuzzer : public IBuzzerActuator {
public:
    bool init() override { return true; }
    void tone(uint16_t freq, uint8_t duty) override { lastFreq = freq; lastDuty = duty; on = true; }
    void off() override { on = false; }
    uint16_t lastFreq = 0;
    uint8_t lastDuty = 0;
    bool on = false;
};

class MockVibration : public IVibrationActuator {
public:
    bool init() override { return true; }
    void setIntensity(uint8_t pct) override { intensity = pct; on = true; }
    void off() override { intensity = 0; on = false; }
    uint8_t intensity = 0;
    bool on = false;
};

class MockBtnGpio : public IGpio {
public:
    void setMode(uint8_t, Mode) override {}
    void write(uint8_t, bool) override {}
    bool read(uint8_t) const override { return pinHigh; }
    void delayMicroseconds(uint32_t) override {}
    uint32_t measurePulseHighUs(uint8_t, uint32_t) override { return 0; }
    bool pinHigh = true; // Active-low: true = released
};

void test_alert_priority_and_emergency() {
    AlertManager mgr;
    EnvironmentDecision dec{};
    dec.state = EnvironmentState::OBSTACLE_PRESENT;
    dec.front.state = ChannelObstacleState::OBSTACLE_DETECTED;
    dec.front.zone = ObstacleZone::NEAR;

    AlertRecord a1 = mgr.updateFromEnvironment(dec, 100);
    assert(a1.category == AlertCategory::WARNING);
    assert(a1.priority == AlertPriority::WARNING);

    // Trigger EMERGENCY -> preempts WARNING
    AlertRecord em = mgr.triggerEmergency(200);
    assert(em.category == AlertCategory::EMERGENCY);
    assert(mgr.isEmergencyActive());

    // Normal environment update must NOT cancel EMERGENCY
    dec.state = EnvironmentState::NORMAL_OBSERVATION;
    dec.front.state = ChannelObstacleState::NO_OBSTACLE_DETECTED;
    AlertRecord stillEm = mgr.updateFromEnvironment(dec, 300);
    assert(stillEm.category == AlertCategory::EMERGENCY);

    mgr.clearEmergency(400);
    assert(!mgr.isEmergencyActive());
    printf("[PASS] test_alert_priority_and_emergency\n");
}

void test_feedback_coordinator_and_missing_actuator() {
    MockBuzzer bz;
    MockVibration vib;
    BuzzerController bzCtrl(&bz);
    VibrationController vibCtrl(&vib);
    // Pass nullptr for LED to verify missing actuator safety
    FeedbackCoordinator coord(&bzCtrl, &vibCtrl, nullptr);
    coord.init();

    AlertRecord crit{1, AlertCategory::CRITICAL, AlertPriority::CRITICAL, AlertSource::FRONT, AlertLifecycle::ACTIVE, 100, 100, 1};
    coord.applyAlert(crit, 100);
    assert(bz.on && vib.on && vib.intensity == 100);

    FeedbackStatus st = coord.status(100);
    assert(st.buzzerAvailable && st.vibrationAvailable && !st.ledAvailable);

    char buf[kMaxBlePayloadBytes];
    assert(TelemetryEncoder::encodeAlertState(crit, st, buf, sizeof(buf)));
    assert(strstr(buf, "\"type\":\"ALERT_STATE\"") != nullptr);
    printf("[PASS] test_feedback_coordinator_and_missing_actuator\n");
}

void test_debounced_button_sos_and_assistant() {
    MockBtnGpio gpio;
    DebouncedButton sosBtn(&gpio, {ButtonId::SOS, 33, true, 40, 1500});
    assert(sosBtn.init());

    // Press at t=100
    gpio.pinHigh = false;
    assert(sosBtn.poll(100) == ButtonEvent::NONE);
    assert(sosBtn.poll(140) == ButtonEvent::NONE); // debounced pressed
    assert(sosBtn.isPressed());

    // Hold past 1500ms -> single LONG_PRESS
    assert(sosBtn.poll(1650) == ButtonEvent::LONG_PRESS);
    // Holding longer must NOT repeat LONG_PRESS
    assert(sosBtn.poll(2000) == ButtonEvent::NONE);

    // Release -> RELEASED
    gpio.pinHigh = true;
    sosBtn.poll(2100);
    assert(sosBtn.poll(2140) == ButtonEvent::RELEASED);
    printf("[PASS] test_debounced_button_sos_and_assistant\n");
}

int main() {
    test_alert_priority_and_emergency();
    test_feedback_coordinator_and_missing_actuator();
    test_debounced_button_sos_and_assistant();
    printf("ALL PHASE 4 C++ TESTS PASSED (3/3)\n");
    return 0;
}
