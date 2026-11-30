#ifndef NAVICANE_BLE_SERVICE_H
#define NAVICANE_BLE_SERVICE_H

#ifndef UNIT_TEST

#include <Arduino.h>
#include <BLE.h>
#include "telemetry_protocol.h"

namespace navicane {

/**
 * @brief Non-blocking ESP32 BLE GATT Server for NAVICANE (Arduino-ESP32 BLE 4.0 API).
 * Strictly separates SENSOR_TELEMETRY, DEVICE_STATUS, BUTTON_EVENT, and SOS_EVENT.
 */
class NavicaneBleService {
public:
    NavicaneBleService()
        : connected_(false),
          initialized_(false),
          seq_(0),
          lastTelemetryMs_(0),
          telemetryIntervalMs_(150),
          lastEnvMs_(0),
          envIntervalMs_(200) {}

    bool init(const char* deviceName = "Navicane-Cane") {
        if (!BLE.begin(deviceName)) {
            return false;
        }
        BLE.setMTU(247);

        server_ = BLE.createServer();
        server_.onConnect([this](BLEServer&, const BLEConnInfo&) {
            connected_ = true;
        });
        server_.onDisconnect([this](BLEServer&, const BLEConnInfo&, unsigned char) {
            connected_ = false;
            BLE.startAdvertising();
        });

        BLEService service = server_.createService(kBleServiceUuid);

        const BLEProperty kReadNotify = static_cast<BLEProperty>(0x02 | 0x10);
        const BLEProperty kWriteAny   = static_cast<BLEProperty>(0x08 | 0x04);
        const BLEPermission kPermRead  = static_cast<BLEPermission>(0x01);
        const BLEPermission kPermWrite = static_cast<BLEPermission>(0x02);

        charTelemetry_ = service.createCharacteristic(kCharSensorTelemetryUuid, kReadNotify, kPermRead);
        charControl_   = service.createCharacteristic(kCharDeviceControlUuid, kWriteAny, kPermWrite);
        charStatus_    = service.createCharacteristic(kCharDeviceStatusUuid, kReadNotify, kPermRead);
        charSos_       = service.createCharacteristic(kCharSosEventUuid, kReadNotify, kPermRead);
        charButton_    = service.createCharacteristic(kCharButtonEventUuid, kReadNotify, kPermRead);

        BLEAdvertising adv = BLE.getAdvertising();
        adv.addServiceUUID(kBleServiceUuid);
        BLE.startAdvertising();
        initialized_ = true;
        return true;
    }

    void publishTelemetry(const EnvironmentSnapshot& snap, uint32_t nowMs) {
        if (!initialized_ || !connected_) return;
        if ((nowMs - lastTelemetryMs_) < telemetryIntervalMs_) return;
        lastTelemetryMs_ = nowMs;

        char payload[kMaxBlePayloadBytes];
        size_t len = 0;
        if (TelemetryEncoder::encodeSensorTelemetry(snap, ++seq_, nowMs, payload, sizeof(payload), &len)) {
            charTelemetry_.setValue(reinterpret_cast<const uint8_t*>(payload), len);
            charTelemetry_.notify();
        }
    }

    void publishEnvironmentState(const EnvironmentDecision& dec, uint32_t nowMs) {
        if (!initialized_ || !connected_) return;
        if ((nowMs - lastEnvMs_) < envIntervalMs_) return;
        lastEnvMs_ = nowMs;

        char payload[kMaxBlePayloadBytes];
        size_t len = 0;
        if (TelemetryEncoder::encodeEnvironmentState(dec, payload, sizeof(payload), &len)) {
            charTelemetry_.setValue(reinterpret_cast<const uint8_t*>(payload), len);
            charTelemetry_.notify();
        }
    }

    bool isConnected() const { return connected_; }

private:
    BLEServer server_;
    BLECharacteristic charTelemetry_;
    BLECharacteristic charControl_;
    BLECharacteristic charStatus_;
    BLECharacteristic charSos_;
    BLECharacteristic charButton_;
    bool connected_;
    bool initialized_;
    uint32_t seq_;
    uint32_t lastTelemetryMs_;
    uint32_t telemetryIntervalMs_;
    uint32_t lastEnvMs_;
    uint32_t envIntervalMs_;
};

} // namespace navicane

#endif // UNIT_TEST
#endif // NAVICANE_BLE_SERVICE_H
