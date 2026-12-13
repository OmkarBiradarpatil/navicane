/*
 * ============================================================================
 * NAVICANE — Unified ESP32 Smart Assistive Cane Firmware (Arduino IDE Export)
 * ============================================================================
 * Target Board : ESP32 Dev Module (esp32dev)
 * Version      : 0.5.1 (Unified side obstacle and wall decision logic)
 *
 * IMPORTANT ELECTRICAL SAFETY WARNINGS (VERIFY BEFORE POWER-ON):
 * 1. ECHO 5V PROTECTION: ESP32 GPIOs are NOT 5V tolerant (max 3.6V).
 *    If using 5V HC-SR04 sensors, every Echo line (GPIO 14, 27, 33, 19) MUST
 *    use a 1kOhm / 2kOhm voltage divider or 5V->3.3V level shifter.
 * 2. SERVO POWER: Servo (GPIO 18) MUST be powered from an external regulated
 *    5V supply sharing a COMMON GND with the ESP32. Never power from ESP32 3.3V.
 * 3. ACTUATOR DRIVERS: Vibration motor and buzzer must use transistor/MOSFET
 *    drivers with flyback protection (1N4148) across inductive loads.
 * 4. INPUT-ONLY PINS: GPIO 34-39 lack internal pull-ups; external 10kOhm
 *    pull-up to 3.3V is mandatory if buttons are wired to GPIO 34-39.
 * 5. SET NAVICANE_USE_PHYSICAL_SENSORS TO 1 ONLY AFTER WIRING IS VERIFIED.
 * ============================================================================
 */

#include <Arduino.h>
#include <Wire.h>
#include <math.h>
#include <stdint.h>
#include <stddef.h>
#include <stdio.h>
#include <string.h>

// Support both ESP32 Arduino Core 4.x (<BLE.h>) and Core 2.x/3.x (<BLEDevice.h>)
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 4
  #define NAVICANE_BLE_V4 1
  #include <BLE.h>
#else
  #define NAVICANE_BLE_V4 0
  #include <BLEDevice.h>
  #include <BLEServer.h>
  #include <BLEUtils.h>
  #include <BLE2902.h>
#endif

// ============================================================================
// 0. HARDWARE TEAM CONFIGURATION (PROVISIONAL — VERIFY WIRING BEFORE ENABLING)
// ============================================================================
// Set to 1 ONLY after Echo 5V protection & sensor wiring are physically verified.
// When 0, sensors run in safe MockSensor mode (marked PROVISIONAL/UNVERIFIED).
#define NAVICANE_USE_PHYSICAL_SENSORS 0
#define NAVICANE_ENABLE_ACTUATORS     0
#define NAVICANE_ENABLE_MPU6050       1

namespace navicane {

// ============================================================================
// 1. HAL TYPES & INTERFACES (Phase 2A + 2B)
// ============================================================================
enum class SensorChannel : uint8_t { FRONT = 0, LEFT = 1, RIGHT = 2, DOWNWARD = 3 };
constexpr uint8_t kMaxSensorChannels = 4;

enum class SensorQuality : uint8_t { VALID = 0, OUT_OF_RANGE, TIMEOUT, FAULT, UNINITIALIZED };

struct SensorReading {
    SensorChannel channel;
    float distanceMeters;
    uint32_t timestampMs;
    SensorQuality quality;
    bool valid;
};

struct SensorHealth {
    bool initialized;
    uint8_t consecutiveFailures;
    bool degraded;
    uint32_t lastValidTimestampMs;
};

enum class ButtonId : uint8_t { SOS = 0, ASSISTANT = 1 };
enum class ButtonEvent : uint8_t { NONE = 0, SHORT_PRESS, LONG_PRESS, RELEASED };

class IGpio {
public:
    enum class Mode : uint8_t { INPUT_PIN = 0, OUTPUT_PIN = 1 };
    virtual ~IGpio() = default;
    virtual void setMode(uint8_t pin, Mode mode) = 0;
    virtual void write(uint8_t pin, bool high) = 0;
    virtual bool read(uint8_t pin) const = 0;
    virtual void delayMicroseconds(uint32_t us) = 0;
    virtual uint32_t measurePulseHighUs(uint8_t pin, uint32_t timeoutUs) = 0;
};

class IPwm {
public:
    virtual ~IPwm() = default;
    virtual bool attach(uint8_t pin, uint32_t freqHz, uint8_t resolutionBits) = 0;
    virtual void writeDuty(uint32_t dutyTicks) = 0;
    virtual uint32_t maxDutyTicks() const = 0;
};

class ISensor {
public:
    virtual ~ISensor() = default;
    virtual bool init() = 0;
    virtual SensorReading read(uint32_t nowMs) = 0;
    virtual SensorChannel channel() const = 0;
    virtual bool isHealthy() const = 0;
};

class IButton {
public:
    virtual ~IButton() = default;
    virtual bool init() = 0;
    virtual ButtonEvent poll(uint32_t nowMs) = 0;
    virtual bool isPressed() const = 0;
    virtual ButtonId id() const = 0;
};

class IVibrationActuator {
public:
    virtual ~IVibrationActuator() = default;
    virtual bool init() = 0;
    virtual void setIntensity(uint8_t percent) = 0;
    virtual void off() = 0;
};

class IBuzzerActuator {
public:
    virtual ~IBuzzerActuator() = default;
    virtual bool init() = 0;
    virtual void tone(uint16_t freqHz, uint8_t dutyPercent) = 0;
    virtual void off() = 0;
};

// ============================================================================
// 2. PROVISIONAL HARDWARE PROFILE (Phase 2B + Phase 4)
// ============================================================================
struct UltrasonicPinConfig { uint8_t trigPin; uint8_t echoPin; bool enabled; };

struct HardwareProfile {
    const char* profileName = "PROVISIONAL_ESP32_DEV_MODULE_V1";
    const char* firmwareVersion = "0.5.0-arduino";
    bool hardwareVerified = (NAVICANE_USE_PHYSICAL_SENSORS == 1);

    // Provisional Ultrasonic GPIO Assignments
    UltrasonicPinConfig left     = {13, 14, true};
    UltrasonicPinConfig front    = {26, 27, true};
    UltrasonicPinConfig right    = {32, 33, true};
    UltrasonicPinConfig downward = {23, 19, true};

    // Provisional Servo GPIO Assignment (External 5V + Common GND)
    uint8_t servoSignalPin = 18;
    uint32_t servoFreqHz = 50;
    uint16_t servoMinPulseUs = 500;
    uint16_t servoMaxPulseUs = 2400;
    float servoMinAngleDeg = 0.0f;
    float servoMaxAngleDeg = 180.0f;
    float servoSafeInitAngleDeg = 90.0f;

    // Provisional Actuators & Buttons (Confirm before enabling NAVICANE_ENABLE_ACTUATORS)
    uint8_t buzzerPin    = 4;   // Candidate: GPIO 4 (output gated by NAVICANE_ENABLE_ACTUATORS)
    uint8_t vibrationPin = 255; // MUST be assigned after driver/wiring verification
    uint8_t statusLedPin = 2;   // Onboard ESP32 Dev Module LED
    uint8_t sosBtnPin    = 255; // Unassigned until confirmed (candidate: GPIO 35 w/ ext pull-up)
    uint8_t assistBtnPin = 255; // Unassigned until confirmed (candidate: GPIO 34 w/ ext pull-up)

    // Provisional MPU6050 I2C Pins (3.3V VCC, Common GND, INT unconnected)
    uint8_t i2cSdaPin    = 21;
    uint8_t i2cSclPin    = 22;
    uint8_t mpuI2cAddr   = 0x68;

    // Ultrasonic Timing & Acoustic Profile
    uint32_t triggerPulseUs = 10;
    uint32_t echoTimeoutUs = 20000;
    uint32_t interSensorQuietMs = 15;
    float minRangeMeters = 0.05f;
    float maxRangeMeters = 2.00f;
    float speedOfSoundCmPerUs = 0.0343f;
};

// ============================================================================
// 3. FILTERING, VALIDATION & ENVIRONMENT STRUCTURES (Phase 2A)
// ============================================================================
template <size_t N = 3>
class MedianFilter {
public:
    MedianFilter() : count_(0), index_(0) {
        for (size_t i = 0; i < N; ++i) buffer_[i] = 0.0f;
    }
    void push(float sample) {
        buffer_[index_] = sample;
        index_ = (index_ + 1) % N;
        if (count_ < N) count_++;
    }
    float value() const {
        if (count_ == 0) return 0.0f;
        float sorted[N];
        for (size_t i = 0; i < count_; ++i) sorted[i] = buffer_[i];
        for (size_t i = 1; i < count_; ++i) {
            float key = sorted[i];
            size_t j = i;
            while (j > 0 && sorted[j - 1] > key) { sorted[j] = sorted[j - 1]; --j; }
            sorted[j] = key;
        }
        return sorted[count_ / 2];
    }
    void reset() { count_ = 0; index_ = 0; }
private:
    float buffer_[N];
    size_t count_;
    size_t index_;
};

struct ValidationConfig {
    float minRangeMeters = 0.05f;
    float maxRangeMeters = 2.00f;
    uint32_t maxAgeMs = 200;
    uint8_t faultThreshold = 3;
};

class SensorValidator {
public:
    explicit SensorValidator(const ValidationConfig& cfg = ValidationConfig{})
        : config_(cfg), health_{false, 0, false, 0} {}
    void setInitialized(bool init) { health_.initialized = init; if (!init) health_.degraded = true; }
    SensorReading validate(const SensorReading& raw) {
        SensorReading result = raw;
        if (!health_.initialized || raw.quality == SensorQuality::UNINITIALIZED) {
            result.valid = false; result.quality = SensorQuality::UNINITIALIZED; recordFailure(); return result;
        }
        if (raw.quality == SensorQuality::TIMEOUT || raw.quality == SensorQuality::FAULT) {
            result.valid = false; recordFailure(); return result;
        }
        if (isnan(raw.distanceMeters) || isinf(raw.distanceMeters) ||
            raw.distanceMeters < config_.minRangeMeters || raw.distanceMeters > config_.maxRangeMeters) {
            result.valid = false; result.quality = SensorQuality::OUT_OF_RANGE; recordFailure(); return result;
        }
        result.valid = true; result.quality = SensorQuality::VALID;
        health_.consecutiveFailures = 0; health_.degraded = false; health_.lastValidTimestampMs = raw.timestampMs;
        return result;
    }
    bool isStale(uint32_t nowMs) const {
        return health_.lastValidTimestampMs == 0 || (nowMs - health_.lastValidTimestampMs) > config_.maxAgeMs;
    }
    const SensorHealth& health() const { return health_; }
private:
    void recordFailure() {
        if (health_.consecutiveFailures < 255) health_.consecutiveFailures++;
        if (health_.consecutiveFailures >= config_.faultThreshold) health_.degraded = true;
    }
    ValidationConfig config_;
    SensorHealth health_;
};

enum class WallState : uint8_t { UNKNOWN = 0, WALL_TRACKING, WALL_TRANSITION_CANDIDATE, WALL_END_CONFIRMED, REASSESSING };

struct FilteredObservation {
    SensorChannel channel;
    float distanceMeters;
    uint32_t timestampMs;
    bool valid;
    bool degraded;
    bool stale;
};

struct EnvironmentSnapshot {
    FilteredObservation front;
    FilteredObservation left;
    FilteredObservation right;
    FilteredObservation downward;
    bool hasLeftSensor;
    bool hasRightSensor;
    bool hasDownwardSensor;
};

// ============================================================================
// 4. SENSORS, SEQUENTIAL SCHEDULER & SERVO (Phase 2B)
// ============================================================================
class MockSensor : public ISensor {
public:
    explicit MockSensor(SensorChannel ch) : channel_(ch), initialized_(false), nextDistanceM_(2.0f) {}
    bool init() override { initialized_ = true; return true; }
    SensorReading read(uint32_t nowMs) override {
        return {channel_, nextDistanceM_, nowMs, initialized_ ? SensorQuality::VALID : SensorQuality::UNINITIALIZED, initialized_};
    }
    SensorChannel channel() const override { return channel_; }
    bool isHealthy() const override { return initialized_; }
private:
    SensorChannel channel_;
    bool initialized_;
    float nextDistanceM_;
};

struct UltrasonicConfig {
    SensorChannel channel;
    uint8_t trigPin;
    uint8_t echoPin;
    uint32_t triggerPulseUs = 10;
    uint32_t echoTimeoutUs = 20000;
    float minRangeMeters = 0.05f;
    float maxRangeMeters = 2.00f;
    float speedOfSoundCmPerUs = 0.0343f;
    uint8_t faultThreshold = 3;
};

class UltrasonicSensor : public ISensor {
public:
    UltrasonicSensor(IGpio* gpio, const UltrasonicConfig& cfg)
        : gpio_(gpio), config_(cfg), initialized_(false), consecutiveTimeouts_(0) {}
    bool init() override {
        if (!gpio_) return false;
        gpio_->setMode(config_.trigPin, IGpio::Mode::OUTPUT_PIN);
        gpio_->setMode(config_.echoPin, IGpio::Mode::INPUT_PIN);
        gpio_->write(config_.trigPin, false);
        initialized_ = true;
        return true;
    }
    SensorReading read(uint32_t nowMs) override {
        if (!initialized_ || !gpio_) return {config_.channel, 0.0f, nowMs, SensorQuality::UNINITIALIZED, false};
        gpio_->write(config_.trigPin, false); gpio_->delayMicroseconds(2);
        gpio_->write(config_.trigPin, true);  gpio_->delayMicroseconds(config_.triggerPulseUs);
        gpio_->write(config_.trigPin, false);
        uint32_t dur = gpio_->measurePulseHighUs(config_.echoPin, config_.echoTimeoutUs);
        if (dur == 0) {
            if (consecutiveTimeouts_ < 255) consecutiveTimeouts_++;
            return {config_.channel, 0.0f, nowMs, SensorQuality::TIMEOUT, false};
        }
        float m = ((static_cast<float>(dur) * config_.speedOfSoundCmPerUs) * 0.5f) * 0.01f;
        if (isnan(m) || isinf(m) || m < config_.minRangeMeters || m > config_.maxRangeMeters) {
            return {config_.channel, m, nowMs, SensorQuality::OUT_OF_RANGE, false};
        }
        consecutiveTimeouts_ = 0;
        return {config_.channel, m, nowMs, SensorQuality::VALID, true};
    }
    SensorChannel channel() const override { return config_.channel; }
    bool isHealthy() const override { return initialized_ && consecutiveTimeouts_ < config_.faultThreshold; }
private:
    IGpio* gpio_;
    UltrasonicConfig config_;
    bool initialized_;
    uint8_t consecutiveTimeouts_;
};

class SequentialAcquisitionScheduler {
public:
    explicit SequentialAcquisitionScheduler(uint32_t quietMs = 15)
        : quietMs_(quietMs), activeIdx_(0), lastStepMs_(0), cycleStartMs_(0), lastCycleMs_(0), started_(false) {
        for (int i = 0; i < kMaxSensorChannels; ++i) {
            sensors_[i] = nullptr;
            channelReady_[i] = true;
            observations_[i] = {static_cast<SensorChannel>(i), 0.0f, 0, false, false, true};
        }
    }
    void setChannelReady(SensorChannel ch, bool ready) {
        uint8_t idx = static_cast<uint8_t>(ch);
        if (idx < kMaxSensorChannels) channelReady_[idx] = ready;
    }
    void resetChannelFilter(SensorChannel ch) {
        uint8_t idx = static_cast<uint8_t>(ch);
        if (idx < kMaxSensorChannels) filters_[idx].reset();
    }
    void attachSensor(ISensor* s) {
        if (!s) return;
        uint8_t idx = static_cast<uint8_t>(s->channel());
        if (idx < kMaxSensorChannels) sensors_[idx] = s;
    }
    bool initAll() {
        bool okAny = false;
        for (int i = 0; i < kMaxSensorChannels; ++i) {
            if (sensors_[i]) {
                bool ok = sensors_[i]->init();
                validators_[i].setInitialized(ok);
                if (ok) okAny = true;
            }
        }
        return okAny;
    }
    bool tick(uint32_t nowMs) {
        for (int i = 0; i < kMaxSensorChannels; ++i) {
            if (sensors_[i]) observations_[i].stale = validators_[i].isStale(nowMs);
        }
        if (started_ && (nowMs - lastStepMs_) < quietMs_) return false;
        int checked = 0;
        while (checked < kMaxSensorChannels && (!sensors_[activeIdx_] || !channelReady_[activeIdx_])) {
            activeIdx_ = (activeIdx_ + 1) % kMaxSensorChannels; checked++;
        }
        if (checked >= kMaxSensorChannels) return false;
        if (!started_) { started_ = true; cycleStartMs_ = nowMs; }
        uint8_t idx = activeIdx_;
        SensorReading v = validators_[idx].validate(sensors_[idx]->read(nowMs));
        const SensorHealth& h = validators_[idx].health();
        observations_[idx].channel = static_cast<SensorChannel>(idx);
        observations_[idx].timestampMs = nowMs;
        observations_[idx].degraded = h.degraded;
        observations_[idx].stale = validators_[idx].isStale(nowMs);
        if (v.valid) { filters_[idx].push(v.distanceMeters); observations_[idx].distanceMeters = filters_[idx].value(); observations_[idx].valid = true; }
        else { observations_[idx].valid = false; }
        lastStepMs_ = nowMs;
        uint8_t next = (activeIdx_ + 1) % kMaxSensorChannels;
        if (next <= activeIdx_) { lastCycleMs_ = nowMs - cycleStartMs_; cycleStartMs_ = nowMs; }
        activeIdx_ = next;
        return true;
    }
    EnvironmentSnapshot snapshot() const {
        return {observations_[0], observations_[1], observations_[2], observations_[3], sensors_[1] != nullptr, sensors_[2] != nullptr, sensors_[3] != nullptr};
    }
    uint32_t lastCycleDurationMs() const { return lastCycleMs_; }
private:
    uint32_t quietMs_;
    ISensor* sensors_[kMaxSensorChannels];
    bool channelReady_[kMaxSensorChannels];
    SensorValidator validators_[kMaxSensorChannels];
    MedianFilter<3> filters_[kMaxSensorChannels];
    FilteredObservation observations_[kMaxSensorChannels];
    uint8_t activeIdx_;
    uint32_t lastStepMs_, cycleStartMs_, lastCycleMs_;
    bool started_;
};

class ServoController {
public:
    explicit ServoController(IPwm* pwm, uint8_t pin = 18)
        : pwm_(pwm), pin_(pin), initialized_(false), angle_(90.0f), lastPulseUs_(0) {}
    bool init() {
        if (!pwm_ || !pwm_->attach(pin_, 50, 16)) return false;
        initialized_ = true;
        return setAngle(90.0f);
    }
    bool setAngle(float deg) {
        if (!initialized_ || !pwm_ || isnan(deg) || isinf(deg) || deg < 0.0f || deg > 180.0f) return false;
        uint32_t pulseUs = 500 + static_cast<uint32_t>((deg / 180.0f) * 1900.0f);
        uint32_t ticks = static_cast<uint32_t>((static_cast<uint64_t>(pulseUs) * pwm_->maxDutyTicks()) / 20000UL);
        pwm_->writeDuty(ticks);
        angle_ = deg; lastPulseUs_ = pulseUs;
        return true;
    }
    bool isInitialized() const { return initialized_; }
    float currentAngleDeg() const { return angle_; }
    uint32_t lastPulseUs() const { return lastPulseUs_; }
private:
    IPwm* pwm_;
    uint8_t pin_;
    bool initialized_;
    float angle_;
    uint32_t lastPulseUs_;
};

// ============================================================================
// 5. LOCAL ENVIRONMENTAL INTELLIGENCE (Phase 3)
// ============================================================================
enum class ObstacleZone : uint8_t { UNKNOWN = 0, IMMEDIATE, NEAR, MID_RANGE, FAR, OUT_OF_RANGE };
enum class ChannelObstacleState : uint8_t { UNKNOWN = 0, NO_OBSTACLE_DETECTED, OBSTACLE_DETECTED, DEGRADED };

struct DirectionalObservation {
    SensorChannel channel; ChannelObstacleState state; ObstacleZone zone;
    float distanceMeters; uint32_t timestampMs; bool valid; bool stale; bool degraded; uint8_t confidence;
};

class ChannelObstacleDetector {
public:
    explicit ChannelObstacleDetector(SensorChannel ch)
        : ch_(ch), state_(ChannelObstacleState::UNKNOWN), zone_(ObstacleZone::UNKNOWN), enterCnt_(0), exitCnt_(0) {}
    DirectionalObservation update(const FilteredObservation& obs) {
        if (obs.degraded) { state_ = ChannelObstacleState::DEGRADED; zone_ = ObstacleZone::UNKNOWN; enterCnt_ = exitCnt_ = 0; return {ch_, state_, zone_, 0, obs.timestampMs, false, obs.stale, true, 0}; }
        if (!obs.valid || obs.stale) { state_ = ChannelObstacleState::UNKNOWN; zone_ = ObstacleZone::UNKNOWN; enterCnt_ = exitCnt_ = 0; return {ch_, state_, zone_, 0, obs.timestampMs, false, obs.stale, false, 0}; }
        float d = obs.distanceMeters;
        bool cand = (state_ == ChannelObstacleState::OBSTACLE_DETECTED) ? (d <= 1.55f) : (d <= 1.45f);
        if (cand) { exitCnt_ = 0; if (enterCnt_ < 255) enterCnt_++; if (enterCnt_ >= 2) state_ = ChannelObstacleState::OBSTACLE_DETECTED; else if (state_ == ChannelObstacleState::UNKNOWN) state_ = ChannelObstacleState::NO_OBSTACLE_DETECTED; }
        else { enterCnt_ = 0; if (state_ == ChannelObstacleState::OBSTACLE_DETECTED) { if (++exitCnt_ >= 3) state_ = ChannelObstacleState::NO_OBSTACLE_DETECTED; } else state_ = ChannelObstacleState::NO_OBSTACLE_DETECTED; }
        if (d <= 0.55f || (zone_ == ObstacleZone::IMMEDIATE && d <= 0.65f)) zone_ = ObstacleZone::IMMEDIATE;
        else if (d <= 1.00f) zone_ = ObstacleZone::NEAR;
        else if (d <= 1.45f || (zone_ == ObstacleZone::MID_RANGE && d <= 1.55f)) zone_ = ObstacleZone::MID_RANGE;
        else zone_ = ObstacleZone::FAR;
        return {ch_, state_, zone_, d, obs.timestampMs, true, false, false, 90};
    }
private:
    SensorChannel ch_; ChannelObstacleState state_; ObstacleZone zone_; uint8_t enterCnt_, exitCnt_;
};

struct WallStatus { SensorChannel channel; WallState state; float baselineM; float currentM; uint8_t confidence; uint32_t timestampMs; };

// Wall tracking tuning. A side surface is eligible to be tracked only when
// it is between 0.30 m and 1.50 m from the sensor.
constexpr float kWallMinDistanceM = 0.30f;
constexpr float kWallDetectionCapM = 1.50f;
constexpr float kWallStableToleranceM = 0.10f;
constexpr uint8_t kWallAcquireSamples = 4;
constexpr uint8_t kWallChangePersistenceSamples = 3;

class WallTracker {
public:
    explicit WallTracker(SensorChannel ch)
        : ch_(ch), state_(WallState::UNKNOWN), baseM_(0), curM_(0),
          previousM_(0), trkCnt_(0), lossCnt_(0), reassessMs_(0) {}

