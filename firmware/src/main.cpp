#ifndef UNIT_TEST

#include <Arduino.h>
#include "navicane/sensors/sensor_manager.h"
#include "navicane/sensors/mock_sensor.h"

// Phase 2A: Hardware-independent firmware entry point.
// Real GPIO drivers are deferred until physical hardware confirmation (Phase 2B).

static navicane::MockSensor frontSensor(navicane::SensorChannel::FRONT);
static navicane::SensorManager sensorManager;

void setup() {
    Serial.begin(115200);
    sensorManager.attachSensor(&frontSensor);
    sensorManager.initAll();
    Serial.println("[NAVICANE] Phase 2A HAL initialized (mock sensor mode).");
}

void loop() {
    uint32_t now = millis();
    if (sensorManager.update(now)) {
        auto snap = sensorManager.snapshot();
        if (snap.front.valid) {
            Serial.printf("[SENS_FRONT_01] t=%lu ms d=%.2f m\n",
                          static_cast<unsigned long>(snap.front.timestampMs),
                          snap.front.distanceMeters);
        }
    }
}

#endif // UNIT_TEST
