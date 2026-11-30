# NAVICANE Comprehensive Test Strategy

**Specification Version:** 1.1  
**Phase:** 1 (Contract Freeze)  
**Status:** Approved Test Baseline

---

## 1. Test Pyramid & Methodology

```
                   /\
                  /  \     Physical Field Walkthroughs (Phase 9)
                 /────\    - Controlled mobility tests with safety observer
                /      \   - Real-world lighting, reflections & acoustics
               /────────\
              /          \   Connected Integration Tests (Phase 5–7)
             /────────────\  - Android/iOS BLE pairing & background tests
            /              \ - Backend SOS state machine, Telegram delivery
           /────────────────\
          /                  \  Hardware-in-the-Loop Bench Tests (Phase 2–4)
         /────────────────────\ - Sensor read latencies, ADC accuracy, PWM buzzer
        /                      \ - Button debounce, vibration MOSFET driver thermal
       /────────────────────────\
      /                          \ Unit & Protocol Tests (Continuous CI)
     /────────────────────────────\- Filter logic (median/hysteresis), state transitions
    /                              \- JSON schema validation, API route authorization
```

---

## 2. Gate Criteria per Implementation Phase

* **Phase 1 Gate:** All 14 contract files agreed; electrical pin map verified against ESP32 strapping pins; zero unexplained hardware assumptions.
* **Phase 2 Gate:** Sensor sampling jitter $<5\,\text{ms}$; non-blocking read cycle verified; timeout behavior correctly handled.
* **Phase 3 Gate:** Hysteresis state transitions verified with simulated noisy signal injection; wall-end confirmation requires $\ge 3$ consecutive samples.
* **Phase 4 Gate:** Actuator driver voltages and flyback diodes verified on oscilloscope; button bounce filter verified ($40\,\text{ms}$ debounce); SOS priority overrides obstacle alert.
* **Phase 5 Gate:** Android and iOS test apps successfully pair over BLE; `SOS_PRESSED` event delivers with sequence-based deduplication.
* **Phase 6 Gate:** Backend SOS lifecycle tests pass; stop-sharing is atomic and cancels future 10-minute cadence jobs.
* **Phase 7 Gate:** Authorized Telegram bot sends alerts; caregiver stop button functions; web dashboard synchronizes state in real time.
* **Phase 8 Gate:** Security penetration & failure tests pass; offline restart recovery verified.
* **Phase 9 Gate:** All 25 scenarios in `REAL_WORLD_SCENARIO_TESTS.md` pass with documented photographic/log evidence.
* **Phase 10 Gate:** Production deployment runbook validated; clean reproducible build tags.