    WallStatus update(const FilteredObservation& obs) {
        if (obs.degraded) {
            state_ = WallState::UNKNOWN;
            trkCnt_ = lossCnt_ = 0;
            havePrevious_ = false;
            return {ch_, state_, baseM_, 0, 0, obs.timestampMs};
        }

        if (!obs.valid || obs.stale) {
            trkCnt_ = 0;
            havePrevious_ = false;
            if (state_ == WallState::WALL_TRACKING || state_ == WallState::WALL_TRANSITION_CANDIDATE) {
                state_ = (++lossCnt_ >= kWallChangePersistenceSamples)
                    ? WallState::WALL_END_CONFIRMED : WallState::WALL_TRANSITION_CANDIDATE;
            } else if (state_ == WallState::WALL_END_CONFIRMED) {
                state_ = WallState::REASSESSING;
                reassessMs_ = obs.timestampMs;
            } else if (state_ == WallState::REASSESSING && (obs.timestampMs - reassessMs_) >= 500) {
                state_ = WallState::UNKNOWN;
            }
            return {ch_, state_, baseM_, 0, 0, obs.timestampMs};
        }

        const float d = obs.distanceMeters;
        curM_ = d;
        const bool wallInRange = (d >= kWallMinDistanceM && d <= kWallDetectionCapM);

        // Outside the configured wall range: do not acquire a wall. If already
        // tracking, require persistent out-of-range samples before declaring a transition.
        if (!wallInRange) {
            trkCnt_ = 0;
            havePrevious_ = false;
            if (state_ == WallState::UNKNOWN) {
                lossCnt_ = 0;
            } else if (state_ == WallState::WALL_TRACKING || state_ == WallState::WALL_TRANSITION_CANDIDATE) {
                state_ = (++lossCnt_ >= kWallChangePersistenceSamples)
                    ? WallState::WALL_END_CONFIRMED : WallState::WALL_TRANSITION_CANDIDATE;
            } else if (state_ == WallState::WALL_END_CONFIRMED) {
                state_ = WallState::REASSESSING;
                reassessMs_ = obs.timestampMs;
            } else if (state_ == WallState::REASSESSING && (obs.timestampMs - reassessMs_) >= 500) {
                state_ = WallState::UNKNOWN;
            }
            return {ch_, state_, baseM_, curM_, static_cast<uint8_t>(state_ == WallState::WALL_TRACKING ? 85 : 40), obs.timestampMs};
        }

        if (state_ == WallState::UNKNOWN || state_ == WallState::REASSESSING) {
            if (state_ == WallState::REASSESSING && (obs.timestampMs - reassessMs_) < 500) {
                previousM_ = d;
                havePrevious_ = true;
                return {ch_, state_, baseM_, curM_, 30, obs.timestampMs};
            }
            state_ = WallState::UNKNOWN;
            if (trkCnt_ < 255) ++trkCnt_;
            if (trkCnt_ >= kWallAcquireSamples) {
                state_ = WallState::WALL_TRACKING;
                baseM_ = d;
                lossCnt_ = 0;
            }
            previousM_ = d;
            havePrevious_ = true;
        } else if (state_ == WallState::WALL_TRACKING) {
            // Signed change: positive means wall is farther away; negative means closer.
            const float delta = havePrevious_ ? (d - previousM_) : 0.0f;
            if (fabsf(d - baseM_) <= kWallStableToleranceM &&
                fabsf(delta) <= kWallStableToleranceM) {
                // Stable wall: slowly adapt the reference to small natural variation.
                baseM_ = 0.9f * baseM_ + 0.1f * d;
                lossCnt_ = 0;
            } else {
                // Persistent increase/decrease is treated as a wall transition candidate.
                // The signed delta is intentionally kept distinct for diagnostics/future
                // classification; this state enum currently represents both directions.
                if (lossCnt_ < 255) ++lossCnt_;
                if (lossCnt_ >= kWallChangePersistenceSamples)
                    state_ = WallState::WALL_TRANSITION_CANDIDATE;
            }
            previousM_ = d;
            havePrevious_ = true;
        } else if (state_ == WallState::WALL_TRANSITION_CANDIDATE) {
            if (fabsf(d - baseM_) <= kWallStableToleranceM) {
                lossCnt_ = 0;
                state_ = WallState::WALL_TRACKING;
                baseM_ = 0.9f * baseM_ + 0.1f * d;
            } else if (++lossCnt_ >= kWallChangePersistenceSamples) {
                state_ = WallState::WALL_END_CONFIRMED;
            }
            previousM_ = d;
            havePrevious_ = true;
        } else if (state_ == WallState::WALL_END_CONFIRMED) {
            state_ = WallState::REASSESSING;
            reassessMs_ = obs.timestampMs;
            trkCnt_ = lossCnt_ = 0;
            havePrevious_ = false;
        }

        return {ch_, state_, baseM_, curM_,
                static_cast<uint8_t>(state_ == WallState::WALL_TRACKING ? 85 : 40), obs.timestampMs};
    }

private:
    SensorChannel ch_;
    WallState state_;
    float baseM_, curM_, previousM_;
    uint8_t trkCnt_, lossCnt_;
    uint32_t reassessMs_;
    bool havePrevious_ = false;
};


// Unified side detector: every LEFT/RIGHT reading follows one if/else chain.
// It reports distance behaviour, not object identity (a human cannot be
// reliably distinguished from a wall using one ultrasonic distance sensor).
struct SideEvaluation {
    DirectionalObservation observation;
    WallStatus wall;
    bool approaching;
};

class UnifiedSideDetector {
public:
    static constexpr float kVeryCloseM = 0.15f;
    static constexpr float kApproachStepM = 0.015f;
    static constexpr uint8_t kApproachConfirmCount = 2;

    explicit UnifiedSideDetector(SensorChannel channel)
        : channel_(channel), state_(ChannelObstacleState::UNKNOWN),
          wallState_(WallState::UNKNOWN), zone_(ObstacleZone::UNKNOWN),
          stableCount_(0), changeCount_(0), obstacleCount_(0), approachCount_(0),
          baselineM_(0.0f), currentM_(0.0f), previousM_(0.0f),
          lastTimestampMs_(0), haveTimestamp_(false), approaching_(false) {}

    SideEvaluation update(const FilteredObservation& obs) {
        const uint32_t ts = obs.timestampMs;
        const bool newSample = !haveTimestamp_ || ts != lastTimestampMs_;
        if (newSample) { lastTimestampMs_ = ts; haveTimestamp_ = true; }

        if (obs.degraded) {
            state_ = ChannelObstacleState::DEGRADED;
            wallState_ = WallState::UNKNOWN;
            stableCount_ = changeCount_ = obstacleCount_ = approachCount_ = 0;
            approaching_ = false;
            return makeResult(ts, false, true, 0);
        }
        else if (!obs.valid || obs.stale) {
            state_ = ChannelObstacleState::UNKNOWN;
            if (wallState_ == WallState::WALL_TRACKING ||
                wallState_ == WallState::WALL_TRANSITION_CANDIDATE) {
                if (newSample && ++changeCount_ >= kWallChangePersistenceSamples)
                    wallState_ = WallState::WALL_END_CONFIRMED;
                else
                    wallState_ = WallState::WALL_TRANSITION_CANDIDATE;
            }
            stableCount_ = obstacleCount_ = approachCount_ = 0;
            approaching_ = false;
            return makeResult(ts, false, false, 0);
        }
        else {
            currentM_ = obs.distanceMeters;

            // ONE unified decision chain for both side sensors:
            if (currentM_ < kVeryCloseM) {
                // Very close object (< 0.15 m): immediate obstacle + beep.
                state_ = ChannelObstacleState::OBSTACLE_DETECTED;
                wallState_ = WallState::UNKNOWN;
                stableCount_ = 0;
                approachCount_ = 0;
                approaching_ = true;
                if (newSample) obstacleCount_ = 2;
                zone_ = ObstacleZone::IMMEDIATE;
            }
            else if (currentM_ <= kWallDetectionCapM) {
                zone_ = currentM_ <= 0.55f ? ObstacleZone::IMMEDIATE :
                        currentM_ <= 1.00f ? ObstacleZone::NEAR :
                        ObstacleZone::MID_RANGE;

                if (newSample) {
                    if (havePrevious_ && currentM_ < (previousM_ - kApproachStepM)) {
                        if (approachCount_ < 255) ++approachCount_;
                        approaching_ = (approachCount_ >= kApproachConfirmCount);
                        stableCount_ = 0;
                        if (changeCount_ < 255) ++changeCount_;
                    } else if (havePrevious_ && currentM_ > (previousM_ + kApproachStepM)) {
                        // Moving away: silent (no approach alert)
                        approachCount_ = 0;
                        approaching_ = false;
                        stableCount_ = 0;
                        if (changeCount_ < 255) ++changeCount_;
                    } else {
                        const float delta = havePrevious_ ? fabsf(currentM_ - previousM_) : 0.0f;
                        const bool stable = havePrevious_ &&
                            fabsf(currentM_ - baselineM_) <= kWallStableToleranceM &&
                            delta <= kWallStableToleranceM;

                        approaching_ = false;
                        if (!havePrevious_) {
                            baselineM_ = currentM_;
                            stableCount_ = 1;
                            changeCount_ = 0;
                        } else if (stable) {
                            if (stableCount_ < 255) ++stableCount_;
                            changeCount_ = 0;
                            approachCount_ = 0;
                            baselineM_ = 0.9f * baselineM_ + 0.1f * currentM_;
                        } else {
                            stableCount_ = 0;
                            if (changeCount_ < 255) ++changeCount_;
                        }
                    }

                    if (stableCount_ >= kWallAcquireSamples) {
                        wallState_ = WallState::WALL_TRACKING;
                    } else if (wallState_ == WallState::WALL_TRACKING &&
                               changeCount_ >= kWallChangePersistenceSamples) {
                        wallState_ = WallState::WALL_TRANSITION_CANDIDATE;
                    } else if (wallState_ == WallState::WALL_TRANSITION_CANDIDATE &&
                               changeCount_ >= (2 * kWallChangePersistenceSamples)) {
                        wallState_ = WallState::WALL_END_CONFIRMED;
                    }
                    previousM_ = currentM_;
                    havePrevious_ = true;
                }

                // Constant wall stays silent; approaching items trigger OBSTACLE_DETECTED.
                state_ = (wallState_ == WallState::WALL_TRACKING && !approaching_)
                    ? ChannelObstacleState::NO_OBSTACLE_DETECTED
                    : (approaching_ ? ChannelObstacleState::OBSTACLE_DETECTED : ChannelObstacleState::NO_OBSTACLE_DETECTED);
            }
            else {
                // Beyond 1.50 m: clear side range; persistent loss ends a tracked wall.
                state_ = ChannelObstacleState::NO_OBSTACLE_DETECTED;
                zone_ = ObstacleZone::OUT_OF_RANGE;
                stableCount_ = approachCount_ = 0;
                approaching_ = false;
                if (newSample && wallState_ == WallState::WALL_TRACKING) {
                    if (++changeCount_ >= kWallChangePersistenceSamples)
                        wallState_ = WallState::WALL_END_CONFIRMED;
                    else
                        wallState_ = WallState::WALL_TRANSITION_CANDIDATE;
                }
                else if (wallState_ == WallState::WALL_END_CONFIRMED) {
                    wallState_ = WallState::REASSESSING;
                }
                else if (wallState_ != WallState::REASSESSING) {
                    wallState_ = WallState::UNKNOWN;
                }
            }
        }
        return makeResult(ts, true, false, 90);
    }

private:
    SideEvaluation makeResult(uint32_t ts, bool valid, bool degraded, uint8_t confidence) const {
        DirectionalObservation observation{channel_, state_, zone_, valid ? currentM_ : 0.0f,
                                            ts, valid, !valid && !degraded, degraded, confidence};
        WallStatus wall{channel_, wallState_, baselineM_, currentM_,
                        static_cast<uint8_t>(wallState_ == WallState::WALL_TRACKING ? 85 : 40), ts};
        return {observation, wall, approaching_};
    }

