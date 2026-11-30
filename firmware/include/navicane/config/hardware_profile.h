#ifndef NAVICANE_HARDWARE_PROFILE_H
#define NAVICANE_HARDWARE_PROFILE_H

#include <stdint.h>

namespace navicane {

/**
 * @brief PROVISIONAL Hardware Pinout & Sensor Profile (Phase 2B).
 *
 * WARNING: All GPIO assignments are PROVISIONAL until the hardware team
 * confirms the physical ESP32 board variant, ultrasonic sensor models,
 * Echo voltage-divider/level-shifter protection, and power architecture.
 *
 * ELECTRICAL SAFETY NOTES:
 * - ESP32 GPIOs are NOT 5V tolerant (max 3.6V). 5V Echo signals MUST use a
 *   voltage divider (e.g., 1kOhm / 2kOhm) or level shifter.
 * - Servo motor MUST be powered from an external regulated 5V supply with
 *   common GND to ESP32. Never power servo from ESP32 3.3V regulator.
 */
struct UltrasonicPinConfig {
    uint8_t trigPin;
    uint8_t echoPin;
    bool enabled;
};

struct HardwareProfile {
    const char* profileName = "PROVISIONAL_4CH_ESP32_V1";
    const char* firmwareVersion = "0.2.0-phase2b";
    bool hardwareVerified = false;

    // Provisional Ultrasonic GPIO Assignments
    UltrasonicPinConfig left   = {13, 14, true}; // TRIG=13, ECHO=14 (Check JTAG)
    UltrasonicPinConfig front  = {26, 27, true}; // TRIG=26, ECHO=27
    UltrasonicPinConfig right  = {32, 33, true}; // TRIG=32, ECHO=33
    UltrasonicPinConfig downward = {23, 19, true}; // TRIG=23, ECHO=19 (Check SPI)

    // Provisional Servo GPIO Assignment (External 5V, Common GND)
    uint8_t servoSignalPin = 18;
    uint32_t servoFreqHz = 50;
    uint16_t servoMinPulseUs = 500;
    uint16_t servoMaxPulseUs = 2400;
    float servoMinAngleDeg = 0.0f;
    float servoMaxAngleDeg = 180.0f;
    float servoSafeInitAngleDeg = 90.0f;

    // Ultrasonic Timing & Acoustic Profile
    uint32_t triggerPulseUs = 10;
    uint32_t echoTimeoutUs = 20000;        // 20 ms (~3.4 m max round-trip)
    uint32_t interSensorQuietMs = 15;      // Quiet interval to prevent acoustic cross-talk
    float minRangeMeters = 0.05f;
    float maxRangeMeters = 2.00f;
    float speedOfSoundCmPerUs = 0.0343f;   // 343 m/s at ~20C
};

} // namespace navicane

#endif // NAVICANE_HARDWARE_PROFILE_H
