#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <string.h>

#include "navicane/config/hardware_profile.h"
#include "navicane/hal/interfaces.h"
#include "navicane/sensors/ultrasonic_sensor.h"
#include "navicane/sensors/mock_sensor.h"
#include "navicane/sensors/sensor_manager.h"
#include "navicane/acquisition/sequential_scheduler.h"
#include "navicane/actuators/servo_controller.h"
#include "navicane/diagnostics/serial_diagnostics.h"

using namespace navicane;

static bool approxEqual(float a, float b, float eps = 0.01f) {
    return fabsf(a - b) <= eps;
}

class MockGpio : public IGpio {
public:
    MockGpio() : lastTrigPin(255), trigCount(0), nextPulseUs(0) {}

    void setMode(uint8_t, Mode) override {}
    void write(uint8_t pin, bool high) override {
        if (high) {
            lastTrigPin = pin;
            trigCount++;
        }
    }
    bool read(uint8_t) const override { return false; }
    void delayMicroseconds(uint32_t) override {}
    uint32_t measurePulseHighUs(uint8_t, uint32_t) override {
        return nextPulseUs;
    }

    uint8_t lastTrigPin;
    uint32_t trigCount;
    uint32_t nextPulseUs;
};

class MockPwm : public IPwm {
public:
    MockPwm() : attached(false), pin_(0), freq_(0), bits_(16), lastDuty(0) {}

    bool attach(uint8_t pin, uint32_t freqHz, uint8_t resolutionBits) override {
        attached = true;
        pin_ = pin;
        freq_ = freqHz;
        bits_ = resolutionBits;
        return true;
    }
    void writeDuty(uint32_t dutyTicks) override { lastDuty = dutyTicks; }
    uint32_t maxDutyTicks() const override { return (1UL << bits_) - 1UL; }

    bool attached;
    uint8_t pin_;
    uint32_t freq_;
    uint8_t bits_;
    uint32_t lastDuty;
};

static int g_diagLines = 0;
static void testPrinter(const char* line) {
    (void)line;
    g_diagLines++;
}

void test_ultrasonic_driver() {
    MockGpio gpio;
    UltrasonicConfig cfg{SensorChannel::FRONT, 26, 27};
    UltrasonicSensor sensor(&gpio, cfg);
    assert(sensor.init());
    assert(sensor.isHealthy());

    // Valid ~1.00 m (5831 us * 0.0343 / 2 = 100.00 cm = 1.00 m)
    gpio.nextPulseUs = 5831;
    SensorReading r1 = sensor.read(100);
    assert(r1.valid);
    assert(r1.quality == SensorQuality::VALID);
    assert(r1.timestampMs == 100);
    assert(approxEqual(r1.distanceMeters, 1.00f));

    // Zero duration (No Echo / Timeout)
    gpio.nextPulseUs = 0;
    SensorReading r2 = sensor.read(150);
    assert(!r2.valid);
    assert(r2.quality == SensorQuality::TIMEOUT);
    assert(sensor.isHealthy()); // 1 timeout < 3

    // Out-of-range low (< 0.05m)
    gpio.nextPulseUs = 100; // ~0.017 m
    SensorReading r3 = sensor.read(200);
    assert(!r3.valid);
    assert(r3.quality == SensorQuality::OUT_OF_RANGE);

    // Out-of-range high (> 2.00m)
    gpio.nextPulseUs = 15000; // ~2.57 m
    SensorReading r4 = sensor.read(250);
    assert(!r4.valid);
    assert(r4.quality == SensorQuality::OUT_OF_RANGE);

    // 3 consecutive timeouts -> unhealthy
    gpio.nextPulseUs = 0;
    sensor.read(300);
    sensor.read(350);
    sensor.read(400);
    assert(!sensor.isHealthy());

    printf("[PASS] test_ultrasonic_driver\n");
}