    SensorChannel channel_;
    ChannelObstacleState state_;
    WallState wallState_;
    ObstacleZone zone_;
    uint8_t stableCount_, changeCount_, obstacleCount_, approachCount_;
    float baselineM_, currentM_, previousM_;
    uint32_t lastTimestampMs_;
    bool haveTimestamp_, havePrevious_ = false, approaching_;
};

// Ground anomaly states are deliberately phrased as POSSIBLE hazards:
// one downward ultrasonic sensor cannot prove that a depression/raised patch exists.
enum class GroundState : uint8_t {
    UNKNOWN = 0, BASELINE_NORMAL, POSSIBLE_DEPRESSION,
    POSSIBLE_RAISED_SURFACE, UNAVAILABLE
};
struct GroundStatus {
    GroundState state;
    float baselineM;
    float currentM;
    float deviationM;
    bool experimental;
    uint32_t timestampMs;
};

// Process each distinct downward-sensor sample exactly once. The decision engine
// is called much faster than the sensor scheduler, so timestamp gating prevents
// the same sample being counted repeatedly as 2-3 confirmations.
class GroundMonitor {
public:
    static constexpr float kDepressionThresholdM = 0.15f; // current distance is >= baseline + 15 cm
    static constexpr float kRaisedThresholdM = 0.10f;     // current distance is <= baseline - 10 cm
    static constexpr uint8_t kConfirmSamples = 3;
    static constexpr uint8_t kNormalResetSamples = 3;
    static constexpr float kBaselineAlpha = 0.02f;        // slow adaptation on normal samples only

    GroundMonitor()
        : state_(GroundState::UNKNOWN), baseM_(0.0f), hasBase_(false),
          anomalyCnt_(0), normalCnt_(0), depressionCnt_(0), raisedCnt_(0),
          lastProcessedTimestamp_(0), haveTimestamp_(false) {}

    GroundStatus update(const FilteredObservation& obs) {
        if (!obs.valid || obs.stale || obs.degraded) {
            // Do not classify missing/invalid echoes as ground anomalies.
            anomalyCnt_ = depressionCnt_ = raisedCnt_ = normalCnt_ = 0;
            state_ = GroundState::UNAVAILABLE;
            return makeStatus(0.0f, obs.timestampMs);
        }

        // A single scheduler sample may be observed by many loop iterations.
        // Only a new timestamp is allowed to advance confirmation counters.
        if (haveTimestamp_ && obs.timestampMs == lastProcessedTimestamp_) {
            return makeStatus(obs.distanceMeters, obs.timestampMs);
        }
        lastProcessedTimestamp_ = obs.timestampMs;
        haveTimestamp_ = true;

        const float d = obs.distanceMeters;
        if (!hasBase_) {
            baseM_ = d;
            hasBase_ = true;
            state_ = GroundState::BASELINE_NORMAL;
            return makeStatus(d, obs.timestampMs);
        }

        const float deviation = d - baseM_;
        if (deviation >= kDepressionThresholdM) {
            depressionCnt_ = (depressionCnt_ < 255) ? depressionCnt_ + 1 : 255;
            raisedCnt_ = 0;
            normalCnt_ = 0;
            anomalyCnt_ = depressionCnt_;
            if (depressionCnt_ >= kConfirmSamples) state_ = GroundState::POSSIBLE_DEPRESSION;
            // Freeze baseline while the surface may be anomalous.
        } else if (deviation <= -kRaisedThresholdM) {
            raisedCnt_ = (raisedCnt_ < 255) ? raisedCnt_ + 1 : 255;
            depressionCnt_ = 0;
            normalCnt_ = 0;
            anomalyCnt_ = raisedCnt_;
            if (raisedCnt_ >= kConfirmSamples) state_ = GroundState::POSSIBLE_RAISED_SURFACE;
            // Freeze baseline while the surface may be anomalous.
        } else {
            depressionCnt_ = raisedCnt_ = anomalyCnt_ = 0;
            normalCnt_ = (normalCnt_ < 255) ? normalCnt_ + 1 : 255;
            if (normalCnt_ >= kNormalResetSamples) {
                state_ = GroundState::BASELINE_NORMAL;
                baseM_ += kBaselineAlpha * (d - baseM_);
            }
        }
        return makeStatus(d, obs.timestampMs);
    }

private:
    GroundStatus makeStatus(float d, uint32_t ts) const {
        return {state_, baseM_, d, hasBase_ ? d - baseM_ : 0.0f, true, ts};
    }
    GroundState state_;
    float baseM_;
    bool hasBase_;
    uint8_t anomalyCnt_, normalCnt_, depressionCnt_, raisedCnt_;
    uint32_t lastProcessedTimestamp_;
    bool haveTimestamp_;
};

// Non-blocking haptic sequencer. One confirmed anomaly transition starts one
// finite pattern; repeated loop evaluations cannot restart it. Pin stays 255
// until the hardware team confirms the motor driver and GPIO wiring.
class GroundHapticController {
public:
    explicit GroundHapticController(IGpio* gpio, uint8_t pin)
        : gpio_(gpio), pin_(pin), running_(false), motorOn_(false),
          pulseIndex_(0), pulseTotal_(0), lastTransitionMs_(0), lastGroundState_(GroundState::UNKNOWN) {}

    bool init() {
#if NAVICANE_ENABLE_ACTUATORS
        if (!gpio_ || pin_ == 255) return false;
        gpio_->setMode(pin_, IGpio::Mode::OUTPUT_PIN);
        gpio_->write(pin_, false);
        return true;
#else
        return false; // actuator output intentionally disabled until wiring is verified
#endif
    }

    void update(const GroundStatus& ground, uint32_t nowMs) {
        // Stop output immediately if ground data becomes unavailable.
        if (ground.state == GroundState::UNAVAILABLE || ground.state == GroundState::UNKNOWN) {
            stop();
            lastGroundState_ = ground.state;
            return;
        }

        // Trigger only on a transition into a confirmed anomaly, not on every loop.
        if (!running_ && ground.state != lastGroundState_) {
            if (ground.state == GroundState::POSSIBLE_DEPRESSION) start(2, nowMs);
            else if (ground.state == GroundState::POSSIBLE_RAISED_SURFACE) start(3, nowMs);
        }
        lastGroundState_ = ground.state;
        tick(nowMs);
    }

    void stop() {
        writeMotor(false);
        running_ = false;
        motorOn_ = false;
        pulseIndex_ = pulseTotal_ = 0;
    }

private:
    void writeMotor(bool on) {
#if NAVICANE_ENABLE_ACTUATORS
        if (gpio_ && pin_ != 255) gpio_->write(pin_, on);
#else
        (void)on;
#endif
        motorOn_ = on;
    }
    void start(uint8_t pulses, uint32_t nowMs) {
#if NAVICANE_ENABLE_ACTUATORS
        if (!gpio_ || pin_ == 255) return;
        pulseTotal_ = pulses;
        pulseIndex_ = 0;
        running_ = true;
        writeMotor(true);
        lastTransitionMs_ = nowMs;
#else
        (void)pulses; (void)nowMs;
#endif
    }
    void tick(uint32_t nowMs) {
        if (!running_) return;
        const uint32_t duration = motorOn_ ? 150UL : 150UL;
        if ((uint32_t)(nowMs - lastTransitionMs_) < duration) return;
        lastTransitionMs_ = nowMs;
        if (motorOn_) {
            writeMotor(false);
            pulseIndex_++;
            if (pulseIndex_ >= pulseTotal_) running_ = false;
        } else {
            writeMotor(true);
        }
    }
    IGpio* gpio_;
    uint8_t pin_;
    bool running_, motorOn_;
    uint8_t pulseIndex_, pulseTotal_;
    uint32_t lastTransitionMs_;
    GroundState lastGroundState_;
};

enum class EnvironmentState : uint8_t {
    INITIALIZING = 0, NORMAL_OBSERVATION, OBSTACLE_PRESENT, MULTIPLE_OBSTACLES,
    WALL_TRACKING, POSSIBLE_WALL_END, REASSESSING, SENSOR_DEGRADED, ENVIRONMENT_UNKNOWN
};

struct EnvironmentDecision {
    EnvironmentState state;
    DirectionalObservation front, left, right;
    WallStatus leftWall, rightWall;
    GroundStatus ground;
    bool leftApproaching;
    bool rightApproaching;
    uint32_t timestampMs;
    uint32_t sequence;
    uint8_t qualityScore;
};

class EnvironmentDecisionEngine {
public:
    EnvironmentDecisionEngine()
        : frontDet_(SensorChannel::FRONT),
          leftSide_(SensorChannel::LEFT), rightSide_(SensorChannel::RIGHT),
          state_(EnvironmentState::INITIALIZING), seq_(0) {}

