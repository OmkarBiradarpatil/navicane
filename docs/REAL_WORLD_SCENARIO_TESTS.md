# NAVICANE Real-World Scenario Test Catalogue

**Specification Version:** 1.1  
**Phase:** 1 (Contract Freeze)  
**Status:** Approved Test Baseline

---

## 1. Local Environmental Scenarios (Cane-Only)

| Test ID | Scenario Description | Preconditions | Target Behavior / Pass Criteria | Verification Method |
| :--- | :--- | :--- | :--- | :--- |
| **ENV-01** | Static Obstacle Ahead | Cane held at 40° tilt in clear corridor; solid wall/obstacle placed at 0.5 m. | Immediate transition to `HAZARD_CRITICAL`; 100% duty vibration and alarm within 100 ms. | Bench test / Logic analyzer |
| **ENV-02** | Obstacle at Multiple Distances | Obstacle moved from 2.0m to 1.0m, then to 0.4m. | Smooth transition: `CLEAR_MONITORING` $\rightarrow$ `HAZARD_WARNING` (pulsed haptic) $\rightarrow$ `HAZARD_CRITICAL` (solid haptic). | Stride corridor walkthrough |
| **ENV-03** | Wall on Left (-X) | Lateral sensor active; walking parallel to hallway wall at 0.8 m. | Enters and maintains `WALL_TRACKING`. No nuisance alarm. | Indoor hallway test |
| **ENV-04** | Wall on Right (+X) | Lateral sensor configured for right side; walking 0.7 m from wall. | Maintains `WALL_TRACKING` state stability. | Indoor hallway test |
| **ENV-05** | Wall Distance Changes | Walking slightly diagonal to wall ($0.6\,\text{m} \rightarrow 1.1\,\text{m}$). | State holds `WALL_TRACKING` without false wall-end trigger. | Hallway test |
| **ENV-06** | Wall Ends (Hallway Intersection) | Corridor wall ends into open room. | Sustained loss ($>3$ samples) triggers `WALL_END_CONFIRMED`; double-tap haptic cue fired. | Hallway-to-lobby test |
| **ENV-07** | New Obstacle After Wall End | Pillar or object placed immediately around the corner. | System shifts immediately from `REASSESSING` to `HAZARD_CRITICAL`. | Corner turn test |
| **ENV-08** | Temporary Sensor Dropout | 1-sample acoustic deflection or soft fabric absorption. | Hysteresis filter holds previous state; no false "clear path" report. | Lab signal injection |
| **ENV-09** | Object Approaching | Object moving toward cane at walking speed ($1.2\,\text{m/s}$). | Hazard alert engages before distance falls below $0.5\,\text{m}$. | Dynamic approach test |
| **ENV-10** | Object Moves Aside | Obstacle in front clears out of cone. | Requires 3 consecutive clear samples before alert silences. | Dynamic obstacle test |
| **ENV-11** | Multiple Obstacles | Low curb ($0.4\,\text{m}$) and hanging sign ($1.2\,\text{m}$). | Priority arbitration reports the most immediate threat ($0.4\,\text{m}$). | Mixed hazard track |
| **ENV-12** | Sensor Fault / Unplugged | Sensor wire disconnected. | Enters `COVERAGE_DEGRADED`; amber LED + diagnostic chirp. No false "Clear". | Hardware fault injection |
| **ENV-13** | Phone Disconnected | Bluetooth turned off on phone. | Local sensing, obstacle detection, and alert buzzer/vibration continue uninterrupted. | Disconnect drill |
| **ENV-14** | Internet Unavailable | Wi-Fi and mobile data disabled on phone. | Local sensing and physical feedback operate normally. | Airplane mode test |
| **ENV-15** | SOS Pressed During Hazard Alert | Obstacle alarm sounding while user presses SOS button. | SOS takes immediate priority (P1 siren and emergency BLE dispatch). | Priority contention drill |

---

## 2. Connected Assistance Scenarios (Phone & Cloud)

| Test ID | Scenario Description | Preconditions | Target Behavior / Pass Criteria | Verification Method |
| :--- | :--- | :--- | :--- | :--- |
| **CON-01** | Android BLE Pairing | Android app installed; cane powered on. | Pairs via BLE GATT; subscribes to `EVT_NOTIFY`; displays connected status. | Android test phone |
| **CON-02** | iOS BLE Pairing | iOS app installed; cane powered on. | Secure CoreBluetooth connection established. | iPhone test device |
| **CON-03** | Physical SOS Press | Long press SOS button ($>1.5\,\text{s}$). | Single `SOS_PRESSED` event created; deduplicated; single session created. | End-to-end integration |
| **CON-04** | Initial Location Unavailable | GPS disabled / underground parking. | Emergency alert sent immediately to Telegram with `location: UNAVAILABLE`. | GPS denied test |
| **CON-05** | 10-Minute Cadence | SOS active for 25 minutes. | Updates sent at $T=0$, $T=10\,\text{min}$, $T=20\,\text{min}$. Fresh GPS coordinates. | Time-lapse test |
| **CON-06** | Caregiver Stop | Caregiver taps "Stop Sharing" on Telegram. | Session marked `STOPPED` in DB; subsequent cadence updates cease permanently. | Telegram Bot drill |
| **CON-07** | Unauthorized Stop | Unlinked Telegram account attempts `/stop`. | Request rejected with 403 Forbidden; session remains active. | Telegram spoofing test |
| **CON-08** | Worker Restart | Backend or Redis restarts during active SOS. | Active session recovers; stopped sessions remain stopped. | Server restart injection |
| **CON-09** | Assistant Action | Short tap Assistant button ($<1\,\text{s}$). | Companion app launches voice assistant interface or configured emergency dialer. | Mobile OS test |
| **CON-10** | Navigation / Calling Handoff | Emergency walking navigation triggered. | Launches Google Maps / Apple Maps walking route to emergency contact safe point. | OS intent test |