void test_sequential_scheduler_4_sensors() {
    MockGpio gpioFront;
    gpioFront.nextPulseUs = 5831; // 1.00 m
    UltrasonicSensor front(&gpioFront, {SensorChannel::FRONT, 26, 27});

    MockSensor left(SensorChannel::LEFT);
    MockSensor right(SensorChannel::RIGHT);
    MockSensor downward(SensorChannel::DOWNWARD);

    SequentialAcquisitionScheduler scheduler;
    scheduler.attachSensor(&front);
    scheduler.attachSensor(&left);
    scheduler.attachSensor(&right);
    scheduler.attachSensor(&downward);
    assert(scheduler.initAll());

    left.setDistance(0.80f);
    right.setDistance(1.20f);
    downward.setDistance(0.95f);

    // Sample 0: FRONT at t=0
    assert(scheduler.tick(0) == true);
    // Quiet interval (15ms): t=10 must not sample
    assert(scheduler.tick(10) == false);
    // Sample 1: LEFT at t=15
    assert(scheduler.tick(15) == true);
    // Sample 2: RIGHT at t=30
    assert(scheduler.tick(30) == true);
    // Sample 3: DOWNWARD at t=45 (completes 1st cycle)
    assert(scheduler.tick(45) == true);
    assert(scheduler.lastCycleDurationMs() == 45);

    EnvironmentSnapshot snap = scheduler.snapshot();
    assert(snap.hasLeftSensor && snap.hasRightSensor && snap.hasDownwardSensor);
    assert(snap.front.valid && approxEqual(snap.front.distanceMeters, 1.00f));
    assert(snap.left.valid && approxEqual(snap.left.distanceMeters, 0.80f));
    assert(snap.right.valid && approxEqual(snap.right.distanceMeters, 1.20f));
    assert(snap.downward.valid && approxEqual(snap.downward.distanceMeters, 0.95f));

    // Fail FRONT 3 times while LEFT/RIGHT/DOWNWARD keep working
    gpioFront.nextPulseUs = 0;
    uint32_t t = 60;
    for (int cycle = 0; cycle < 3; ++cycle) {
        for (int ch = 0; ch < 4; ++ch) {
            assert(scheduler.tick(t) == true);
            t += 15;
        }
    }

    snap = scheduler.snapshot();
    assert(!snap.front.valid && snap.front.degraded);
    assert(snap.left.valid && !snap.left.degraded);
    assert(snap.right.valid && !snap.right.degraded);
    assert(snap.downward.valid && !snap.downward.degraded);

    printf("[PASS] test_sequential_scheduler_4_sensors\n");
}

void test_servo_controller() {
    MockPwm pwm;
    ServoController servo(&pwm);
    assert(servo.init());
    assert(pwm.attached);
    assert(approxEqual(servo.currentAngleDeg(), 90.0f));

    assert(servo.setAngle(0.0f));
    assert(servo.lastPulseUs() == 500);

    assert(servo.setAngle(180.0f));
    assert(servo.lastPulseUs() == 2400);

    // Invalid commands rejected
    assert(!servo.setAngle(-1.0f));
    assert(!servo.setAngle(181.0f));
    assert(!servo.setAngle(NAN));
    assert(!servo.setAngle(INFINITY));
    assert(approxEqual(servo.currentAngleDeg(), 180.0f));

    printf("[PASS] test_servo_controller\n");
}

void test_serial_diagnostics() {
    HardwareProfile profile;
    SerialDiagnostics diag(LogLevel::INFO, testPrinter);
    g_diagLines = 0;
    diag.logStartup(profile, "esp32dev");
    assert(g_diagLines == 2);

    EnvironmentSnapshot snap{};
    snap.front = {SensorChannel::FRONT, 1.0f, 100, true, false, false};
    diag.logSnapshotIfDue(500, snap, 45);
    int afterFirst = g_diagLines;
    assert(afterFirst > 2);

    // Rate-limited within 500ms
    diag.logSnapshotIfDue(600, snap, 45);
    assert(g_diagLines == afterFirst);

    printf("[PASS] test_serial_diagnostics\n");
}

int main() {
    test_ultrasonic_driver();
    test_sequential_scheduler_4_sensors();
    test_servo_controller();
    test_serial_diagnostics();
    printf("ALL PHASE 2B UNIT TESTS PASSED (4/4)\n");
    return 0;
}
