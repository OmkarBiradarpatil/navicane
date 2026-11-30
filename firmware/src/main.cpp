#ifndef UNIT_TEST

#include <Arduino.h>
#include <BLE.h>
#include "navicane/config/hardware_profile.h"
#include "navicane/hal/interfaces.h"
#include "navicane/sensors/mock_sensor.h"
#include "navicane/sensors/ultrasonic_sensor.h"
#include "navicane/acquisition/sequential_scheduler.h"
#include "navicane/actuators/servo_controller.h"
#include "navicane/diagnostics/serial_diagnostics.h"
#include "navicane/ble/ble_service.h"
#include "navicane/intelligence/environment_decision_engine.h"

// Hardware-specific GPIO & LEDC implementations for ESP32 Arduino framework
class Esp32Gpio : public navicane::IGpio {
public:
    void setMode(uint8_t pin, Mode mode) override {
        pinMode(pin, mode == Mode::OUTPUT_PIN ? OUTPUT : INPUT);
    }
    void write(uint8_t pin, bool high) override {
        digitalWrite(pin, high ? HIGH : LOW);
    }
    bool read(uint8_t pin) const override {
        return digitalRead(pin) == HIGH;
    }
    void delayMicroseconds(uint32_t us) override {
        ::delayMicroseconds(us);
    }
    uint32_t measurePulseHighUs(uint8_t pin, uint32_t timeoutUs) override {
        return pulseIn(pin, HIGH, timeoutUs);
    }
};

class Esp32LedcPwm : public navicane::IPwm {
public:
    explicit Esp32LedcPwm(uint8_t ledcChannel = 0)
        : pin_(255), resolutionBits_(16) {
        (void)ledcChannel;
    }

    bool attach(uint8_t pin, uint32_t freqHz, uint8_t resolutionBits) override {
        pin_ = pin;
        resolutionBits_ = resolutionBits;
        return ledcAttach(pin_, freqHz, resolutionBits_);
    }
    void writeDuty(uint32_t dutyTicks) override {
        if (pin_ != 255) {
            ledcWrite(pin_, dutyTicks);
        }
    }
    uint32_t maxDutyTicks() const override {
        return (1UL << resolutionBits_) - 1UL;
    }
private:
    uint8_t pin_;
    uint8_t resolutionBits_;
};

static void serialPrintLine(const char* line) {
    Serial.println(line);
}

static navicane::HardwareProfile hwProfile;
static Esp32Gpio espGpio;
static Esp32LedcPwm espPwm(0);
static navicane::SequentialAcquisitionScheduler scheduler;
static navicane::ServoController servo(&espPwm);
static navicane::SerialDiagnostics diagnostics(navicane::LogLevel::INFO, serialPrintLine);
static navicane::NavicaneBleService bleService;
static navicane::EnvironmentDecisionEngine decisionEngine;

// Keep mock mode active by default until physical Echo voltage protection is verified
#ifndef NAVICANE_USE_PHYSICAL_SENSORS
static navicane::MockSensor frontSensor(navicane::SensorChannel::FRONT);
static navicane::MockSensor leftSensor(navicane::SensorChannel::LEFT);
static navicane::MockSensor rightSensor(navicane::SensorChannel::RIGHT);
static navicane::MockSensor downwardSensor(navicane::SensorChannel::DOWNWARD);
#else
static navicane::UltrasonicSensor frontSensor(&espGpio, {navicane::SensorChannel::FRONT, hwProfile.front.trigPin, hwProfile.front.echoPin});
static navicane::UltrasonicSensor leftSensor(&espGpio, {navicane::SensorChannel::LEFT, hwProfile.left.trigPin, hwProfile.left.echoPin});
static navicane::UltrasonicSensor rightSensor(&espGpio, {navicane::SensorChannel::RIGHT, hwProfile.right.trigPin, hwProfile.right.echoPin});
static navicane::UltrasonicSensor downwardSensor(&espGpio, {navicane::SensorChannel::DOWNWARD, hwProfile.downward.trigPin, hwProfile.downward.echoPin});
#endif

void setup() {
    Serial.begin(115200);
    diagnostics.logStartup(hwProfile, "esp32dev");

    scheduler.attachSensor(&frontSensor);
    scheduler.attachSensor(&leftSensor);
    scheduler.attachSensor(&rightSensor);
    scheduler.attachSensor(&downwardSensor);
    scheduler.initAll();

    servo.init();
    bleService.init("Navicane-Cane");
}

void loop() {
    uint32_t now = millis();
    scheduler.tick(now);
    auto snap = scheduler.snapshot();
    auto decision = decisionEngine.evaluate(snap, now);
    bleService.publishTelemetry(snap, now);
    bleService.publishEnvironmentState(decision, now);
    diagnostics.logSnapshotIfDue(now, snap, scheduler.lastCycleDurationMs(), &servo);
}

#endif // UNIT_TEST
