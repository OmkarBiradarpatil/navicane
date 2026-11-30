/*
 * ============================================================================
 * NAVICANE — Unified ESP32 Smart Assistive Cane Firmware (Arduino IDE Export)
 * ============================================================================
 * Target Board : ESP32 Dev Module (esp32dev)
 * Version      : 0.4.0 (Phases 2A + 2B + 2C + 3 + 4 Integrated)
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
#include <math.h>
#include <stdint.h>
#include <stddef.h>
#include <stdio.h>

// Support both ESP32 Arduino Core 4.x (<BLE.h>) and Core 2.x/3.x (<BLEDevice.h>)
#if __has_include(<BLE.h>)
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
    const char* firmwareVersion = "0.4.0-arduino";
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
    uint8_t buzzerPin    = 255; // Unassigned until confirmed (candidate: GPIO 4)
    uint8_t vibrationPin = 255; // Unassigned until confirmed (candidate: GPIO 25)
    uint8_t statusLedPin = 2;   // Onboard ESP32 Dev Module LED
    uint8_t sosBtnPin    = 255; // Unassigned until confirmed (candidate: GPIO 35 w/ ext pull-up)
    uint8_t assistBtnPin = 255; // Unassigned until confirmed (candidate: GPIO 34 w/ ext pull-up)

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
            observations_[i] = {static_cast<SensorChannel>(i), 0.0f, 0, false, false, true};
        }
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
        while (checked < kMaxSensorChannels && !sensors_[activeIdx_]) {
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

class WallTracker {
public:
    explicit WallTracker(SensorChannel ch) : ch_(ch), state_(WallState::UNKNOWN), baseM_(0), curM_(0), trkCnt_(0), lossCnt_(0), reassessMs_(0) {}
    WallStatus update(const FilteredObservation& obs) {
        if (obs.degraded) { state_ = WallState::UNKNOWN; trkCnt_ = lossCnt_ = 0; return {ch_, state_, baseM_, 0, 0, obs.timestampMs}; }
        if (!obs.valid || obs.stale) {
            if (state_ == WallState::WALL_TRACKING || state_ == WallState::WALL_TRANSITION_CANDIDATE) {
                state_ = (++lossCnt_ >= 3) ? WallState::WALL_END_CONFIRMED : WallState::WALL_TRANSITION_CANDIDATE;
            } else if (state_ == WallState::WALL_END_CONFIRMED) { state_ = WallState::REASSESSING; reassessMs_ = obs.timestampMs; }
            else if (state_ == WallState::REASSESSING && (obs.timestampMs - reassessMs_) >= 500) state_ = WallState::UNKNOWN;
            return {ch_, state_, baseM_, 0, 0, obs.timestampMs};
        }
        float d = obs.distanceMeters; curM_ = d;
        bool wallLike = (d >= 0.30f && d <= 1.20f);
        if (state_ == WallState::UNKNOWN && wallLike && ++trkCnt_ >= 4) { state_ = WallState::WALL_TRACKING; baseM_ = d; lossCnt_ = 0; }
        else if (state_ == WallState::WALL_TRACKING) {
            if (wallLike && fabsf(d - baseM_) <= 0.35f) { baseM_ = 0.8f * baseM_ + 0.2f * d; lossCnt_ = 0; }
            else if (d > 1.40f || fabsf(d - baseM_) > 0.35f) { lossCnt_ = 1; state_ = WallState::WALL_TRANSITION_CANDIDATE; }
        } else if (state_ == WallState::WALL_TRANSITION_CANDIDATE) {
            if (wallLike && fabsf(d - baseM_) <= 0.35f) { lossCnt_ = 0; state_ = WallState::WALL_TRACKING; }
            else if (++lossCnt_ >= 3) state_ = WallState::WALL_END_CONFIRMED;
        } else if (state_ == WallState::WALL_END_CONFIRMED) { state_ = WallState::REASSESSING; reassessMs_ = obs.timestampMs; trkCnt_ = lossCnt_ = 0; }
        else if (state_ == WallState::REASSESSING && (obs.timestampMs - reassessMs_) >= 500) state_ = WallState::UNKNOWN;
        return {ch_, state_, baseM_, curM_, static_cast<uint8_t>(state_ == WallState::WALL_TRACKING ? 85 : 40), obs.timestampMs};
    }
private:
    SensorChannel ch_; WallState state_; float baseM_, curM_; uint8_t trkCnt_, lossCnt_; uint32_t reassessMs_;
};

enum class GroundState : uint8_t { UNKNOWN = 0, BASELINE_NORMAL, DISTANCE_CHANGED, UNAVAILABLE };
struct GroundStatus { GroundState state; float baselineM; float currentM; bool experimental; uint32_t timestampMs; };

class GroundMonitor {
public:
    GroundMonitor() : state_(GroundState::UNKNOWN), baseM_(0), hasBase_(false), cnt_(0) {}
    GroundStatus update(const FilteredObservation& obs) {
        if (!obs.valid || obs.stale || obs.degraded) { state_ = GroundState::UNAVAILABLE; cnt_ = 0; return {state_, baseM_, 0, true, obs.timestampMs}; }
        float d = obs.distanceMeters;
        if (!hasBase_) { baseM_ = d; hasBase_ = true; state_ = GroundState::BASELINE_NORMAL; return {state_, baseM_, d, true, obs.timestampMs}; }
        if (fabsf(d - baseM_) >= 0.25f) { if (++cnt_ >= 3) state_ = GroundState::DISTANCE_CHANGED; }
        else { cnt_ = 0; state_ = GroundState::BASELINE_NORMAL; baseM_ = 0.9f * baseM_ + 0.1f * d; }
        return {state_, baseM_, d, true, obs.timestampMs};
    }
private:
    GroundState state_; float baseM_; bool hasBase_; uint8_t cnt_;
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
    uint32_t timestampMs;
    uint32_t sequence;
    uint8_t qualityScore;
};

class EnvironmentDecisionEngine {
public:
    EnvironmentDecisionEngine()
        : frontDet_(SensorChannel::FRONT), leftDet_(SensorChannel::LEFT), rightDet_(SensorChannel::RIGHT),
          leftWall_(SensorChannel::LEFT), rightWall_(SensorChannel::RIGHT), state_(EnvironmentState::INITIALIZING), seq_(0) {}
    EnvironmentDecision evaluate(const EnvironmentSnapshot& snap, uint32_t nowMs) {
        seq_++;
        DirectionalObservation f = frontDet_.update(snap.front);
        DirectionalObservation l = snap.hasLeftSensor ? leftDet_.update(snap.left) : DirectionalObservation{SensorChannel::LEFT, ChannelObstacleState::UNKNOWN, ObstacleZone::UNKNOWN, 0, nowMs, false, false, false, 0};
        DirectionalObservation r = snap.hasRightSensor ? rightDet_.update(snap.right) : DirectionalObservation{SensorChannel::RIGHT, ChannelObstacleState::UNKNOWN, ObstacleZone::UNKNOWN, 0, nowMs, false, false, false, 0};
        WallStatus lw = snap.hasLeftSensor ? leftWall_.update(snap.left) : WallStatus{SensorChannel::LEFT, WallState::UNKNOWN, 0, 0, 0, nowMs};
        WallStatus rw = snap.hasRightSensor ? rightWall_.update(snap.right) : WallStatus{SensorChannel::RIGHT, WallState::UNKNOWN, 0, 0, 0, nowMs};
        GroundStatus g = snap.hasDownwardSensor ? groundMon_.update(snap.downward) : GroundStatus{GroundState::UNAVAILABLE, 0, 0, true, nowMs};

        uint8_t obsCnt = (f.state == ChannelObstacleState::OBSTACLE_DETECTED ? 1 : 0) +
                         (l.state == ChannelObstacleState::OBSTACLE_DETECTED ? 1 : 0) +
                         (r.state == ChannelObstacleState::OBSTACLE_DETECTED ? 1 : 0);
        if (f.degraded) state_ = EnvironmentState::SENSOR_DEGRADED;
        else if (obsCnt >= 2) state_ = EnvironmentState::MULTIPLE_OBSTACLES;
        else if (obsCnt == 1) state_ = EnvironmentState::OBSTACLE_PRESENT;
        else if (lw.state == WallState::REASSESSING || rw.state == WallState::REASSESSING) state_ = EnvironmentState::REASSESSING;
        else if (lw.state == WallState::WALL_TRANSITION_CANDIDATE || rw.state == WallState::WALL_TRANSITION_CANDIDATE ||
                 lw.state == WallState::WALL_END_CONFIRMED || rw.state == WallState::WALL_END_CONFIRMED) state_ = EnvironmentState::POSSIBLE_WALL_END;
        else if (lw.state == WallState::WALL_TRACKING || rw.state == WallState::WALL_TRACKING) state_ = EnvironmentState::WALL_TRACKING;
        else if (f.state == ChannelObstacleState::NO_OBSTACLE_DETECTED) state_ = EnvironmentState::NORMAL_OBSERVATION;
        else state_ = EnvironmentState::ENVIRONMENT_UNKNOWN;

        uint8_t qScore = f.degraded ? 10 : (f.valid ? 90 : 30);
        return {state_, f, l, r, lw, rw, g, nowMs, seq_, qScore};
    }
private:
    ChannelObstacleDetector frontDet_, leftDet_, rightDet_;
    WallTracker leftWall_, rightWall_;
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

    static bool encodeSosEvent(uint32_t seq, uint32_t ts, char* out, size_t maxLen, size_t* outLen) {
        int n = snprintf(out, maxLen, "{\"v\":%u,\"type\":\"SOS_EVENT\",\"seq\":%lu,\"ts\":%lu,\"eventId\":\"esp32-sos-%lu\"}",
                         kBleProtocolVersion, static_cast<unsigned long>(seq), static_cast<unsigned long>(ts), static_cast<unsigned long>(seq));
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
class NavicaneBleService {
public:
    NavicaneBleService() : connected_(false), init_(false), seq_(0), lastTelMs_(0), lastEnvMs_(0) {}

    bool init(const char* name = "Navicane-Cane") {
#if NAVICANE_BLE_V4
        if (!BLE.begin(name)) return false;
        BLE.setMTU(247);
        server_ = BLE.createServer();
        server_.onConnect([this](BLEServer&, const BLEConnInfo&) { connected_ = true; });
        server_.onDisconnect([this](BLEServer&, const BLEConnInfo&, unsigned char) { connected_ = false; BLE.startAdvertising(); });
        BLEService svc = server_.createService(kBleServiceUuid);
        const BLEProperty kRN = static_cast<BLEProperty>(0x02 | 0x10);
        const BLEProperty kW  = static_cast<BLEProperty>(0x08 | 0x04);
        const BLEPermission kPR = static_cast<BLEPermission>(0x01);
        const BLEPermission kPW = static_cast<BLEPermission>(0x02);
        charTel_ = svc.createCharacteristic(kCharSensorTelemetryUuid, kRN, kPR);
        charCtrl_ = svc.createCharacteristic(kCharDeviceControlUuid, kW, kPW);
        charStat_ = svc.createCharacteristic(kCharDeviceStatusUuid, kRN, kPR);
        charSos_ = svc.createCharacteristic(kCharSosEventUuid, kRN, kPR);
        charBtn_ = svc.createCharacteristic(kCharButtonEventUuid, kRN, kPR);
        BLE.getAdvertising().addServiceUUID(kBleServiceUuid);
        BLE.startAdvertising();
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

    void publishSos(uint32_t nowMs) {
        if (!init_ || !connected_) return;
        char buf[kMaxBlePayloadBytes]; size_t len = 0;
        if (TelemetryEncoder::encodeSosEvent(++seq_, nowMs, buf, sizeof(buf), &len)) notifyChar(charSos_, buf, len);
    }

private:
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
    uint32_t seq_, lastTelMs_, lastEnvMs_;
};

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

static navicane::HardwareProfile hwProfile;
static Esp32Gpio espGpio;
static Esp32LedcPwm espPwm;
static navicane::SequentialAcquisitionScheduler scheduler(hwProfile.interSensorQuietMs);
static navicane::ServoController servo(&espPwm, hwProfile.servoSignalPin);
static navicane::EnvironmentDecisionEngine decisionEngine;
static navicane::AlertManager alertManager;
static navicane::LedController ledController(&espGpio, hwProfile.statusLedPin);
static navicane::DebouncedButton sosButton(&espGpio, navicane::ButtonId::SOS, hwProfile.sosBtnPin);
static navicane::NavicaneBleService bleService;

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

void setup() {
    Serial.begin(115200);
    Serial.printf("[NAVICANE] fw=%s target=ESP32_DEV_MODULE hw_verified=%s\n",
                  hwProfile.firmwareVersion, hwProfile.hardwareVerified ? "YES" : "NO(MOCK_MODE)");
    Serial.printf("[GPIO_PROVISIONAL] L=(%u,%u) F=(%u,%u) R=(%u,%u) D=(%u,%u) SERVO=%u\n",
                  hwProfile.left.trigPin, hwProfile.left.echoPin,
                  hwProfile.front.trigPin, hwProfile.front.echoPin,
                  hwProfile.right.trigPin, hwProfile.right.echoPin,
                  hwProfile.downward.trigPin, hwProfile.downward.echoPin,
                  hwProfile.servoSignalPin);

    scheduler.attachSensor(&frontSensor);
    scheduler.attachSensor(&leftSensor);
    scheduler.attachSensor(&rightSensor);
    scheduler.attachSensor(&downwardSensor);
    scheduler.initAll();

    servo.init();
    ledController.init();
    sosButton.init();
    bleService.init("Navicane-Cane");
}

void loop() {
    uint32_t now = millis();

    // 1. Non-blocking physical SOS button check
    if (sosButton.poll(now) == navicane::ButtonEvent::LONG_PRESS) {
        alertManager.triggerEmergency(now);
        bleService.publishSos(now);
        Serial.println("[SOS] Physical SOS button long-press detected!");
    }

    // 2. Sequential 4-sensor acquisition + Phase 3 intelligence + Phase 4 alerts
    scheduler.tick(now);
    auto snap = scheduler.snapshot();
    auto decision = decisionEngine.evaluate(snap, now);
    auto alert = alertManager.updateFromEnvironment(decision, now);

    // 3. Non-blocking LED & BLE updates
    ledController.setCategory(alert.category, now);
    ledController.update(now);
    bleService.publishTelemetry(snap, now);
    bleService.publishEnvironment(decision, now);

    // 4. Rate-limited serial diagnostics (every 1000ms)
    if ((now - lastDiagMs) >= 1000) {
        lastDiagMs = now;
        Serial.printf("[DIAG] cycle=%lums F=%.2fm L=%.2fm R=%.2fm D=%.2fm env=%u alert=%u\n",
                      static_cast<unsigned long>(scheduler.lastCycleDurationMs()),
                      snap.front.distanceMeters, snap.left.distanceMeters,
                      snap.right.distanceMeters, snap.downward.distanceMeters,
                      static_cast<unsigned>(decision.state),
                      static_cast<unsigned>(alert.category));
    }
}
