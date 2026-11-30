#ifndef NAVICANE_ALERT_MANAGER_H
#define NAVICANE_ALERT_MANAGER_H

#include "alert_types.h"
#include "../intelligence/environment_decision_engine.h"
#include <stdint.h>

namespace navicane {

/**
 * @brief Deterministic alert classification and priority arbitration engine.
 * Emergency alerts always preempt ordinary environmental alerts and cannot
 * be cancelled by sensor updates.
 */
class AlertManager {
public:
    static constexpr uint8_t kMaxHistory = 16;

    AlertManager()
        : active_{0, AlertCategory::NORMAL, AlertPriority::NORMAL, AlertSource::SYSTEM_DIAGNOSTICS, AlertLifecycle::IDLE, 0, 0, 0},
          emergencyActive_(false),
          nextId_(1),
          seq_(0),
          historyCount_(0),
          historyHead_(0) {}

    AlertRecord triggerEmergency(uint32_t nowMs) {
        if (emergencyActive_) {
            active_.updatedAtMs = nowMs;
            return active_;
        }
        emergencyActive_ = true;
        if (active_.lifecycle == AlertLifecycle::ACTIVE) {
            active_.lifecycle = AlertLifecycle::PREEMPTED;
            recordHistory(active_);
        }
        active_ = {
            nextId_++,
            AlertCategory::EMERGENCY,
            AlertPriority::EMERGENCY,
            AlertSource::PHYSICAL_SOS_BUTTON,
            AlertLifecycle::ACTIVE,
            nowMs,
            nowMs,
            ++seq_
        };
        recordHistory(active_);
        return active_;
    }

    void clearEmergency(uint32_t nowMs) {
        if (!emergencyActive_) return;
        emergencyActive_ = false;
        active_.lifecycle = AlertLifecycle::CLEARED;
        active_.updatedAtMs = nowMs;
        recordHistory(active_);
        active_ = {0, AlertCategory::NORMAL, AlertPriority::NORMAL, AlertSource::SYSTEM_DIAGNOSTICS, AlertLifecycle::IDLE, nowMs, nowMs, ++seq_};
    }

    AlertRecord updateFromEnvironment(const EnvironmentDecision& dec, uint32_t nowMs) {
        if (emergencyActive_) {
            // Ordinary environmental updates never overwrite or cancel EMERGENCY
            return active_;
        }

        AlertCategory cat = AlertCategory::NORMAL;
        AlertPriority prio = AlertPriority::NORMAL;
        AlertSource src = AlertSource::ENVIRONMENT_ENGINE;

        if (dec.state == EnvironmentState::SENSOR_DEGRADED) {
            cat = AlertCategory::SENSOR_DEGRADED;
            prio = AlertPriority::CAUTION;
            src = AlertSource::FRONT;
        } else if (dec.state == EnvironmentState::MULTIPLE_OBSTACLES ||
                   (dec.front.state == ChannelObstacleState::OBSTACLE_DETECTED && dec.front.zone == ObstacleZone::IMMEDIATE)) {
            cat = AlertCategory::CRITICAL;
            prio = AlertPriority::CRITICAL;
            src = AlertSource::FRONT;
        } else if (dec.state == EnvironmentState::OBSTACLE_PRESENT) {
            cat = AlertCategory::WARNING;
            prio = AlertPriority::WARNING;
            src = (dec.front.state == ChannelObstacleState::OBSTACLE_DETECTED) ? AlertSource::FRONT
                : ((dec.left.state == ChannelObstacleState::OBSTACLE_DETECTED) ? AlertSource::LEFT : AlertSource::RIGHT);
        } else if (dec.state == EnvironmentState::POSSIBLE_WALL_END || dec.state == EnvironmentState::REASSESSING) {
            cat = AlertCategory::INFORMATION;
            prio = AlertPriority::INFORMATION;
            src = AlertSource::WALL_TRACKER;
        } else if (dec.state == EnvironmentState::ENVIRONMENT_UNKNOWN) {
            cat = AlertCategory::SENSOR_UNAVAILABLE;
            prio = AlertPriority::CAUTION;
            src = AlertSource::ENVIRONMENT_ENGINE;
        }

        // Duplicate suppression: same category & source already active
        if (active_.category == cat && active_.source == src && active_.lifecycle == AlertLifecycle::ACTIVE) {
            active_.updatedAtMs = nowMs;
            return active_;
        }

        if (cat == AlertCategory::NORMAL) {
            if (active_.lifecycle == AlertLifecycle::ACTIVE) {
                active_.lifecycle = AlertLifecycle::CLEARED;
                active_.updatedAtMs = nowMs;
                recordHistory(active_);
            }
            active_ = {0, AlertCategory::NORMAL, AlertPriority::NORMAL, AlertSource::ENVIRONMENT_ENGINE, AlertLifecycle::IDLE, nowMs, nowMs, ++seq_};
            return active_;
        }

        if (active_.lifecycle == AlertLifecycle::ACTIVE &&
            static_cast<uint8_t>(prio) > static_cast<uint8_t>(active_.priority)) {
            // Lower priority cannot overwrite higher priority active alert
            return active_;
        }

        if (active_.lifecycle == AlertLifecycle::ACTIVE) {
            active_.lifecycle = AlertLifecycle::PREEMPTED;
            recordHistory(active_);
        }

        active_ = {nextId_++, cat, prio, src, AlertLifecycle::ACTIVE, nowMs, nowMs, ++seq_};
        recordHistory(active_);
        return active_;
    }

    const AlertRecord& activeAlert() const { return active_; }
    bool isEmergencyActive() const { return emergencyActive_; }
    uint8_t historyCount() const { return historyCount_; }

private:
    void recordHistory(const AlertRecord& rec) {
        history_[historyHead_] = rec;
        historyHead_ = (historyHead_ + 1) % kMaxHistory;
        if (historyCount_ < kMaxHistory) historyCount_++;
    }

    AlertRecord active_;
    bool emergencyActive_;
    uint32_t nextId_;
    uint32_t seq_;
    AlertRecord history_[kMaxHistory];
    uint8_t historyCount_;
    uint8_t historyHead_;
};

} // namespace navicane

#endif // NAVICANE_ALERT_MANAGER_H
