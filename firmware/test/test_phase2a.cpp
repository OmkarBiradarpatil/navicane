#include <assert.h>
#include <math.h>
#include <stdio.h>

#include "navicane/hal/types.h"
#include "navicane/hal/interfaces.h"
#include "navicane/filtering/median_filter.h"
#include "navicane/sensors/mock_sensor.h"
#include "navicane/sensors/sensor_validation.h"
#include "navicane/sensors/sensor_manager.h"

using namespace navicane;

static bool approxEqual(float a, float b, float eps = 0.001f) {
    return fabsf(a - b) <= eps;
}

void test_median_filter_spike_rejection() {
    MedianFilter<3> filter;
    assert(!filter.isReady());

    filter.push(1.20f);
    assert(filter.isReady());
    assert(approxEqual(filter.value(), 1.20f));

    // Inject single-frame spike (e.g. acoustic multipath)
    filter.push(0.10f);
    filter.push(1.22f);
    // Median of [1.20, 0.10, 1.22] must be 1.20
    assert(approxEqual(filter.value(), 1.20f));

    // Sustained hazard should pass through without delay
    filter.push(0.45f);
    filter.push(0.44f);
    // Median of [1.22, 0.45, 0.44] must be 0.45
    assert(approxEqual(filter.value(), 0.45f));

    filter.reset();
    assert(!filter.isReady());
    printf("[PASS] test_median_filter_spike_rejection\n");
}

void test_sensor_validator_range_and_faults() {
    SensorValidator validator;
    validator.setInitialized(true);

    // Valid reading
    SensorReading r1{SensorChannel::FRONT, 0.85f, 100, SensorQuality::VALID, true};
    SensorReading v1 = validator.validate(r1);
    assert(v1.valid);
    assert(!validator.health().degraded);
    assert(!validator.isStale(250));
    assert(validator.isStale(350)); // 350 - 100 = 250 > 200ms

    // Out-of-range low (< 0.05m)
    SensorReading rLow{SensorChannel::FRONT, 0.02f, 150, SensorQuality::VALID, true};
    SensorReading vLow = validator.validate(rLow);
    assert(!vLow.valid);
    assert(vLow.quality == SensorQuality::OUT_OF_RANGE);
    assert(validator.health().consecutiveFailures == 1);
    assert(!validator.health().degraded);

    // Timeout (failure 2)
    SensorReading rTo{SensorChannel::FRONT, 0.0f, 200, SensorQuality::TIMEOUT, false};
    SensorReading vTo = validator.validate(rTo);
    assert(!vTo.valid);
    assert(validator.health().consecutiveFailures == 2);
    assert(!validator.health().degraded);

    // Out-of-range high (> 2.00m) -> failure 3 -> degraded!
    SensorReading rHigh{SensorChannel::FRONT, 2.50f, 250, SensorQuality::VALID, true};
    SensorReading vHigh = validator.validate(rHigh);
    assert(!vHigh.valid);
    assert(validator.health().consecutiveFailures == 3);
    assert(validator.health().degraded);

    // Recovery on valid reading
    SensorReading rRec{SensorChannel::FRONT, 1.10f, 300, SensorQuality::VALID, true};
    SensorReading vRec = validator.validate(rRec);
    assert(vRec.valid);
    assert(validator.health().consecutiveFailures == 0);
    assert(!validator.health().degraded);

    printf("[PASS] test_sensor_validator_range_and_faults\n");
}

void test_sensor_manager_multi_channel_and_timing() {
    MockSensor front(SensorChannel::FRONT);
    MockSensor left(SensorChannel::LEFT);
    MockSensor right(SensorChannel::RIGHT);

    SensorManager manager;
    manager.attachSensor(&front);
    manager.attachSensor(&left);
    manager.attachSensor(&right);
    assert(manager.initAll());

    front.setDistance(1.00f);
    left.setDistance(0.75f);
    right.setDistance(1.50f);

    // First sample at t=0
    assert(manager.update(0) == true);
    EnvironmentSnapshot snap = manager.snapshot();
    assert(snap.hasLeftSensor && snap.hasRightSensor);
    assert(snap.front.valid && approxEqual(snap.front.distanceMeters, 1.00f));
    assert(snap.left.valid && approxEqual(snap.left.distanceMeters, 0.75f));
    assert(snap.right.valid && approxEqual(snap.right.distanceMeters, 1.50f));

    // Non-blocking: calling before 50ms interval should not sample
    assert(manager.update(25) == false);

    // Inject 3 timeouts on front sensor -> should flag degraded
    front.setTimeout();
    assert(manager.update(50) == true);
    assert(manager.update(100) == true);
    assert(manager.update(150) == true);

    snap = manager.snapshot();
    assert(!snap.front.valid);
    assert(snap.front.degraded);
    assert(snap.left.valid && !snap.left.degraded);

    printf("[PASS] test_sensor_manager_multi_channel_and_timing\n");
}

int main() {
    test_median_filter_spike_rejection();
    test_sensor_validator_range_and_faults();
    test_sensor_manager_multi_channel_and_timing();
    printf("ALL PHASE 2A UNIT TESTS PASSED (3/3)\n");
    return 0;
}
