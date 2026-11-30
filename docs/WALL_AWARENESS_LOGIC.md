# NAVICANE Wall Awareness & Transition Logic

**Specification Version:** 1.1  
**Phase:** 1 (Contract Freeze)  
**Status:** Approved Engineering Baseline

---

## 1. Wall Awareness State Machine

Wall-awareness logic tracks lateral surface continuity (e.g., following a corridor or building perimeter) and signals when an opening, hallway intersection, or wall termination occurs.

```
                  ┌────────────────────────┐
                  │        UNKNOWN         │
                  └───────────┬────────────┘
                              │ Valid lateral surface detected
                              │ (0.30 m <= d_lat <= 1.20 m for >= 4 samples)
                              ▼
                  ┌────────────────────────┐
                  │     WALL_TRACKING      │◄────────────────┐
                  └───────────┬────────────┘                 │
                              │ Sustained increase / loss    │ False alarm
                              │ (d_lat > 1.40 m for 1 sample)│ (Surface reacquired)
                              ▼                              │
                  ┌────────────────────────┐                 │
                  │ WALL_TRANSITION_CANDIDATE ───────────────┘
                  └───────────┬────────────┘
                              │ Confirmed loss >= 3 consecutive samples
                              │ (Elapsed window >= 150 ms)
                              ▼
                  ┌────────────────────────┐
                  │   WALL_END_CONFIRMED   │
                  └───────────┬────────────┘
                              │ Dispatch distinct double-pulse haptic cue
                              ▼
                  ┌────────────────────────┐
                  │      REASSESSING       │
                  └───────────┬────────────┘
                              │ Clear forward cone re-evaluated
                              ▼
                       (Return to UNKNOWN or WALL_TRACKING)
```

---

## 2. State Transition Rules

### 1. `UNKNOWN` $\rightarrow$ `WALL_TRACKING`
* **Trigger:** Lateral sensor observes $0.30\,\text{m} \le d_{\text{lat}} \le 1.20\,\text{m}$ consistently across 4 consecutive cycles ($200\,\text{ms}$).
* **Action:** Cane records reference wall baseline distance $d_{\text{base}}$.

### 2. `WALL_TRACKING` $\rightarrow$ `WALL_TRANSITION_CANDIDATE`
* **Trigger:** Single sample indicates $d_{\text{lat}} > 1.40\,\text{m}$ or sensor timeout.
* **Safety Rule:** **Do not alert the user yet.** A single sample drop may be caused by a recessed doorframe, pillar gap, or acoustic deflection.

### 3. `WALL_TRANSITION_CANDIDATE` $\rightarrow$ `WALL_END_CONFIRMED`
* **Trigger:** 3 consecutive samples ($150\,\text{ms}$ at 20 Hz) verify that the lateral wall is absent ($d_{\text{lat}} > 1.40\,\text{m}$).
* **Action:** Generate **Wall-End Haptic Cue** (two crisp $80\,\text{ms}$ vibration taps separated by $60\,\text{ms}$ pause).

### 4. `WALL_END_CONFIRMED` $\rightarrow$ `REASSESSING`
* **Trigger:** The system enters `REASSESSING` mode for $500\,\text{ms}$.
* **Safety Action:** Checks front sensor with elevated sensitivity. If an obstacle exists in the newly opened space, priority immediately escalates to `HAZARD_CRITICAL` or `HAZARD_WARNING`.