    EnvironmentDecision evaluate(const EnvironmentSnapshot& snap, uint32_t nowMs) {
        seq_++;
        DirectionalObservation f = frontDet_.update(snap.front);
        SideEvaluation left = snap.hasLeftSensor
            ? leftSide_.update(snap.left)
            : SideEvaluation{
                DirectionalObservation{SensorChannel::LEFT, ChannelObstacleState::UNKNOWN,
                    ObstacleZone::UNKNOWN, 0, nowMs, false, false, false, 0},
                WallStatus{SensorChannel::LEFT, WallState::UNKNOWN, 0, 0, 0, nowMs}, false};
        SideEvaluation right = snap.hasRightSensor
            ? rightSide_.update(snap.right)
            : SideEvaluation{
                DirectionalObservation{SensorChannel::RIGHT, ChannelObstacleState::UNKNOWN,
                    ObstacleZone::UNKNOWN, 0, nowMs, false, false, false, 0},
                WallStatus{SensorChannel::RIGHT, WallState::UNKNOWN, 0, 0, 0, nowMs}, false};
        GroundStatus g = snap.hasDownwardSensor ? groundMon_.update(snap.downward)
            : GroundStatus{GroundState::UNAVAILABLE, 0, 0, 0, true, nowMs};

        const DirectionalObservation& l = left.observation;
        const DirectionalObservation& r = right.observation;
        const WallStatus& lw = left.wall;
        const WallStatus& rw = right.wall;
        uint8_t obsCnt = (f.state == ChannelObstacleState::OBSTACLE_DETECTED ? 1 : 0) +
                         (l.state == ChannelObstacleState::OBSTACLE_DETECTED ? 1 : 0) +
                         (r.state == ChannelObstacleState::OBSTACLE_DETECTED ? 1 : 0);

        if (f.degraded || l.degraded || r.degraded)
            state_ = EnvironmentState::SENSOR_DEGRADED;
        else if (obsCnt >= 2)
            state_ = EnvironmentState::MULTIPLE_OBSTACLES;
        else if (obsCnt == 1)
            state_ = EnvironmentState::OBSTACLE_PRESENT;
        else if (lw.state == WallState::REASSESSING || rw.state == WallState::REASSESSING)
            state_ = EnvironmentState::REASSESSING;
        else if (lw.state == WallState::WALL_TRANSITION_CANDIDATE ||
                 rw.state == WallState::WALL_TRANSITION_CANDIDATE ||
                 lw.state == WallState::WALL_END_CONFIRMED ||
                 rw.state == WallState::WALL_END_CONFIRMED)
            state_ = EnvironmentState::POSSIBLE_WALL_END;
        else if (lw.state == WallState::WALL_TRACKING || rw.state == WallState::WALL_TRACKING)
            state_ = EnvironmentState::WALL_TRACKING;
        else if (f.state == ChannelObstacleState::NO_OBSTACLE_DETECTED)
            state_ = EnvironmentState::NORMAL_OBSERVATION;
        else
            state_ = EnvironmentState::ENVIRONMENT_UNKNOWN;

        uint8_t qScore = f.degraded ? 10 : (f.valid ? 90 : 30);
        return {state_, f, l, r, lw, rw, g, left.approaching, right.approaching, nowMs, seq_, qScore};
    }

private:
    ChannelObstacleDetector frontDet_;
    UnifiedSideDetector leftSide_, rightSide_;
    GroundMonitor groundMon_;
    EnvironmentState state_;
    uint32_t seq_;
};

// ============================================================================
// 6. ALERTS, MULTIMODAL FEEDBACK & PHYSICAL BUTTONS (Phase 4)
// ============================================================================
enum class AlertCategory : uint8_t { NORMAL = 0, SYSTEM_INITIALIZING, INFORMATION, CAUTION, WARNING, CRITICAL, SENSOR_DEGRADED, SENSOR_UNAVAILABLE, EMERGENCY };
enum class AlertPriority : uint8_t { EMERGENCY = 1, CRITICAL = 2, WARNING = 3, CAUTION = 4, INFORMATION = 5, NORMAL = 6 };
enum class AlertSource : uint8_t { ENVIRONMENT_ENGINE = 0, FRONT, LEFT, RIGHT, DOWNWARD, WALL_TRACKER, PHYSICAL_SOS_BUTTON, ASSISTANT_BUTTON, SYSTEM_DIAGNOSTICS };
enum class AlertLifecycle : uint8_t { IDLE = 0, PENDING, ACTIVE, PREEMPTED, ACKNOWLEDGED, CLEARED, EXPIRED, FAULT };

struct AlertRecord {
    uint32_t alertId; AlertCategory category; AlertPriority priority; AlertSource source;
    AlertLifecycle lifecycle; uint32_t createdAtMs; uint32_t updatedAtMs; uint32_t sequence;
};

class AlertManager {
public:
    AlertManager() : active_{0, AlertCategory::NORMAL, AlertPriority::NORMAL, AlertSource::SYSTEM_DIAGNOSTICS, AlertLifecycle::IDLE, 0, 0, 0}, emergency_(false), nextId_(1), seq_(0) {}
    AlertRecord triggerEmergency(uint32_t nowMs) {
        if (emergency_) { active_.updatedAtMs = nowMs; return active_; }
        emergency_ = true;
        active_ = {nextId_++, AlertCategory::EMERGENCY, AlertPriority::EMERGENCY, AlertSource::PHYSICAL_SOS_BUTTON, AlertLifecycle::ACTIVE, nowMs, nowMs, ++seq_};
        return active_;
    }
    void clearEmergency(uint32_t nowMs) {
        emergency_ = false;
        active_ = {0, AlertCategory::NORMAL, AlertPriority::NORMAL, AlertSource::ENVIRONMENT_ENGINE, AlertLifecycle::IDLE, nowMs, nowMs, ++seq_};
    }
    AlertRecord updateFromEnvironment(const EnvironmentDecision& dec, uint32_t nowMs) {
        if (emergency_) return active_;
        AlertCategory cat = AlertCategory::NORMAL; AlertPriority prio = AlertPriority::NORMAL; AlertSource src = AlertSource::ENVIRONMENT_ENGINE;
        if (dec.state == EnvironmentState::SENSOR_DEGRADED) { cat = AlertCategory::SENSOR_DEGRADED; prio = AlertPriority::CAUTION; src = AlertSource::FRONT; }
        else if (dec.state == EnvironmentState::MULTIPLE_OBSTACLES || (dec.front.state == ChannelObstacleState::OBSTACLE_DETECTED && dec.front.zone == ObstacleZone::IMMEDIATE)) {
            cat = AlertCategory::CRITICAL; prio = AlertPriority::CRITICAL; src = AlertSource::FRONT;
        } else if (dec.state == EnvironmentState::OBSTACLE_PRESENT) { cat = AlertCategory::WARNING; prio = AlertPriority::WARNING; src = AlertSource::FRONT; }
        else if (dec.state == EnvironmentState::POSSIBLE_WALL_END || dec.state == EnvironmentState::REASSESSING) { cat = AlertCategory::INFORMATION; prio = AlertPriority::INFORMATION; src = AlertSource::WALL_TRACKER; }
        else if (dec.state == EnvironmentState::ENVIRONMENT_UNKNOWN) { cat = AlertCategory::SENSOR_UNAVAILABLE; prio = AlertPriority::CAUTION; }
        if (cat == AlertCategory::NORMAL) { active_ = {0, AlertCategory::NORMAL, AlertPriority::NORMAL, AlertSource::ENVIRONMENT_ENGINE, AlertLifecycle::IDLE, nowMs, nowMs, ++seq_}; return active_; }
        if (active_.category == cat && active_.lifecycle == AlertLifecycle::ACTIVE) { active_.updatedAtMs = nowMs; return active_; }
        active_ = {nextId_++, cat, prio, src, AlertLifecycle::ACTIVE, nowMs, nowMs, ++seq_};
        return active_;
    }
    const AlertRecord& activeAlert() const { return active_; }
private:
    AlertRecord active_; bool emergency_; uint32_t nextId_, seq_;
};

class LedController {
public:
    LedController(IGpio* gpio = nullptr, uint8_t pin = 255) : gpio_(gpio), pin_(pin), avail_(false), isOn_(false), lastMs_(0), periodMs_(0) {}
    bool init() {
        if (!gpio_ || pin_ == 255) return false;
        gpio_->setMode(pin_, IGpio::Mode::OUTPUT_PIN); gpio_->write(pin_, false); avail_ = true; return true;
    }
    void setCategory(AlertCategory cat, uint32_t nowMs) {
        periodMs_ = (cat == AlertCategory::EMERGENCY) ? 100 : (cat == AlertCategory::CRITICAL ? 200 : (cat == AlertCategory::WARNING ? 400 : 0));
        isOn_ = (cat != AlertCategory::NORMAL); lastMs_ = nowMs;
        if (avail_) gpio_->write(pin_, isOn_);
    }
    void update(uint32_t nowMs) {
        if (!avail_ || periodMs_ == 0) return;
        if ((nowMs - lastMs_) >= periodMs_) { lastMs_ = nowMs; isOn_ = !isOn_; gpio_->write(pin_, isOn_); }
    }
    bool isAvailable() const { return avail_; }
private:
    IGpio* gpio_; uint8_t pin_; bool avail_, isOn_; uint32_t lastMs_; uint16_t periodMs_;
};

class DebouncedButton : public IButton {
public:
    DebouncedButton(IGpio* gpio, ButtonId id, uint8_t pin)
        : gpio_(gpio), id_(id), pin_(pin), init_(false), stable_(false), rawLast_(false), lastChg_(0), pressStart_(0), firedLong_(false) {}
    bool init() override {
        if (!gpio_ || pin_ == 255) return false;
        gpio_->setMode(pin_, IGpio::Mode::INPUT_PIN); init_ = true; return true;
    }
    ButtonEvent poll(uint32_t nowMs) override {
        if (!init_ || !gpio_) return ButtonEvent::NONE;
        bool rawPressed = !gpio_->read(pin_); // Active-Low
        if (rawPressed != rawLast_) { rawLast_ = rawPressed; lastChg_ = nowMs; }
        if ((nowMs - lastChg_) >= 40) {
            if (rawPressed != stable_) {
                stable_ = rawPressed;
                if (stable_) { pressStart_ = nowMs; firedLong_ = false; }
                else return firedLong_ ? ButtonEvent::RELEASED : ButtonEvent::SHORT_PRESS;
            }
        }
        if (stable_ && !firedLong_ && (nowMs - pressStart_) >= 1500) { firedLong_ = true; return ButtonEvent::LONG_PRESS; }
        return ButtonEvent::NONE;
    }
    bool isPressed() const override { return stable_; }
    ButtonId id() const override { return id_; }
private:
    IGpio* gpio_; ButtonId id_; uint8_t pin_; bool init_, stable_, rawLast_; uint32_t lastChg_, pressStart_; bool firedLong_;
};

// ============================================================================
// 7. BLE TELEMETRY PROTOCOL (Phase 2C + 3 + 4, UUIDs FE60-FE65)
// ============================================================================
constexpr uint8_t kBleProtocolVersion = 1;
constexpr size_t kMaxBlePayloadBytes = 256;
constexpr const char* kBleServiceUuid          = "0000FE60-6E61-7669-6361-6E6500000000";
constexpr const char* kCharSensorTelemetryUuid = "0000FE61-6E61-7669-6361-6E6500000000";
constexpr const char* kCharDeviceControlUuid   = "0000FE62-6E61-7669-6361-6E6500000000";
constexpr const char* kCharDeviceStatusUuid    = "0000FE63-6E61-7669-6361-6E6500000000";
constexpr const char* kCharSosEventUuid        = "0000FE64-6E61-7669-6361-6E6500000000";
constexpr const char* kCharButtonEventUuid     = "0000FE65-6E61-7669-6361-6E6500000000";

class TelemetryEncoder {
public:
    static bool encodeSensorTelemetry(const EnvironmentSnapshot& snap, uint32_t seq, uint32_t ts, char* out, size_t maxLen, size_t* outLen) {
        char f[56], l[56], r[56], d[56];
        if (!fmtObs("F", snap.front, f, sizeof(f)) || !fmtObs("L", snap.left, l, sizeof(l)) ||
            !fmtObs("R", snap.right, r, sizeof(r)) || !fmtObs("D", snap.downward, d, sizeof(d))) return false;
        int n = snprintf(out, maxLen, "{\"v\":%u,\"type\":\"SENSOR_TELEMETRY\",\"seq\":%lu,\"ts\":%lu,\"s\":[%s,%s,%s,%s]}",
                         kBleProtocolVersion, static_cast<unsigned long>(seq), static_cast<unsigned long>(ts), f, l, r, d);
        if (n < 0 || static_cast<size_t>(n) >= maxLen) return false;
        if (outLen) *outLen = static_cast<size_t>(n);
        return true;
    }

    static bool encodeEnvironmentState(const EnvironmentDecision& dec, char* out, size_t maxLen, size_t* outLen) {
        int n = snprintf(out, maxLen,
                         "{\"v\":%u,\"type\":\"ENVIRONMENT_STATE\",\"seq\":%lu,\"ts\":%lu,\"state\":\"%s\",\"q\":%u,\"lw\":\"%s\",\"rw\":\"%s\"}",
                         kBleProtocolVersion, static_cast<unsigned long>(dec.sequence), static_cast<unsigned long>(dec.timestampMs),
                         envName(dec.state), dec.qualityScore, wallName(dec.leftWall.state), wallName(dec.rightWall.state));
        if (n < 0 || static_cast<size_t>(n) >= maxLen) return false;
        if (outLen) *outLen = static_cast<size_t>(n);
        return true;
    }

    static bool encodeFallAck(uint32_t seq, uint32_t ts, const char* cmd, const char* eventId,
                              char* out, size_t maxLen, size_t* outLen) {
        int n = snprintf(out, maxLen,
                         "{\"v\":1,\"type\":\"BUTTON_EVENT\",\"event\":\"FALL_ACK\",\"cmd\":\"%s\",\"eventId\":\"%s\",\"seq\":%lu,\"ts\":%lu}",
                         cmd ? cmd : "", eventId ? eventId : "",
                         static_cast<unsigned long>(seq), static_cast<unsigned long>(ts));
        if (n < 0 || static_cast<size_t>(n) >= maxLen) return false;
        if (outLen) *outLen = static_cast<size_t>(n);
        return true;
    }

    static bool encodeSosEvent(uint32_t seq, uint32_t ts, char* out, size_t maxLen, size_t* outLen,
                               const char* source = "PHYSICAL_SOS") {
        int n = snprintf(out, maxLen,
                         "{\"v\":%u,\"type\":\"SOS_EVENT\",\"seq\":%lu,\"ts\":%lu,\"src\":\"%s\",\"eventId\":\"esp32-sos-%lu\"}",
                         kBleProtocolVersion, static_cast<unsigned long>(seq), static_cast<unsigned long>(ts),
                         source ? source : "PHYSICAL_SOS", static_cast<unsigned long>(seq));
        if (n < 0 || static_cast<size_t>(n) >= maxLen) return false;
        if (outLen) *outLen = static_cast<size_t>(n);
        return true;
    }

    static bool encodeFallConfirmationRequired(uint32_t seq, uint32_t ts, const char* eventId,
                                               uint16_t timeoutSec, char* out, size_t maxLen, size_t* outLen) {
        int n = snprintf(out, maxLen,
                         "{\"v\":%u,\"type\":\"FALL_CONFIRMATION_REQUIRED\",\"seq\":%lu,\"ts\":%lu,\"eventId\":\"%s\",\"timeoutSec\":%u}",
                         kBleProtocolVersion, static_cast<unsigned long>(seq), static_cast<unsigned long>(ts),
                         eventId ? eventId : "fall-0", static_cast<unsigned>(timeoutSec));
        if (n < 0 || static_cast<size_t>(n) >= maxLen) return false;
        if (outLen) *outLen = static_cast<size_t>(n);
        return true;
    }

    static bool encodeAlertEvent(uint32_t seq, uint32_t ts, const char* eventId,
                                 const char* eventType, const char* direction, const char* severity,
                                 bool valid, uint8_t confidence, char* out, size_t maxLen, size_t* outLen) {
        int n = snprintf(out, maxLen,
                         "{\"v\":%u,\"type\":\"ALERT_EVENT\",\"seq\":%lu,\"ts\":%lu,\"eventId\":\"%s\",\"event\":\"%s\",\"dir\":\"%s\",\"sev\":\"%s\",\"valid\":%s,\"conf\":%u}",
                         kBleProtocolVersion, static_cast<unsigned long>(seq), static_cast<unsigned long>(ts),
                         eventId ? eventId : "evt-0",
                         eventType ? eventType : "UNKNOWN",
                         direction ? direction : "NONE",
                         severity ? severity : "INFO",
                         valid ? "true" : "false",
                         static_cast<unsigned>(confidence));
        if (n < 0 || static_cast<size_t>(n) >= maxLen) return false;
        if (outLen) *outLen = static_cast<size_t>(n);
        return true;
    }

private:
    static const char* envName(EnvironmentState st) {
        switch (st) {
            case EnvironmentState::NORMAL_OBSERVATION: return "NORMAL_OBSERVATION";
            case EnvironmentState::OBSTACLE_PRESENT: return "OBSTACLE_PRESENT";
            case EnvironmentState::MULTIPLE_OBSTACLES: return "MULTIPLE_OBSTACLES";
            case EnvironmentState::WALL_TRACKING: return "WALL_TRACKING";
            case EnvironmentState::POSSIBLE_WALL_END: return "POSSIBLE_WALL_END";
            case EnvironmentState::REASSESSING: return "REASSESSING";
            case EnvironmentState::SENSOR_DEGRADED: return "SENSOR_DEGRADED";
            default: return "ENVIRONMENT_UNKNOWN";
        }
    }
    static const char* wallName(WallState st) {
        switch (st) {
            case WallState::WALL_TRACKING: return "TRACKING";
            case WallState::WALL_TRANSITION_CANDIDATE: return "POSSIBLE_END";
            case WallState::WALL_END_CONFIRMED: return "END_CONFIRMED";
            case WallState::REASSESSING: return "REASSESSING";
            default: return "UNKNOWN";
        }
    }
    static bool fmtObs(const char* id, const FilteredObservation& o, char* b, size_t len) {
        int n = (o.valid && !o.stale)
            ? snprintf(b, len, "{\"id\":\"%s\",\"cm\":%d,\"q\":\"OK\",\"h\":\"%s\",\"t\":%lu}", id, static_cast<int>(o.distanceMeters * 100.0f + 0.5f), o.degraded ? "DEG" : "OK", static_cast<unsigned long>(o.timestampMs))
            : snprintf(b, len, "{\"id\":\"%s\",\"cm\":null,\"q\":\"%s\",\"h\":\"%s\",\"t\":%lu}", id, o.degraded ? "FLT" : (o.stale ? "TO" : "OOR"), o.degraded ? "DEG" : "OK", static_cast<unsigned long>(o.timestampMs));
        return n > 0 && static_cast<size_t>(n) < len;
    }
};

// ============================================================================
// 8. ESP32 BLE GATT SERVICE (Core 4.x & Core 2.x/3.x Compatible)
// ============================================================================
enum class FallCommand : uint8_t { NONE = 0, FALL_OK, FALL_SOS, RESET_NORMAL };

struct FallCommandPacket {
    FallCommand cmd;
    char eventId[32];
};

class NavicaneBleService {
public:
    NavicaneBleService() : connected_(false), init_(false), seq_(0), lastTelMs_(0), lastEnvMs_(0), lastStatMs_(0),
                           pendingCmd_{FallCommand::NONE, {0}}, hasPendingCmd_(false),
                           pendingSosSrc_{0}, hasPendingSos_(false) {}

