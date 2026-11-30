#include <assert.h>
#include <stdio.h>
#include <string.h>

#include "navicane/ble/telemetry_protocol.h"

using namespace navicane;

void test_encode_valid_4ch_telemetry() {
    EnvironmentSnapshot snap{};
    snap.front = {SensorChannel::FRONT, 1.15f, 1000, true, false, false};
    snap.left = {SensorChannel::LEFT, 0.80f, 1015, true, false, false};
    snap.right = {SensorChannel::RIGHT, 1.50f, 1030, true, false, false};
    snap.downward = {SensorChannel::DOWNWARD, 0.95f, 1045, true, false, false};

    char buf[kMaxBlePayloadBytes];
    size_t len = 0;
    bool ok = TelemetryEncoder::encodeSensorTelemetry(snap, 42, 1050, buf, sizeof(buf), &len);
    assert(ok);
    assert(len > 0 && len < kMaxBlePayloadBytes);
    assert(strstr(buf, "\"type\":\"SENSOR_TELEMETRY\"") != nullptr);
    assert(strstr(buf, "\"seq\":42") != nullptr);
    assert(strstr(buf, "\"cm\":115") != nullptr);
    printf("[PASS] test_encode_valid_4ch_telemetry\n");
}

void test_encode_null_and_degraded() {
    EnvironmentSnapshot snap{};
    snap.front = {SensorChannel::FRONT, 0.0f, 2000, false, true, false}; // degraded fault
    snap.left = {SensorChannel::LEFT, 0.50f, 2015, true, false, true}; // stale/timeout
    snap.right = {SensorChannel::RIGHT, 1.00f, 2030, true, false, false};
    snap.downward = {SensorChannel::DOWNWARD, 0.0f, 2045, false, false, false}; // OOR

    char buf[kMaxBlePayloadBytes];
    bool ok = TelemetryEncoder::encodeSensorTelemetry(snap, 43, 2050, buf, sizeof(buf));
    assert(ok);
    assert(strstr(buf, "\"id\":\"F\",\"cm\":null,\"q\":\"FLT\",\"h\":\"DEG\"") != nullptr);
    assert(strstr(buf, "\"id\":\"L\",\"cm\":null,\"q\":\"TO\",\"h\":\"OK\"") != nullptr);
    assert(strstr(buf, "\"id\":\"D\",\"cm\":null,\"q\":\"OOR\",\"h\":\"OK\"") != nullptr);
    printf("[PASS] test_encode_null_and_degraded\n");
}

void test_no_silent_truncation() {
    EnvironmentSnapshot snap{};
    snap.front = {SensorChannel::FRONT, 1.0f, 100, true, false, false};
    char tiny[32];
    assert(!TelemetryEncoder::encodeSensorTelemetry(snap, 1, 100, tiny, sizeof(tiny)));
    printf("[PASS] test_no_silent_truncation\n");
}

int main() {
    test_encode_valid_4ch_telemetry();
    test_encode_null_and_degraded();
    test_no_silent_truncation();
    printf("ALL PHASE 2C C++ TESTS PASSED (3/3)\n");
    return 0;
}
