#include <assert.h>
#include <stdio.h>
#include <string.h>

#include "navicane/intelligence/environment_decision_engine.h"
#include "navicane/ble/telemetry_protocol.h"

using namespace navicane;

void test_obstacle_detector() {
    ChannelObstacleDetector det(SensorChannel::FRONT);
    // 2 samples at 0.45m -> OBSTACLE_DETECTED, IMMEDIATE
    FilteredObservation o1{SensorChannel::FRONT, 0.45f, 100, true, false, false};
    det.update(o1);
    DirectionalObservation d2 = det.update({SensorChannel::FRONT, 0.45f, 150, true, false, false});
    assert(d2.state == ChannelObstacleState::OBSTACLE_DETECTED);
    assert(d2.zone == ObstacleZone::IMMEDIATE);

    // Hysteresis: 0.60m stays IMMEDIATE (exit is 0.65m)
    DirectionalObservation d3 = det.update({SensorChannel::FRONT, 0.60f, 200, true, false, false});
    assert(d3.zone == ObstacleZone::IMMEDIATE);

    // Stale reading -> UNKNOWN (never clear)
    DirectionalObservation d4 = det.update({SensorChannel::FRONT, 1.80f, 500, true, false, true});
    assert(d4.state == ChannelObstacleState::UNKNOWN);

    // Degraded -> DEGRADED
    DirectionalObservation d5 = det.update({SensorChannel::FRONT, 0.0f, 550, false, true, false});
    assert(d5.state == ChannelObstacleState::DEGRADED);
    printf("[PASS] test_obstacle_detector\n");
}

void test_wall_tracker_and_wall_end() {
    WallTracker wt(SensorChannel::LEFT);
    for (int i = 0; i < 4; ++i) {
        wt.update({SensorChannel::LEFT, 0.75f, static_cast<uint32_t>(i * 50), true, false, false});
    }
    assert(wt.state() == WallState::WALL_TRACKING);

    // Single-sample disturbance -> candidate, NOT confirmed
    wt.update({SensorChannel::LEFT, 1.80f, 250, true, false, false});
    assert(wt.state() == WallState::WALL_TRANSITION_CANDIDATE);

    // 2 more samples -> WALL_END_CONFIRMED
    wt.update({SensorChannel::LEFT, 1.80f, 300, true, false, false});
    wt.update({SensorChannel::LEFT, 1.80f, 350, true, false, false});
    assert(wt.state() == WallState::WALL_END_CONFIRMED);

    // Next update -> REASSESSING
    wt.update({SensorChannel::LEFT, 1.80f, 400, true, false, false});
    assert(wt.state() == WallState::REASSESSING);
    printf("[PASS] test_wall_tracker_and_wall_end\n");
}

void test_decision_engine_and_ble_encoding() {
    EnvironmentDecisionEngine engine;
    EnvironmentSnapshot snap{};
    snap.front = {SensorChannel::FRONT, 0.45f, 100, true, false, false};
    snap.hasLeftSensor = true;
    snap.left = {SensorChannel::LEFT, 1.80f, 100, true, false, false};
    snap.hasDownwardSensor = true;
    snap.downward = {SensorChannel::DOWNWARD, 0.95f, 100, true, false, false};

    engine.evaluate(snap, 100);
    EnvironmentDecision dec = engine.evaluate(snap, 150);
    assert(dec.state == EnvironmentState::OBSTACLE_PRESENT);

    char buf[kMaxBlePayloadBytes];
    size_t len = 0;
    assert(TelemetryEncoder::encodeEnvironmentState(dec, buf, sizeof(buf), &len));
    assert(strstr(buf, "\"type\":\"ENVIRONMENT_STATE\"") != nullptr);
    assert(strstr(buf, "\"state\":\"OBSTACLE_PRESENT\"") != nullptr);
    printf("[PASS] test_decision_engine_and_ble_encoding\n");
}

int main() {
    test_obstacle_detector();
    test_wall_tracker_and_wall_end();
    test_decision_engine_and_ble_encoding();
    printf("ALL PHASE 3 C++ TESTS PASSED (3/3)\n");
    return 0;
}