    bool init(const char* name = "Navicane-Cane") {
#if NAVICANE_BLE_V4
        BTStatus st = BLE.begin(name);
        if (!st) { Serial.printf("[BLE] begin failed: %s\n", st.toString()); return false; }
        BLE.setMTU(247);
        server_ = BLE.createServer();
        if (!server_) { Serial.println("[BLE] createServer failed"); return false; }
        server_.onConnect([this](BLEServer&, const BLEConnInfo&) { connected_ = true; Serial.println("[BLE] Central connected"); });
        server_.onDisconnect([this](BLEServer&, const BLEConnInfo&, unsigned char) { connected_ = false; Serial.println("[BLE] Central disconnected"); BLE.startAdvertising(); });
        server_.advertiseOnDisconnect(true);
        BLEService svc = server_.createService(BLEUUID(kBleServiceUuid), 24);
        if (!svc) { Serial.println("[BLE] createService FE60 failed"); return false; }
        const BLEProperty kRN = BLEProperty::Read | BLEProperty::Notify;
        const BLEProperty kW  = BLEProperty::Write | BLEProperty::WriteNR;
        const BLEPermission kPR = BLEPermission::ReadOpen;
        const BLEPermission kPW = BLEPermission::WriteOpen;
        charTel_ = svc.createCharacteristic(kCharSensorTelemetryUuid, kRN, kPR);
        charCtrl_ = svc.createCharacteristic(kCharDeviceControlUuid, kW, kPW);
        charStat_ = svc.createCharacteristic(kCharDeviceStatusUuid, kRN, kPR);
        charSos_ = svc.createCharacteristic(kCharSosEventUuid, kRN, kPR);
        charBtn_ = svc.createCharacteristic(kCharButtonEventUuid, kRN, kPR);
        if (!charTel_ || !charCtrl_ || !charStat_ || !charSos_ || !charBtn_) {
            Serial.println("[BLE] createCharacteristic failed");
            return false;
        }
        charCtrl_.onWrite([this](BLECharacteristic& chr, const BLEConnInfo&) {
            String val = chr.getStringValue();
            handleControlWrite(val.c_str());
        });
        st = server_.start();
        if (!st) { Serial.printf("[BLE] server_.start() failed: %s\n", st.toString()); return false; }
        BLEAdvertising adv = BLE.getAdvertising();
        adv.addServiceUUID(BLEUUID(kBleServiceUuid));
        adv.setScanResponse(true);
        st = adv.start();
        if (!st) { Serial.printf("[BLE] adv.start() failed: %s\n", st.toString()); return false; }
        Serial.println("[BLE] GATT server started (FE60-FE65) and advertising");
#else
        BLEDevice::init(name);
        BLEDevice::setMTU(247);
        server_ = BLEDevice::createServer();
        class ServerCb : public BLEServerCallbacks {
        public:
            explicit ServerCb(bool* flag) : flag_(flag) {}
            void onConnect(BLEServer*) override { *flag_ = true; }
            void onDisconnect(BLEServer*) override { *flag_ = false; BLEDevice::startAdvertising(); }
        private:
            bool* flag_;
        };
        server_->setCallbacks(new ServerCb(&connected_));
        BLEService* svc = server_->createService(BLEUUID(kBleServiceUuid), 24);
        charTel_ = svc->createCharacteristic(kCharSensorTelemetryUuid, BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
        charTel_->addDescriptor(new BLE2902());
        charCtrl_ = svc->createCharacteristic(kCharDeviceControlUuid, BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
        class CtrlCb : public BLECharacteristicCallbacks {
        public:
            explicit CtrlCb(NavicaneBleService* owner) : owner_(owner) {}
            void onWrite(BLECharacteristic* pChar) override {
                if (pChar && owner_) owner_->handleControlWrite(pChar->getValue().c_str());
            }
        private:
            NavicaneBleService* owner_;
        };
        charCtrl_->setCallbacks(new CtrlCb(this));
        charStat_ = svc->createCharacteristic(kCharDeviceStatusUuid, BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
        charStat_->addDescriptor(new BLE2902());
        charSos_ = svc->createCharacteristic(kCharSosEventUuid, BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
        charSos_->addDescriptor(new BLE2902());
        charBtn_ = svc->createCharacteristic(kCharButtonEventUuid, BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
        charBtn_->addDescriptor(new BLE2902());
        svc->start();
        BLEAdvertising* adv = BLEDevice::getAdvertising();
        adv->addServiceUUID(kBleServiceUuid);
        adv->setScanResponse(true);
        BLEDevice::startAdvertising();
#endif
        init_ = true;
        return true;
    }

    bool consumeFallCommand(FallCommandPacket& out) {
        if (!hasPendingCmd_) return false;
        out = pendingCmd_;
        hasPendingCmd_ = false;
        pendingCmd_.cmd = FallCommand::NONE;
        pendingCmd_.eventId[0] = '\0';
        return true;
    }

    bool isConnected() const { return connected_; }

    void publishTelemetry(const EnvironmentSnapshot& snap, uint32_t nowMs) {
        if (!init_ || !connected_ || (nowMs - lastTelMs_) < 150) return;
        lastTelMs_ = nowMs;
        char buf[kMaxBlePayloadBytes]; size_t len = 0;
        if (TelemetryEncoder::encodeSensorTelemetry(snap, ++seq_, nowMs, buf, sizeof(buf), &len)) notifyChar(charTel_, buf, len);
    }

    void publishEnvironment(const EnvironmentDecision& dec, uint32_t nowMs) {
        if (!init_ || !connected_ || (nowMs - lastEnvMs_) < 200) return;
        lastEnvMs_ = nowMs;
        char buf[kMaxBlePayloadBytes]; size_t len = 0;
        if (TelemetryEncoder::encodeEnvironmentState(dec, buf, sizeof(buf), &len)) notifyChar(charTel_, buf, len);
    }

    void publishDeviceStatus(const EnvironmentSnapshot& snap, const char* fwVer, bool mpuOk,
                             float tiltDeg, float gxDps, float gyDps, float gzDps,
                             uint8_t fallState, uint32_t nowMs) {
        if (!init_ || !connected_ || (nowMs - lastStatMs_) < 250) return;
        lastStatMs_ = nowMs;
        uint8_t okCnt = (snap.front.valid ? 1 : 0) + (snap.left.valid ? 1 : 0) +
                        (snap.right.valid ? 1 : 0) + (snap.downward.valid ? 1 : 0);
        uint8_t degCnt = (snap.front.degraded ? 1 : 0) + (snap.left.degraded ? 1 : 0) +
                         (snap.right.degraded ? 1 : 0) + (snap.downward.degraded ? 1 : 0);
        char buf[kMaxBlePayloadBytes];
        int n = snprintf(buf, sizeof(buf),
                         "{\"v\":%u,\"type\":\"DEVICE_STATUS\",\"seq\":%lu,\"ts\":%lu,\"ok\":%u,\"deg\":%u,\"fw\":\"%s\",\"mpu\":%s,\"tilt\":%.1f,\"gx\":%.1f,\"gy\":%.1f,\"gz\":%.1f,\"fall\":%u}",
                         kBleProtocolVersion, static_cast<unsigned long>(++seq_), static_cast<unsigned long>(nowMs),
                         okCnt, degCnt, fwVer ? fwVer : "0.5.0-arduino",
                         mpuOk ? "true" : "false", tiltDeg, gxDps, gyDps, gzDps, static_cast<unsigned>(fallState));
        if (n > 0 && static_cast<size_t>(n) < sizeof(buf)) {
            notifyChar(charStat_, buf, static_cast<size_t>(n));
        }
    }

    bool publishSos(uint32_t nowMs, const char* source = "PHYSICAL_SOS") {
        if (!init_) return false;
        if (!connected_) {
            // Preserve pending SOS until BLE reconnects (no silent discard, no duplicate).
            strncpy(pendingSosSrc_, source ? source : "PHYSICAL_SOS", sizeof(pendingSosSrc_) - 1);
            pendingSosSrc_[sizeof(pendingSosSrc_) - 1] = '\0';
            hasPendingSos_ = true;
            return false;
        }
        char buf[kMaxBlePayloadBytes]; size_t len = 0;
        if (TelemetryEncoder::encodeSosEvent(++seq_, nowMs, buf, sizeof(buf), &len, source)) {
            notifyChar(charSos_, buf, len);
            hasPendingSos_ = false;
            return true;
        }
        return false;
    }

    void flushPendingSos(uint32_t nowMs) {
        if (hasPendingSos_ && connected_) {
            publishSos(nowMs, pendingSosSrc_);
        }
    }

    void clearPendingSos() {
        hasPendingSos_ = false;
        pendingSosSrc_[0] = '\0';
    }

    bool publishFallConfirmationRequired(const char* eventId, uint16_t timeoutSec, uint32_t nowMs) {
        if (!init_ || !connected_) return false;
        char buf[kMaxBlePayloadBytes]; size_t len = 0;
        if (TelemetryEncoder::encodeFallConfirmationRequired(++seq_, nowMs, eventId, timeoutSec, buf, sizeof(buf), &len)) {
            notifyChar(charBtn_, buf, len);
            return true;
        }
        return false;
    }

    bool publishFallAck(const char* cmd, const char* eventId, uint32_t nowMs) {
        if (!init_ || !connected_) return false;
        char buf[kMaxBlePayloadBytes]; size_t len = 0;
        if (TelemetryEncoder::encodeFallAck(++seq_, nowMs, cmd, eventId, buf, sizeof(buf), &len)) {
            notifyChar(charBtn_, buf, len);
            return true;
        }
        return false;
    }

    bool publishAlertEvent(const char* eventId, const char* eventType, const char* direction,
                           const char* severity, bool valid, uint8_t confidence, uint32_t nowMs) {
        if (!init_ || !connected_) return false;
        char buf[kMaxBlePayloadBytes]; size_t len = 0;
        if (TelemetryEncoder::encodeAlertEvent(++seq_, nowMs, eventId, eventType, direction,
                                               severity, valid, confidence, buf, sizeof(buf), &len)) {
            notifyChar(charBtn_, buf, len);
            return true;
        }
        return false;
    }

private:
    void handleControlWrite(const char* raw) {
        if (!raw) return;
        if (strstr(raw, "\"RESET_NORMAL\"") != nullptr) {
            pendingCmd_.cmd = FallCommand::RESET_NORMAL;
            pendingCmd_.eventId[0] = '\0';
            hasPendingCmd_ = true;
            return;
        }
        FallCommand parsedCmd = FallCommand::NONE;
        if (strstr(raw, "\"FALL_OK\"") != nullptr) parsedCmd = FallCommand::FALL_OK;
        else if (strstr(raw, "\"FALL_SOS\"") != nullptr) parsedCmd = FallCommand::FALL_SOS;
        else return;

        // Require matching eventId field in JSON payload
        const char* key = strstr(raw, "\"eventId\"");
        if (!key) return;
        const char* colon = strchr(key + 9, ':');
        if (!colon) return;
        const char* q1 = strchr(colon, '"');
        if (!q1) return;
        const char* q2 = strchr(q1 + 1, '"');
        if (!q2 || q2 <= q1 + 1) return;
        size_t idLen = static_cast<size_t>(q2 - (q1 + 1));
        if (idLen >= sizeof(pendingCmd_.eventId)) return;

        memcpy(pendingCmd_.eventId, q1 + 1, idLen);
        pendingCmd_.eventId[idLen] = '\0';
        pendingCmd_.cmd = parsedCmd;
        hasPendingCmd_ = true;
    }
#if NAVICANE_BLE_V4
    void notifyChar(BLECharacteristic& ch, const char* buf, size_t len) {
        ch.setValue(reinterpret_cast<const uint8_t*>(buf), len); ch.notify();
    }
    BLEServer server_;
    BLECharacteristic charTel_, charCtrl_, charStat_, charSos_, charBtn_;
#else
    void notifyChar(BLECharacteristic* ch, const char* buf, size_t len) {
        if (!ch) return;
        ch->setValue(reinterpret_cast<uint8_t*>(const_cast<char*>(buf)), len); ch->notify();
    }
    BLEServer* server_ = nullptr;
    BLECharacteristic *charTel_ = nullptr, *charCtrl_ = nullptr, *charStat_ = nullptr, *charSos_ = nullptr, *charBtn_ = nullptr;
#endif
    bool connected_, init_;
    uint32_t seq_, lastTelMs_, lastEnvMs_, lastStatMs_;
    FallCommandPacket pendingCmd_;
    volatile bool hasPendingCmd_;
    char pendingSosSrc_[24];
    bool hasPendingSos_;
};

// ============================================================================
// 8B. MPU6050 DRIVER, ORIENTATION MONITOR & 7-STATE FALL / SOS PIPELINE
// ============================================================================
struct MpuSample {
    float axMps2, ayMps2, azMps2;
    float gxDps, gyDps, gzDps;
    uint32_t timestampMs;
    bool valid;
};

class Mpu6050Driver {
public:
    static constexpr uint8_t kDefaultAddr = 0x68;
    static constexpr float kGravityMps2 = 9.80665f;

    explicit Mpu6050Driver(uint8_t addr = kDefaultAddr)
        : addr_(addr), initialized_(false), healthy_(false), consecutiveErrors_(0),
          gxBias_(0.0f), gyBias_(0.0f), gzBias_(0.0f),
          refAx_(0.0f), refAy_(0.0f), refAz_(1.0f), calibrated_(false) {}

    bool init(uint8_t sdaPin = 21, uint8_t sclPin = 22) {
#if NAVICANE_ENABLE_MPU6050
        Wire.begin(sdaPin, sclPin);
        Wire.setTimeOut(20);
        // Wake MPU6050 (PWR_MGMT_1 = 0x00)
        if (!writeReg(0x6B, 0x00)) {
            initialized_ = false; healthy_ = false;
            return false;
        }
        delay(20);
        // Verify WHO_AM_I (0x75) == 0x68 (or 0x70/0x98 clones)
        uint8_t who = 0;
        if (!readBytes(0x75, &who, 1) || (who != 0x68 && who != 0x70 && who != 0x98)) {
            initialized_ = false; healthy_ = false;
            return false;
        }
        // DLPF ~21 Hz (CONFIG 0x1A = 0x04), Accel +-8g (0x1C = 0x10), Gyro +-500 dps (0x1B = 0x08)
        writeReg(0x1A, 0x04);
        writeReg(0x1C, 0x10);
        writeReg(0x1B, 0x08);
        initialized_ = true;
        healthy_ = true;
        consecutiveErrors_ = 0;
        calibrateStationary(25);
        return true;
#else
        (void)sdaPin; (void)sclPin;
        initialized_ = false; healthy_ = false;
        return false;
#endif
    }

    void calibrateStationary(uint8_t samples = 25) {
        if (!initialized_) return;
        float sx = 0, sy = 0, sz = 0, sgx = 0, sgy = 0, sgz = 0;
        uint8_t ok = 0;
        for (uint8_t i = 0; i < samples; ++i) {
            MpuSample s = readRaw(millis());
            if (s.valid) {
                sx += s.axMps2; sy += s.ayMps2; sz += s.azMps2;
                sgx += s.gxDps; sgy += s.gyDps; sgz += s.gzDps;
                ok++;
            }
            delay(10);
        }
        if (ok >= 5) {
            gxBias_ = sgx / ok; gyBias_ = sgy / ok; gzBias_ = sgz / ok;
            float ax = sx / ok, ay = sy / ok, az = sz / ok;
            float norm = sqrtf(ax * ax + ay * ay + az * az);
            if (norm > 1.0f) {
                refAx_ = ax / norm; refAy_ = ay / norm; refAz_ = az / norm;
                calibrated_ = true;
            }
        }
    }

    MpuSample read(uint32_t nowMs) {
        if (!initialized_) return {0, 0, 0, 0, 0, 0, nowMs, false};
        MpuSample s = readRaw(nowMs);
        if (!s.valid) {
            if (consecutiveErrors_ < 255) consecutiveErrors_++;
            if (consecutiveErrors_ >= 3) healthy_ = false;
            return s;
        }
        consecutiveErrors_ = 0;
        healthy_ = true;
        s.gxDps -= gxBias_; s.gyDps -= gyBias_; s.gzDps -= gzBias_;
        return s;
    }

    bool isHealthy() const { return initialized_ && healthy_; }
    bool isCalibrated() const { return calibrated_; }
    void referenceAxis(float& rx, float& ry, float& rz) const { rx = refAx_; ry = refAy_; rz = refAz_; }

private:
    MpuSample readRaw(uint32_t nowMs) {
        uint8_t buf[14];
        if (!readBytes(0x3B, buf, 14)) return {0, 0, 0, 0, 0, 0, nowMs, false};
        int16_t rawAx = static_cast<int16_t>((buf[0] << 8) | buf[1]);
        int16_t rawAy = static_cast<int16_t>((buf[2] << 8) | buf[3]);
        int16_t rawAz = static_cast<int16_t>((buf[4] << 8) | buf[5]);
        int16_t rawGx = static_cast<int16_t>((buf[8] << 8) | buf[9]);
        int16_t rawGy = static_cast<int16_t>((buf[10] << 8) | buf[11]);
        int16_t rawGz = static_cast<int16_t>((buf[12] << 8) | buf[13]);

        // +-8g -> 4096 LSB/g; +-500 dps -> 65.5 LSB/(deg/s)
        float ax = (static_cast<float>(rawAx) / 4096.0f) * kGravityMps2;
        float ay = (static_cast<float>(rawAy) / 4096.0f) * kGravityMps2;
        float az = (static_cast<float>(rawAz) / 4096.0f) * kGravityMps2;
        float gx = static_cast<float>(rawGx) / 65.5f;
        float gy = static_cast<float>(rawGy) / 65.5f;
        float gz = static_cast<float>(rawGz) / 65.5f;

        if (isnan(ax) || isnan(ay) || isnan(az) || isnan(gx) || isnan(gy) || isnan(gz)) {
            return {0, 0, 0, 0, 0, 0, nowMs, false};
        }
        return {ax, ay, az, gx, gy, gz, nowMs, true};
    }

    bool writeReg(uint8_t reg, uint8_t val) {
        Wire.beginTransmission(addr_);
        Wire.write(reg);
        Wire.write(val);
        return Wire.endTransmission() == 0;
    }

    bool readBytes(uint8_t startReg, uint8_t* out, size_t len) {
        Wire.beginTransmission(addr_);
        Wire.write(startReg);
        if (Wire.endTransmission(false) != 0) return false;
        size_t got = Wire.requestFrom(static_cast<int>(addr_), static_cast<int>(len));
        if (got != len) return false;
        for (size_t i = 0; i < len; ++i) out[i] = Wire.read();
        return true;
    }

    uint8_t addr_;
    bool initialized_, healthy_;
    uint8_t consecutiveErrors_;
    float gxBias_, gyBias_, gzBias_;
    float refAx_, refAy_, refAz_;
    bool calibrated_;
};

struct OrientationSnapshot {
    float tiltDeg;
    float accelMagMps2;
    float gyroMagDps;
    bool valid;
};

class OrientationMonitor {
public:
    static constexpr float kFilterAlpha = 0.25f;

    OrientationMonitor()
        : hasFilter_(false), fax_(0), fay_(0), faz_(9.80665f),
          refX_(0), refY_(0), refZ_(1) {}

    void setReference(float rx, float ry, float rz) {
        float n = sqrtf(rx * rx + ry * ry + rz * rz);
        if (n > 0.1f) { refX_ = rx / n; refY_ = ry / n; refZ_ = rz / n; }
    }

    OrientationSnapshot update(const MpuSample& s) {
        if (!s.valid) return {0.0f, 0.0f, 0.0f, false};
        if (!hasFilter_) {
            fax_ = s.axMps2; fay_ = s.ayMps2; faz_ = s.azMps2;
            hasFilter_ = true;
        } else {
            fax_ = (1.0f - kFilterAlpha) * fax_ + kFilterAlpha * s.axMps2;
            fay_ = (1.0f - kFilterAlpha) * fay_ + kFilterAlpha * s.ayMps2;
            faz_ = (1.0f - kFilterAlpha) * faz_ + kFilterAlpha * s.azMps2;
        }
        float accelMag = sqrtf(s.axMps2 * s.axMps2 + s.ayMps2 * s.ayMps2 + s.azMps2 * s.azMps2);
        float gyroMag  = sqrtf(s.gxDps * s.gxDps + s.gyDps * s.gyDps + s.gzDps * s.gzDps);
        float fMag     = sqrtf(fax_ * fax_ + fay_ * fay_ + faz_ * faz_);
        float tiltDeg  = 0.0f;
        if (fMag > 0.5f) {
            float dot = (fax_ / fMag) * refX_ + (fay_ / fMag) * refY_ + (faz_ / fMag) * refZ_;
            if (dot > 1.0f) dot = 1.0f;
            if (dot < -1.0f) dot = -1.0f;
            tiltDeg = acosf(dot) * (180.0f / static_cast<float>(M_PI));
        }
        return {tiltDeg, accelMag, gyroMag, true};
    }

private:
    bool hasFilter_;
    float fax_, fay_, faz_;
    float refX_, refY_, refZ_;
};

enum class FallState : uint8_t {
    NORMAL_MONITORING = 0,
    SUDDEN_CHANGE_DETECTED,
    VERIFY_ABNORMAL_ORIENTATION,
    VERIFY_INACTIVITY,
    APP_CONFIRMATION_REQUIRED,
    CANCELLED,
    MANUAL_SOS_CONFIRMED,
    AUTOMATIC_SOS_TRIGGERED
};

struct FallConfig {
    float impactAccelDeltaMps2 = 6.0f;     // |accelMag - g| >= 6.0 m/s^2
    float suddenGyroDps        = 120.0f;   // angular velocity >= 120 deg/s
    float suddenTiltDeltaDeg   = 25.0f;    // tilt jump >= 25 deg
    float abnormalTiltDeg      = 60.0f;    // abnormal cane orientation >= 60 deg
    float recoveryTiltDeg      = 30.0f;    // upright recovery <= 30 deg
    float inactivityTiltTolDeg = 15.0f;    // allow +/- 15 deg tilt variation while fallen
    float inactivityGyroDps    = 35.0f;    // stationary/minor-wobble angular rate < 35 deg/s
    float inactivityAccelTolMps2 = 2.5f;   // |accelMag - g| < 2.5 m/s^2
    uint8_t suddenConfirmSamples = 2;      // reject single noisy sample
    uint8_t recoveryConfirmSamples = 6;    // require sustained recovery/movement (300ms) before reset
    uint32_t suddenHoldMs        = 1500UL; // hold CHANGE_DETECTED state for 1.5s so app/user sees it
    uint32_t orientationVerifyMs = 1500UL; // confirm abnormal orientation persists
    uint32_t inactivityDurationMs = 40000UL; // 40-second inactivity monitoring before voice prompt
    uint32_t confirmationTimeoutMs = 20000UL; // 20-second app response countdown
};

class FallDetector {
public:
    explicit FallDetector(const FallConfig& cfg = FallConfig{})
        : cfg_(cfg), state_(FallState::NORMAL_MONITORING),
          prevTiltDeg_(0.0f), fallenTiltDeg_(0.0f), hasPrev_(false),
          suddenSamples_(0), recoverySamples_(0), stateStartMs_(0) {}

    FallState update(const OrientationSnapshot& ori, uint32_t nowMs) {
        if (!ori.valid) {
            // Never classify missing/invalid sensor readings as a fall.
            suddenSamples_ = 0;
            return state_;
        }

        float accelDelta = fabsf(ori.accelMagMps2 - Mpu6050Driver::kGravityMps2);
        float tiltDelta  = hasPrev_ ? fabsf(ori.tiltDeg - prevTiltDeg_) : 0.0f;
        prevTiltDeg_ = ori.tiltDeg;
        hasPrev_ = true;

        bool suddenMotion = (accelDelta >= cfg_.impactAccelDeltaMps2 || ori.gyroMagDps >= cfg_.suddenGyroDps) &&
                            (tiltDelta >= cfg_.suddenTiltDeltaDeg || ori.tiltDeg >= cfg_.abnormalTiltDeg);
        bool abnormalOri  = (ori.tiltDeg >= cfg_.abnormalTiltDeg);
        bool upright      = (ori.tiltDeg <= cfg_.recoveryTiltDeg);
        bool inactive     = (ori.gyroMagDps < cfg_.inactivityGyroDps && accelDelta < cfg_.inactivityAccelTolMps2);

        switch (state_) {
            case FallState::NORMAL_MONITORING:
                if (suddenMotion) {
                    if (++suddenSamples_ >= cfg_.suddenConfirmSamples) {
                        state_ = FallState::SUDDEN_CHANGE_DETECTED;
                        stateStartMs_ = nowMs;
                        fallenTiltDeg_ = ori.tiltDeg;
                        recoverySamples_ = 0;
                    }
                } else {
                    suddenSamples_ = 0;
                }
                break;

            case FallState::SUDDEN_CHANGE_DETECTED: {
                bool withinFallBand = fabsf(ori.tiltDeg - fallenTiltDeg_) <= cfg_.inactivityTiltTolDeg;
                if (upright && !withinFallBand) {
                    if (++recoverySamples_ >= cfg_.recoveryConfirmSamples) {
                        reset();
                    }
                } else {
                    recoverySamples_ = 0;
                    if (ori.tiltDeg > fallenTiltDeg_) {
                        fallenTiltDeg_ = ori.tiltDeg;
                    }
                    if ((nowMs - stateStartMs_) >= cfg_.suddenHoldMs) {
                        state_ = FallState::VERIFY_ABNORMAL_ORIENTATION;
                        stateStartMs_ = nowMs;
                    }
                }
                break;
            }

            case FallState::VERIFY_ABNORMAL_ORIENTATION: {
                bool withinFallBand = (fallenTiltDeg_ >= cfg_.abnormalTiltDeg) &&
                                      (fabsf(ori.tiltDeg - fallenTiltDeg_) <= cfg_.inactivityTiltTolDeg);
                if (upright && !withinFallBand) {
                    if (++recoverySamples_ >= cfg_.recoveryConfirmSamples) {
                        reset();
                    }
                } else {
                    recoverySamples_ = 0;
                    if ((abnormalOri || withinFallBand) && (nowMs - stateStartMs_) >= cfg_.orientationVerifyMs) {
                        state_ = FallState::VERIFY_INACTIVITY;
                        stateStartMs_ = nowMs;
                        if (ori.tiltDeg >= cfg_.abnormalTiltDeg) {
                            fallenTiltDeg_ = ori.tiltDeg;
                        }
                        recoverySamples_ = 0;
                    }
                }
                break;
            }

            case FallState::VERIFY_INACTIVITY: {
                // Allow slight tilt shifts within +/- 15 deg of the fallen angle without resetting.
                bool tiltWithinTolerance = fabsf(ori.tiltDeg - fallenTiltDeg_) <= cfg_.inactivityTiltTolDeg;
                if (upright || !tiltWithinTolerance || !inactive) {
                    if (++recoverySamples_ >= cfg_.recoveryConfirmSamples) {
                        reset();
                    }
                } else {
                    recoverySamples_ = 0;
                    if ((nowMs - stateStartMs_) >= cfg_.inactivityDurationMs) {
                        state_ = FallState::APP_CONFIRMATION_REQUIRED;
                        stateStartMs_ = nowMs;
                    }
                }
                break;
            }

            case FallState::MANUAL_SOS_CONFIRMED:
            case FallState::AUTOMATIC_SOS_TRIGGERED:
                // Return to NORMAL_MONITORING once upright after 5s, or automatically after 15s cooldown.
                if ((nowMs - stateStartMs_) >= 15000UL) {
                    reset();
                } else if (upright && (nowMs - stateStartMs_) >= 5000UL) {
                    if (++recoverySamples_ >= cfg_.recoveryConfirmSamples) {
                        reset();
                    }
                } else {
                    recoverySamples_ = 0;
                }
                break;

            default:
                break;
        }
        return state_;
    }

    void reset() {
        state_ = FallState::NORMAL_MONITORING;
        fallenTiltDeg_ = 0.0f;
        suddenSamples_ = 0;
        recoverySamples_ = 0;
        stateStartMs_ = 0;
    }

    void setState(FallState st, uint32_t nowMs) {
        state_ = st;
        stateStartMs_ = nowMs;
    }

    FallState state() const { return state_; }
    uint32_t stateElapsedMs(uint32_t nowMs) const { return nowMs - stateStartMs_; }
    const FallConfig& config() const { return cfg_; }

private:
    FallConfig cfg_;
    FallState state_;
    float prevTiltDeg_;
    float fallenTiltDeg_;
    bool hasPrev_;
    uint8_t suddenSamples_;
    uint8_t recoverySamples_;
    uint32_t stateStartMs_;
};

class FallConfirmationManager {
public:
    enum class Action : uint8_t { NONE = 0, REQUEST_APP_CONFIRMATION, TRIGGER_MANUAL_SOS, TRIGGER_AUTO_SOS, CANCELLED };

    explicit FallConfirmationManager(FallDetector* detector)
        : detector_(detector), confirmActive_(false), confirmDelivered_(false),
          wasConnected_(false), confirmStartMs_(0), lastNotifyMs_(0), eventCounter_(0) {
        eventId_[0] = '\0';
    }

    Action update(uint32_t nowMs, bool hasCmd, const FallCommandPacket& pkt, bool bleConnected) {
        if (!detector_) return Action::NONE;

        if (detector_->state() == FallState::APP_CONFIRMATION_REQUIRED) {
            if (!confirmActive_) {
                confirmActive_ = true;
                confirmDelivered_ = false;
                confirmStartMs_ = nowMs;
                lastNotifyMs_ = 0;
                snprintf(eventId_, sizeof(eventId_), "fall-%lu-%lu",
                         static_cast<unsigned long>(++eventCounter_), static_cast<unsigned long>(nowMs));
            }
            if (!bleConnected) {
                wasConnected_ = false;
            } else if (!confirmDelivered_ || !wasConnected_ || (nowMs - lastNotifyMs_) >= 3000UL) {
                wasConnected_ = true;
                confirmDelivered_ = true;
                lastNotifyMs_ = nowMs;
                return Action::REQUEST_APP_CONFIRMATION;
            }
            if (hasCmd && pkt.eventId[0] != '\0' && strcmp(pkt.eventId, eventId_) == 0) {
                if (pkt.cmd == FallCommand::FALL_OK) {
                    confirmActive_ = false;
                    confirmDelivered_ = false;
                    detector_->reset();
                    return Action::CANCELLED;
                }
                if (pkt.cmd == FallCommand::FALL_SOS) {
                    confirmActive_ = false;
                    confirmDelivered_ = false;
                    detector_->setState(FallState::MANUAL_SOS_CONFIRMED, nowMs);
                    return Action::TRIGGER_MANUAL_SOS;
                }
            }
            if ((nowMs - confirmStartMs_) >= detector_->config().confirmationTimeoutMs) {
                confirmActive_ = false;
                confirmDelivered_ = false;
                detector_->setState(FallState::AUTOMATIC_SOS_TRIGGERED, nowMs);
                return Action::TRIGGER_AUTO_SOS;
            }
        } else {
            confirmActive_ = false;
            confirmDelivered_ = false;
            wasConnected_ = bleConnected;
        }
        return Action::NONE;
    }

    uint16_t remainingSeconds(uint32_t nowMs) const {
        if (!detector_ || !confirmActive_) return 0;
        uint32_t total = detector_->config().confirmationTimeoutMs;
        uint32_t elapsed = nowMs - confirmStartMs_;
        if (elapsed >= total) return 1;
        uint32_t rem = (total - elapsed + 999UL) / 1000UL;
        return static_cast<uint16_t>(rem > 0 ? rem : 1);
    }

    void reset() {
        confirmActive_ = false;
        confirmDelivered_ = false;
        confirmStartMs_ = 0;
        lastNotifyMs_ = 0;
        eventId_[0] = '\0';
    }

    const char* currentEventId() const { return eventId_; }

private:
    FallDetector* detector_;
    bool confirmActive_;
    bool confirmDelivered_;
    bool wasConnected_;
    uint32_t confirmStartMs_;
    uint32_t lastNotifyMs_;
    uint32_t eventCounter_;
    char eventId_[32];
};

class FallSosHandler {
public:
    FallSosHandler(AlertManager* alerts, NavicaneBleService* ble)
        : alerts_(alerts), ble_(ble) {}

    void trigger(const char* source, uint32_t nowMs) {
        if (alerts_) alerts_->triggerEmergency(nowMs);
        if (ble_) {
            ble_->publishAlertEvent("evt-sos", "EMERGENCY_SOS", "NONE", "EMERGENCY", true, 100, nowMs);
            ble_->publishSos(nowMs, source);
        }
    }
private:
    AlertManager* alerts_;
    NavicaneBleService* ble_;
};

// ============================================================================
// 8C. CENTRAL VIBRATION SCHEDULER & INDEPENDENT EVENT ALERT COORDINATOR
// ============================================================================
enum class VibPattern : uint8_t { NONE = 0, APPROACHING_SHORT, GROUND_DOUBLE_LONG, CRITICAL_SINGLE };

class VibrationScheduler {
public:
    explicit VibrationScheduler(IGpio* gpio, uint8_t pin)
        : gpio_(gpio), pin_(pin), active_(false), motorOn_(false),
          activePattern_(VibPattern::NONE), activePriority_(0),
          step_(0), totalSteps_(0), stepStartMs_(0) {}

    bool init() {
#if NAVICANE_ENABLE_ACTUATORS
        if (!gpio_ || pin_ == 255) return false;
        gpio_->setMode(pin_, IGpio::Mode::OUTPUT_PIN);
        gpio_->write(pin_, false);
        return true;
#else
        return false;
#endif
    }

    // Priority: 3 = Critical Front Obstacle, 2 = Ground Anomaly, 1 = Approaching Object
    void request(VibPattern pat, uint8_t priority, uint32_t nowMs) {
        if (pat == VibPattern::NONE) return;
        if (active_ && priority <= activePriority_) return;
        activePattern_ = pat;
        activePriority_ = priority;
        step_ = 0;
        if (pat == VibPattern::APPROACHING_SHORT) {
            durations_[0] = 120UL;
            totalSteps_ = 1;
        } else if (pat == VibPattern::CRITICAL_SINGLE) {
            durations_[0] = 350UL;
            totalSteps_ = 1;
        } else {
            // Two distinct longer pulses separated by a short gap
            durations_[0] = 280UL; // ON
            durations_[1] = 140UL; // OFF gap
            durations_[2] = 280UL; // ON
            totalSteps_ = 3;
        }
        active_ = true;
        stepStartMs_ = nowMs;
        setMotor(true);
    }

    void update(uint32_t nowMs) {
        if (!active_) return;
        if ((nowMs - stepStartMs_) < durations_[step_]) return;
        stepStartMs_ = nowMs;
        step_++;
        if (step_ >= totalSteps_) {
            stop();
            return;
        }
        setMotor((step_ % 2) == 0);
    }

    void stop() {
        setMotor(false);
        active_ = false;
        activePattern_ = VibPattern::NONE;
        activePriority_ = 0;
        step_ = totalSteps_ = 0;
    }

private:
    void setMotor(bool on) {
#if NAVICANE_ENABLE_ACTUATORS
        if (gpio_ && pin_ != 255) gpio_->write(pin_, on);
#else
        (void)on;
#endif
        motorOn_ = on;
    }
    IGpio* gpio_;
    uint8_t pin_;
    bool active_, motorOn_;
    VibPattern activePattern_;
    uint8_t activePriority_, step_, totalSteps_;
    uint32_t stepStartMs_;
    uint32_t durations_[3] = {0, 0, 0};
};

enum class GroundScanPos : uint8_t { LEFT = 0, CENTRE = 1, RIGHT = 2 };

struct GroundScanConfig {
    float angleLeftDeg          = 75.0f;
    float angleCentreDeg        = 90.0f;
    float angleRightDeg         = 105.0f;
    uint32_t servoSettleMs      = 220UL;
    uint8_t calibSamplesPerPos  = 4;
    uint8_t samplesPerScanStep  = 2;
    float depressionThresholdM  = 0.15f; // +15 cm
    float depressionClearM      = 0.10f; // +10 cm hysteresis
    float raisedThresholdM      = 0.10f; // -10 cm
    float raisedClearM          = 0.06f; // -6 cm hysteresis
    uint8_t confirmSamples      = 3;
    uint8_t normalResetSamples  = 3;
};

struct GroundPosStatus {
    bool calibrated;
    float baselineM;
    float currentM;
    float changeM;
    GroundState state;
    uint8_t calibCount;
    uint8_t depCnt;
    uint8_t raiseCnt;
    uint8_t normCnt;
};

struct GroundScanSnapshot {
    bool allCalibrated;
    GroundScanPos activePos;
    float activeAngleDeg;
    bool settling;
    GroundPosStatus positions[3]; // 0=LEFT, 1=CENTRE, 2=RIGHT
    uint32_t timestampMs;
};

class IntelligentAlertCoordinator {
public:
    static constexpr float kFrontCriticalM        = 0.55f;
    static constexpr float kFrontCriticalClearM   = 0.75f;
    static constexpr float kFrontApproachMaxM     = 1.45f;
    static constexpr float kFrontApproachClearM   = 1.55f;
    static constexpr float kFrontApproachStepM    = 0.02f;
    static constexpr uint8_t kFrontCriticalSamples = 2;
    static constexpr uint8_t kFrontClearSamples    = 3;
    static constexpr uint8_t kFrontApproachSamples = 3;

    IntelligentAlertCoordinator()
        : eventSeq_(0),
          frontCritActive_(false), frontCritCnt_(0), frontCritClearCnt_(0),
          frontAppActive_(false), frontAppCnt_(0), frontAppClearCnt_(0),
          frontPrevTs_(0), frontPrevM_(0.0f), hasFrontPrev_(false),
          leftWallLatched_(false), rightWallLatched_(false),
          leftAppLatched_(false), rightAppLatched_(false),
          groundLatched_(false) {}

    void update(const EnvironmentSnapshot& snap, const EnvironmentDecision& dec,
                const GroundScanSnapshot& groundScan, uint32_t nowMs,
                VibrationScheduler& vib, NavicaneBleService& ble) {
        updateFront(snap.front, nowMs, vib, ble);
        updateWall(dec.leftWall, "LEFT", leftWallLatched_, nowMs, ble);
        updateWall(dec.rightWall, "RIGHT", rightWallLatched_, nowMs, ble);
        updateSideApproach(dec.leftApproaching, "LEFT", leftAppLatched_, nowMs, vib, ble);
        updateSideApproach(dec.rightApproaching, "RIGHT", rightAppLatched_, nowMs, vib, ble);
        updateGroundScan(groundScan, nowMs, vib, ble);
    }

private:
    void nextEventId(char* out, size_t maxLen, uint32_t nowMs) {
        snprintf(out, maxLen, "evt-%lu-%lu",
                 static_cast<unsigned long>(++eventSeq_), static_cast<unsigned long>(nowMs));
    }

    void updateFront(const FilteredObservation& obs, uint32_t nowMs,
                     VibrationScheduler& vib, NavicaneBleService& ble) {
        if (!obs.valid || obs.stale || obs.degraded) {
            // Invalid readings never trigger or clear front alerts
            frontCritCnt_ = 0;
            frontAppCnt_ = 0;
            return;
        }
        bool newSample = (obs.timestampMs != frontPrevTs_);
        if (!newSample) return;
        float d = obs.distanceMeters;

        // 1. Critical front obstacle (hysteresis: <= 0.55m trigger, > 0.75m rearm)
        if (!frontCritActive_) {
            frontCritClearCnt_ = 0;
            if (d <= kFrontCriticalM) {
                if (++frontCritCnt_ >= kFrontCriticalSamples) {
                    frontCritActive_ = true;
                    frontCritCnt_ = 0;
                    char id[32]; nextEventId(id, sizeof(id), nowMs);
                    vib.request(VibPattern::CRITICAL_SINGLE, 3, nowMs);
                    ble.publishAlertEvent(id, "CRITICAL_OBSTACLE", "FRONT", "CRITICAL", true, 95, nowMs);
                }
            } else {
                frontCritCnt_ = 0;
            }
        } else {
            if (d > kFrontCriticalClearM) {
                if (++frontCritClearCnt_ >= kFrontClearSamples) {
                    frontCritActive_ = false;
                    frontCritClearCnt_ = 0;
                }
            } else {
                frontCritClearCnt_ = 0;
            }
        }

        // 2. Front approaching object (vibration only, no voice)
        if (!frontCritActive_ && d <= kFrontApproachMaxM) {
            frontAppClearCnt_ = 0;
            if (hasFrontPrev_ && d < (frontPrevM_ - kFrontApproachStepM)) {
                if (++frontAppCnt_ >= kFrontApproachSamples && !frontAppActive_) {
                    frontAppActive_ = true;
                    char id[32]; nextEventId(id, sizeof(id), nowMs);
                    vib.request(VibPattern::APPROACHING_SHORT, 1, nowMs);
                    ble.publishAlertEvent(id, "OBSTACLE_APPROACHING", "FRONT", "CAUTION", true, 85, nowMs);
                }
            } else if (hasFrontPrev_ && d > (frontPrevM_ + kFrontApproachStepM)) {
                frontAppCnt_ = 0;
            }
        } else if (d > kFrontApproachClearM) {
            frontAppCnt_ = 0;
            if (frontAppActive_ && ++frontAppClearCnt_ >= kFrontClearSamples) {
                frontAppActive_ = false;
                frontAppClearCnt_ = 0;
            }
        }

        frontPrevTs_ = obs.timestampMs;
        frontPrevM_ = d;
        hasFrontPrev_ = true;
    }

    void updateWall(const WallStatus& wall, const char* dir, bool& latched,
                    uint32_t nowMs, NavicaneBleService& ble) {
        if (!latched && wall.state == WallState::WALL_TRACKING) {
            latched = true;
            char id[32]; nextEventId(id, sizeof(id), nowMs);
            ble.publishAlertEvent(id, "WALL_DETECTED", dir, "INFO", true, wall.confidence, nowMs);
        } else if (latched && wall.state == WallState::WALL_END_CONFIRMED) {
            latched = false;
            char id[32]; nextEventId(id, sizeof(id), nowMs);
            ble.publishAlertEvent(id, "WALL_ENDED", dir, "INFO", true, wall.confidence, nowMs);
        }
    }

    void updateSideApproach(bool approaching, const char* dir, bool& latched,
                            uint32_t nowMs, VibrationScheduler& vib, NavicaneBleService& ble) {
        if (approaching && !latched) {
            latched = true;
            char id[32]; nextEventId(id, sizeof(id), nowMs);
            vib.request(VibPattern::APPROACHING_SHORT, 1, nowMs);
            ble.publishAlertEvent(id, "OBSTACLE_APPROACHING", dir, "CAUTION", true, 85, nowMs);
        } else if (!approaching) {
            latched = false;
        }
    }

    void updateGround(const GroundStatus& ground, uint32_t nowMs,
                      VibrationScheduler& vib, NavicaneBleService& ble) {
        if (ground.state == GroundState::UNKNOWN || ground.state == GroundState::UNAVAILABLE) {
            // Invalid readings must not trigger or rearm ground alerts
            return;
        }
        if (ground.state == GroundState::BASELINE_NORMAL) {
            groundLatched_ = false;
            return;
        }
        if (!groundLatched_) {
            groundLatched_ = true;
            char id[32]; nextEventId(id, sizeof(id), nowMs);
            const char* evtType = (ground.state == GroundState::POSSIBLE_RAISED_SURFACE)
                ? "GROUND_POSSIBLE_RAISED_SURFACE"
                : "GROUND_POSSIBLE_DEPRESSION";
            vib.request(VibPattern::GROUND_DOUBLE_LONG, 2, nowMs);
            ble.publishAlertEvent(id, evtType, "DOWNWARD", "WARNING", true, 80, nowMs);
        }
    }

    void updateGroundScan(const GroundScanSnapshot& gs, uint32_t nowMs,
                          VibrationScheduler& vib, NavicaneBleService& ble) {
        static const char* kPosDirs[3] = {"LEFT", "CENTRE", "RIGHT"};
        static const char* kDepEvents[3] = {
            "GROUND_POSSIBLE_DEPRESSION_LEFT",
            "GROUND_POSSIBLE_DEPRESSION_CENTRE",
            "GROUND_POSSIBLE_DEPRESSION_RIGHT"
        };
        static const char* kRaiseEvents[3] = {
            "GROUND_POSSIBLE_RAISED_SURFACE_LEFT",
            "GROUND_POSSIBLE_RAISED_SURFACE_CENTRE",
            "GROUND_POSSIBLE_RAISED_SURFACE_RIGHT"
        };
        for (int i = 0; i < 3; ++i) {
            const GroundPosStatus& ps = gs.positions[i];
            if (!ps.calibrated || ps.state == GroundState::UNKNOWN || ps.state == GroundState::UNAVAILABLE) {
                continue;
            }
            if (ps.state == GroundState::BASELINE_NORMAL) {
                groundPosLatched_[i] = false;
                continue;
            }
            if (!groundPosLatched_[i]) {
                groundPosLatched_[i] = true;
                char id[32]; nextEventId(id, sizeof(id), nowMs);
                const char* evtType = (ps.state == GroundState::POSSIBLE_RAISED_SURFACE)
                    ? kRaiseEvents[i]
                    : kDepEvents[i];
                vib.request(VibPattern::GROUND_DOUBLE_LONG, 2, nowMs);
                ble.publishAlertEvent(id, evtType, kPosDirs[i], "WARNING", true, 85, nowMs);
            }
        }
    }

    uint32_t eventSeq_;
    bool frontCritActive_; uint8_t frontCritCnt_, frontCritClearCnt_;
    bool frontAppActive_; uint8_t frontAppCnt_, frontAppClearCnt_;
    uint32_t frontPrevTs_; float frontPrevM_; bool hasFrontPrev_;
    bool leftWallLatched_, rightWallLatched_;
    bool leftAppLatched_, rightAppLatched_;
    bool groundLatched_;
    bool groundPosLatched_[3] = {false, false, false};
};

// ============================================================================
// 8D. SERVO-CONTROLLED 3-POSITION GROUND ANOMALY SCANNER
// ============================================================================
class ServoGroundScanner {
public:
    // Sequence: 75° -> 90° -> 105° -> 90° -> repeat
    static constexpr GroundScanPos kSequence[4] = {
        GroundScanPos::LEFT,
        GroundScanPos::CENTRE,
        GroundScanPos::RIGHT,
        GroundScanPos::CENTRE
    };

    explicit ServoGroundScanner(const GroundScanConfig& cfg = GroundScanConfig{})
        : cfg_(cfg), seqIdx_(0), settling_(false), moveStartMs_(0),
          stepSamples_(0), lastSampleTs_(0), started_(false) {
        for (int i = 0; i < 3; ++i) {
            pos_[i] = {false, 0.0f, 0.0f, 0.0f, GroundState::UNKNOWN, 0, 0, 0, 0};
            calibSum_[i] = 0.0f;
        }
    }

    void init(uint32_t nowMs, ServoController& servo, SequentialAcquisitionScheduler& sched) {
        seqIdx_ = 0;
        started_ = true;
        commandPosition(kSequence[seqIdx_], nowMs, servo, sched);
    }

    void update(uint32_t nowMs, const FilteredObservation& downwardObs,
                ServoController& servo, SequentialAcquisitionScheduler& sched) {
        if (!started_) init(nowMs, servo, sched);

        if (settling_) {
            if ((nowMs - moveStartMs_) >= cfg_.servoSettleMs) {
                settling_ = false;
                sched.resetChannelFilter(SensorChannel::DOWNWARD);
                sched.setChannelReady(SensorChannel::DOWNWARD, true);
                lastSampleTs_ = downwardObs.timestampMs;
            }
            return;
        }

        if (downwardObs.timestampMs == lastSampleTs_) return;
        lastSampleTs_ = downwardObs.timestampMs;

        uint8_t p = static_cast<uint8_t>(kSequence[seqIdx_]);
        if (!downwardObs.valid || downwardObs.stale || downwardObs.degraded) {
            // Invalid readings never calibrate, trigger, or clear anomalies
            if (!pos_[p].calibrated) pos_[p].state = GroundState::UNAVAILABLE;
            return;
        }

        float d = downwardObs.distanceMeters;
        pos_[p].currentM = d;

        if (!pos_[p].calibrated) {
            calibSum_[p] += d;
            pos_[p].calibCount++;
            if (pos_[p].calibCount >= cfg_.calibSamplesPerPos) {
                pos_[p].baselineM = calibSum_[p] / static_cast<float>(pos_[p].calibCount);
                pos_[p].calibrated = true;
                pos_[p].state = GroundState::BASELINE_NORMAL;
                pos_[p].changeM = d - pos_[p].baselineM;
            }
            stepSamples_++;
            if (stepSamples_ >= 1) advance(nowMs, servo, sched);
            return;
        }

        float change = d - pos_[p].baselineM;
        pos_[p].changeM = change;

        if (pos_[p].state == GroundState::POSSIBLE_DEPRESSION) {
            if (change < cfg_.depressionClearM) {
                if (++pos_[p].normCnt >= cfg_.normalResetSamples) {
                    pos_[p].state = GroundState::BASELINE_NORMAL;
                    pos_[p].normCnt = pos_[p].depCnt = pos_[p].raiseCnt = 0;
                }
            } else {
                pos_[p].normCnt = 0;
            }
        } else if (pos_[p].state == GroundState::POSSIBLE_RAISED_SURFACE) {
            if (change > -cfg_.raisedClearM) {
                if (++pos_[p].normCnt >= cfg_.normalResetSamples) {
                    pos_[p].state = GroundState::BASELINE_NORMAL;
                    pos_[p].normCnt = pos_[p].depCnt = pos_[p].raiseCnt = 0;
                }
            } else {
                pos_[p].normCnt = 0;
            }
        } else {
            if (change >= cfg_.depressionThresholdM) {
                pos_[p].raiseCnt = 0;
                pos_[p].normCnt = 0;
                if (++pos_[p].depCnt >= cfg_.confirmSamples) {
                    pos_[p].state = GroundState::POSSIBLE_DEPRESSION;
                }
            } else if (change <= -cfg_.raisedThresholdM) {
                pos_[p].depCnt = 0;
                pos_[p].normCnt = 0;
                if (++pos_[p].raiseCnt >= cfg_.confirmSamples) {
                    pos_[p].state = GroundState::POSSIBLE_RAISED_SURFACE;
                }
            } else {
                pos_[p].depCnt = pos_[p].raiseCnt = 0;
                pos_[p].state = GroundState::BASELINE_NORMAL;
            }
        }

        if (++stepSamples_ >= cfg_.samplesPerScanStep) {
            advance(nowMs, servo, sched);
        }
    }

    GroundScanSnapshot snapshot(uint32_t nowMs) const {
        GroundScanSnapshot out{};
        out.allCalibrated = pos_[0].calibrated && pos_[1].calibrated && pos_[2].calibrated;
        out.activePos = kSequence[seqIdx_];
        out.activeAngleDeg = angleFor(out.activePos);
        out.settling = settling_;
        out.timestampMs = nowMs;
        for (int i = 0; i < 3; ++i) out.positions[i] = pos_[i];
        return out;
    }

    static const char* posName(GroundScanPos p) {
        switch (p) {
            case GroundScanPos::LEFT:   return "LEFT";
            case GroundScanPos::CENTRE: return "CENTRE";
            default:                    return "RIGHT";
        }
    }

private:
    float angleFor(GroundScanPos p) const {
        switch (p) {
            case GroundScanPos::LEFT:   return cfg_.angleLeftDeg;
            case GroundScanPos::CENTRE: return cfg_.angleCentreDeg;
            default:                    return cfg_.angleRightDeg;
        }
    }

    void advance(uint32_t nowMs, ServoController& servo, SequentialAcquisitionScheduler& sched) {
        seqIdx_ = (seqIdx_ + 1) % 4;
        commandPosition(kSequence[seqIdx_], nowMs, servo, sched);
    }

    void commandPosition(GroundScanPos p, uint32_t nowMs,
                         ServoController& servo, SequentialAcquisitionScheduler& sched) {
        sched.setChannelReady(SensorChannel::DOWNWARD, false);
        servo.setAngle(angleFor(p));
        settling_ = true;
        moveStartMs_ = nowMs;
        stepSamples_ = 0;
    }

    GroundScanConfig cfg_;
    uint8_t seqIdx_;
    bool settling_;
    uint32_t moveStartMs_;
    uint8_t stepSamples_;
    uint32_t lastSampleTs_;
    bool started_;
    GroundPosStatus pos_[3];
    float calibSum_[3];
};

constexpr GroundScanPos ServoGroundScanner::kSequence[4];

} // namespace navicane

// ============================================================================
// 9. ESP32 ARDUINO CONCRETE DRIVERS & MAIN LOOP
// ============================================================================
class Esp32Gpio : public navicane::IGpio {
public:
    void setMode(uint8_t pin, Mode mode) override { pinMode(pin, mode == Mode::OUTPUT_PIN ? OUTPUT : INPUT); }
    void write(uint8_t pin, bool high) override { digitalWrite(pin, high ? HIGH : LOW); }
    bool read(uint8_t pin) const override { return digitalRead(pin) == HIGH; }
    void delayMicroseconds(uint32_t us) override { ::delayMicroseconds(us); }
    uint32_t measurePulseHighUs(uint8_t pin, uint32_t timeoutUs) override { return pulseIn(pin, HIGH, timeoutUs); }
};

class Esp32LedcPwm : public navicane::IPwm {
public:
    bool attach(uint8_t pin, uint32_t freqHz, uint8_t resolutionBits) override {
        pin_ = pin; bits_ = resolutionBits;
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
        return ledcAttach(pin_, freqHz, bits_);
#else
        ledcSetup(0, freqHz, bits_); ledcAttachPin(pin_, 0); return true;
#endif
    }
    void writeDuty(uint32_t dutyTicks) override {
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
        if (pin_ != 255) ledcWrite(pin_, dutyTicks);
#else
        ledcWrite(0, dutyTicks);
#endif
    }
    uint32_t maxDutyTicks() const override { return (1UL << bits_) - 1UL; }
private:
    uint8_t pin_ = 255; uint8_t bits_ = 16;
};

class SideBuzzerController {
public:
    static constexpr uint32_t kBeepDurationMs = 150;
    static constexpr uint32_t kBeepIntervalMs = 800;
    static constexpr uint16_t kToneHz = 3000;

    explicit SideBuzzerController(navicane::IGpio* gpio, uint8_t pin)
        : gpio_(gpio), pin_(pin), active_(false), startMs_(0), lastBeepMs_(0) {}

    bool init() {
#if NAVICANE_ENABLE_ACTUATORS
        if (!gpio_ || pin_ == 255) return false;
        gpio_->setMode(pin_, navicane::IGpio::Mode::OUTPUT_PIN);
        gpio_->write(pin_, false);
        noTone(pin_);
        return true;
#else
        return false; // gated until physical wiring is enabled
#endif
    }

    void requestBeep(uint32_t nowMs) {
#if NAVICANE_ENABLE_ACTUATORS
        if (!gpio_ || pin_ == 255) return;
        if (!active_ && (nowMs - lastBeepMs_) >= kBeepIntervalMs) {
            tone(pin_, kToneHz);
            active_ = true;
            startMs_ = nowMs;
            lastBeepMs_ = nowMs;
        }
#else
        (void)nowMs;
#endif
    }

    void update(uint32_t nowMs) {
#if NAVICANE_ENABLE_ACTUATORS
        if (active_ && (nowMs - startMs_) >= kBeepDurationMs) {
            noTone(pin_);
            gpio_->write(pin_, false);
            active_ = false;
        }
#else
        (void)nowMs;
#endif
    }

private:
    navicane::IGpio* gpio_;
    uint8_t pin_;
    bool active_;
    uint32_t startMs_, lastBeepMs_;
};

static navicane::HardwareProfile hwProfile;
static Esp32Gpio espGpio;
static Esp32LedcPwm espPwm;
static navicane::SequentialAcquisitionScheduler scheduler(hwProfile.interSensorQuietMs);
static navicane::ServoController servo(&espPwm, hwProfile.servoSignalPin);
static navicane::EnvironmentDecisionEngine decisionEngine;
static navicane::AlertManager alertManager;
static navicane::LedController ledController(&espGpio, hwProfile.statusLedPin);
static navicane::GroundHapticController groundHaptics(&espGpio, hwProfile.vibrationPin);
static SideBuzzerController sideBuzzer(&espGpio, hwProfile.buzzerPin);
static navicane::DebouncedButton sosButton(&espGpio, navicane::ButtonId::SOS, hwProfile.sosBtnPin);
static navicane::NavicaneBleService bleService;
static navicane::Mpu6050Driver mpuDriver(hwProfile.mpuI2cAddr);
static navicane::OrientationMonitor orientationMonitor;
static navicane::FallDetector fallDetector;
static navicane::FallConfirmationManager fallConfirmMgr(&fallDetector);
static navicane::FallSosHandler fallSosHandler(&alertManager, &bleService);
static navicane::VibrationScheduler vibScheduler(&espGpio, hwProfile.vibrationPin);
static navicane::IntelligentAlertCoordinator alertCoordinator;
static navicane::ServoGroundScanner groundScanner;

#if NAVICANE_USE_PHYSICAL_SENSORS
static navicane::UltrasonicSensor frontSensor(&espGpio, {navicane::SensorChannel::FRONT, hwProfile.front.trigPin, hwProfile.front.echoPin});
static navicane::UltrasonicSensor leftSensor(&espGpio, {navicane::SensorChannel::LEFT, hwProfile.left.trigPin, hwProfile.left.echoPin});
static navicane::UltrasonicSensor rightSensor(&espGpio, {navicane::SensorChannel::RIGHT, hwProfile.right.trigPin, hwProfile.right.echoPin});
static navicane::UltrasonicSensor downwardSensor(&espGpio, {navicane::SensorChannel::DOWNWARD, hwProfile.downward.trigPin, hwProfile.downward.echoPin});
#else
static navicane::MockSensor frontSensor(navicane::SensorChannel::FRONT);
static navicane::MockSensor leftSensor(navicane::SensorChannel::LEFT);
static navicane::MockSensor rightSensor(navicane::SensorChannel::RIGHT);
static navicane::MockSensor downwardSensor(navicane::SensorChannel::DOWNWARD);
#endif

static uint32_t lastDiagMs = 0;
static uint32_t lastMpuMs = 0;
static navicane::MpuSample latestMpuSample = {0, 0, 0, 0, 0, 0, 0, false};
static navicane::OrientationSnapshot latestOrientation = {0.0f, 0.0f, 0.0f, false};

void setup() {
    Serial.begin(115200);
    Serial.printf("[NAVICANE] fw=%s target=ESP32_DEV_MODULE hw_verified=%s\n",
                  hwProfile.firmwareVersion, hwProfile.hardwareVerified ? "YES" : "NO(MOCK_MODE)");
    Serial.printf("[GPIO_PROVISIONAL] L=(%u,%u) F=(%u,%u) R=(%u,%u) D=(%u,%u) SERVO=%u I2C=(%u,%u)\n",
                  hwProfile.left.trigPin, hwProfile.left.echoPin,
                  hwProfile.front.trigPin, hwProfile.front.echoPin,
                  hwProfile.right.trigPin, hwProfile.right.echoPin,
                  hwProfile.downward.trigPin, hwProfile.downward.echoPin,
                  hwProfile.servoSignalPin, hwProfile.i2cSdaPin, hwProfile.i2cSclPin);

    scheduler.attachSensor(&frontSensor);
    scheduler.attachSensor(&leftSensor);
    scheduler.attachSensor(&rightSensor);
    scheduler.attachSensor(&downwardSensor);
    scheduler.initAll();

    servo.init();
    groundScanner.init(millis(), servo, scheduler);
    ledController.init();
    groundHaptics.init();
    vibScheduler.init();
    sideBuzzer.init();
    sosButton.init();
    if (mpuDriver.init(hwProfile.i2cSdaPin, hwProfile.i2cSclPin)) {
        float rx, ry, rz;
        mpuDriver.referenceAxis(rx, ry, rz);
        orientationMonitor.setReference(rx, ry, rz);
        Serial.println("[MPU6050] Initialized & stationary calibration complete");
    } else {
        Serial.println("[MPU6050] Not detected (fall detection safely inactive)");
    }
    bleService.init("Navicane-Cane");
}

void loop() {
    uint32_t now = millis();

    // 1. Non-blocking physical SOS button check
    if (sosButton.poll(now) == navicane::ButtonEvent::LONG_PRESS) {
        fallSosHandler.trigger("PHYSICAL_SOS", now);
        Serial.println("[SOS] Physical SOS button long-press detected!");
    }

    // 2. MPU6050 20Hz fall detection + 120s inactivity + 20s app confirmation
    bleService.flushPendingSos(now);
    if ((now - lastMpuMs) >= 50) {
        lastMpuMs = now;
        latestMpuSample = mpuDriver.read(now);
        latestOrientation = orientationMonitor.update(latestMpuSample);
        fallDetector.update(latestOrientation, now);
    }
    navicane::FallCommandPacket fallPkt{navicane::FallCommand::NONE, {0}};
    bool hasFallCmd = bleService.consumeFallCommand(fallPkt);
    if (hasFallCmd && fallPkt.cmd == navicane::FallCommand::RESET_NORMAL) {
        fallDetector.reset();
        fallConfirmMgr.reset();
        alertManager.clearEmergency(now);
        bleService.clearPendingSos();
        hasFallCmd = false;
        Serial.println("[SOS] Caregiver stopped sharing -> reset to NORMAL_MONITORING");
    }
    auto fallAction = fallConfirmMgr.update(now, hasFallCmd, fallPkt, bleService.isConnected());
    if (fallAction == navicane::FallConfirmationManager::Action::REQUEST_APP_CONFIRMATION) {
        uint16_t tSec = fallConfirmMgr.remainingSeconds(now);
        bleService.publishFallConfirmationRequired(fallConfirmMgr.currentEventId(), tSec, now);
        Serial.printf("[FALL] App confirmation requested (%s, %us)\n", fallConfirmMgr.currentEventId(), tSec);
    } else if (fallAction == navicane::FallConfirmationManager::Action::TRIGGER_MANUAL_SOS) {
        bleService.publishFallAck("FALL_SOS", fallConfirmMgr.currentEventId(), now);
        fallSosHandler.trigger("MANUAL_APP_SOS", now);
        sideBuzzer.requestBeep(now);
        Serial.println("[FALL] User confirmed SEND SOS -> MANUAL_APP_SOS");
    } else if (fallAction == navicane::FallConfirmationManager::Action::TRIGGER_AUTO_SOS) {
        fallSosHandler.trigger("AUTOMATIC_FALL_SOS", now);
        sideBuzzer.requestBeep(now);
        Serial.println("[FALL] Confirmation timeout -> AUTOMATIC_FALL_SOS");
    } else if (fallAction == navicane::FallConfirmationManager::Action::CANCELLED) {
        bleService.publishFallAck("FALL_OK", fallConfirmMgr.currentEventId(), now);
        Serial.println("[FALL] Cancelled by user (FALL_OK)");
    }

    // 3. Sequential 4-sensor acquisition + Servo ground scan + Phase 3/4 alerts
    scheduler.tick(now);
    auto snap = scheduler.snapshot();
    groundScanner.update(now, snap.downward, servo, scheduler);
    auto groundScanSnap = groundScanner.snapshot(now);
    auto decision = decisionEngine.evaluate(snap, now);
    auto alert = alertManager.updateFromEnvironment(decision, now);
    alertCoordinator.update(snap, decision, groundScanSnap, now, vibScheduler, bleService);
    vibScheduler.update(now);
    // Physical buzzer is strictly reserved for confirmed emergency SOS events only.
    sideBuzzer.update(now);

    // 4. Non-blocking LED & BLE updates
    ledController.setCategory(alert.category, now);
    ledController.update(now);
    bleService.publishTelemetry(snap, now);
    bleService.publishEnvironment(decision, now);
    bleService.publishDeviceStatus(
        snap, hwProfile.firmwareVersion, mpuDriver.isHealthy(),
        latestOrientation.valid ? latestOrientation.tiltDeg : 0.0f,
        latestMpuSample.valid ? latestMpuSample.gxDps : 0.0f,
        latestMpuSample.valid ? latestMpuSample.gyDps : 0.0f,
        latestMpuSample.valid ? latestMpuSample.gzDps : 0.0f,
        static_cast<uint8_t>(fallDetector.state()), now);

    // 5. Rate-limited serial diagnostics (every 1000ms)
    if ((now - lastDiagMs) >= 1000) {
        lastDiagMs = now;
        Serial.printf("[DIAG] cycle=%lums F=%.2fm L=%.2fm R=%.2fm D=%.2fm env=%u alert=%u mpu=%s fall=%u\n",
                      static_cast<unsigned long>(scheduler.lastCycleDurationMs()),
                      snap.front.distanceMeters, snap.left.distanceMeters,
                      snap.right.distanceMeters, snap.downward.distanceMeters,
                      static_cast<unsigned>(decision.state),
                      static_cast<unsigned>(alert.category),
                      mpuDriver.isHealthy() ? "OK" : "OFFLINE",
                      static_cast<unsigned>(fallDetector.state()));
        const auto& activeGroundPos = groundScanSnap.positions[static_cast<uint8_t>(groundScanSnap.activePos)];
        Serial.printf("[GROUND_SCAN] pos=%s(%.0fdeg) settling=%s cal=%s dist=%.2fm base=%.2fm chg=%+.2fm state=%u haptics=%s\n",
                      navicane::ServoGroundScanner::posName(groundScanSnap.activePos),
                      groundScanSnap.activeAngleDeg,
                      groundScanSnap.settling ? "YES" : "NO",
                      activeGroundPos.calibrated ? "OK" : "CAL",
                      activeGroundPos.currentM,
                      activeGroundPos.baselineM,
                      activeGroundPos.changeM,
                      static_cast<unsigned>(activeGroundPos.state),
                      NAVICANE_ENABLE_ACTUATORS ? "CONFIGURED" : "DISABLED_UNVERIFIED");
    }
}
