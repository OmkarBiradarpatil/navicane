# NAVICANE --- Unified Software & Hardware Integration Implementation Plan

**Document:** NAVICANE Unified Implementation Specification\
**Version:** 1.1\
**Status:** Working baseline --- Phase 0/1 discovery and contract freeze
must happen before implementation\
**Controller:** ESP32 (exact variant to be confirmed)\
**Primary interfaces:** Sensors, local feedback actuators, BLE,
Android/iOS companion app, backend, Telegram caregiver bot, web
dashboard\
**Purpose:** Provide one phase-wise implementation plan in which
software behavior is explicitly tied to the physical hardware being
built.

------------------------------------------------------------------------

## 0. How to use this document

This document is the working source of truth for software implementation
and cross-team integration. It consolidates the emergency-assistance
architecture from the existing NAVICANE plan and adds the missing local
obstacle-awareness, wall-awareness, alerting, sensor-integration and
physical-validation requirements.

**Important implementation rule:** Do not invent hardware capabilities.
Exact sensor models, mounting positions, field of view, usable range,
ESP32 variant, GPIO mapping, feedback actuators and electrical behavior
must be supplied by the hardware team and recorded in the integration
contract before the dependent firmware work begins.

Use these status labels in all phase reports:

-   **Verified:** Tested on the actual target hardware or real service
    and supported by recorded evidence.
-   **Implemented --- verification pending:** Code exists, but the
    required physical/platform/service test has not yet been completed.
-   **Blocked:** A hardware fact, product decision, access credential,
    API contract or dependency is missing.
-   **Not in scope:** Explicitly excluded from the agreed prototype.

A successful build, simulated sensor value or mocked API response is not
proof of end-to-end functionality.

## 1. Product intent and scope

NAVICANE has two equally important operating pillars.

### Pillar A --- Local smart-cane assistance

The physical cane detects and responds to relevant environmental
conditions using its onboard sensors and feedback hardware.

The local safety loop must run on the ESP32 and must not depend on:

-   A phone being connected.
-   Internet connectivity.
-   Backend availability.
-   Telegram availability.
-   Cloud processing.

The phone/cloud system may receive status or selected events, but
time-critical obstacle warnings and feedback must be generated locally.

### Pillar B --- Emergency and connected assistance

The cane's physical SOS and assistant buttons communicate with a paired
phone. The phone and backend provide:

-   SOS session creation.
-   Phone-based location acquisition, unless a verified stick GPS source
    is added.
-   Telegram emergency alerts to authorized caregivers.
-   Subsequent location updates at the agreed 10-minute cadence while
    sharing remains active, subject to mobile OS location/background
    limitations.
-   Caregiver stop-location-sharing control.
-   Voice-command/assistant fallback, navigation handoff and calling
    handoff.
-   Web/mobile status and history.

### Explicit product boundaries

NAVICANE is an assistive prototype, not a substitute for a trained
mobility aid, orientation-and-mobility instruction, a guide dog,
emergency services or a certified medical/safety device. Do not claim
that the system guarantees collision avoidance, identifies every
pedestrian, or guarantees emergency response.

------------------------------------------------------------------------

## 2. System architecture

### 2.1 Components and responsibilities

  -----------------------------------------------------------------------
  Component               Owns                    Must not own
  ----------------------- ----------------------- -----------------------
  ESP32 firmware          Sensor sampling,        Telegram token, cloud
                          filtering, local        credentials, caregiver
                          obstacle/wall state,    database, phone GPS
                          decision logic, local   permission
                          buzzer/vibration/LED    
                          feedback, physical      
                          button events, BLE      
                          device service          

  Sensors                 Physical measurements   Semantic claims beyond
                          within their actual     what their outputs
                          technical capability    support

  Feedback hardware       Physical alert output   Decision-making
                                                  independent of firmware

  Android app             BLE central,            Primary real-time
                          permissions, phone      obstacle decision loop
                          location, backend       
                          communication,          
                          supported OS actions    

  iOS app                 CoreBluetooth,          Primary real-time
                          permissions, phone      obstacle decision loop
                          location, backend       
                          communication,          
                          supported OS actions    

  Backend                 User/device ownership,  Pretending it can
                          caregiver               obtain phone GPS
                          authorization, SOS      without the phone
                          lifecycle, location     
                          records, durable        
                          scheduling, audit and   
                          notification state      

  Telegram bot            Authorized caregiver    Source of truth for
                          interaction and         session state or
                          notifications           authorization

  Web app                 User/caregiver          Authoritative security
                          administration and      enforcement
                          visibility              
  -----------------------------------------------------------------------

### 2.2 Two independent pipelines

**Local environmental pipeline**

`Sensors → acquisition → validation/filtering → feature extraction → obstacle/wall state → decision and priority → buzzer/vibration/LED`

**Connected assistance pipeline**

`Physical button → ESP32 event → BLE → mobile app → authenticated backend → Telegram/caregiver and web dashboard`

The pipelines may exchange status, but the local environmental pipeline
must continue when the connected pipeline is unavailable.

### 2.3 Architecture diagram

``` text
                    NAVICANE PHYSICAL STICK
  +--------------------------------------------------------+
  | Sensors (exact models/placement to be confirmed)        |
  | SOS button | Assistant button | Battery/status          |
  | Buzzer | Vibration motor(s) | LED (if fitted)           |
  |                        ESP32                            |
  |  Sensor acquisition / filtering / local decision loop  |
  |  Wall awareness / obstacle response / alert arbitration |
  |  BLE GATT service / event IDs / acknowledgements        |
  +---------------------------+----------------------------+
                              |
                         Bluetooth LE
                              |
                  +-----------+-----------+
                  |                       |
             Android app              iOS app
             BLE central              CoreBluetooth
             Phone location           Core Location
             Voice/action             App Intents/Shortcuts/
             Navigation/calls         in-app fallback
                  |                       |
                  +-----------+-----------+
                              |
                         HTTPS APIs
                              |
                     NAVICANE BACKEND
             +--------------------------------+
             | Auth, users, devices, pairing  |
             | SOS state machine              |
             | Location records               |
             | Durable scheduler/worker       |
             | Caregiver authorization        |
             | Telegram integration           |
             | Audit and delivery records      |
             +-----------+--------------------+
                         |             |
                    PostgreSQL      Job queue
                         |             |
                    Web app       Telegram Bot API
                         |             |
                  User/caregiver   Authorized caregiver
```

------------------------------------------------------------------------

## 3. Hardware-to-software integration contract

This section is a mandatory Phase 1 deliverable. The hardware and
software teams must jointly complete it.

### 3.1 Hardware inventory --- do not assume values

Create `docs/HARDWARE_INVENTORY.md` with the following fields:

  -----------------------------------------------------------------------
  Item                    Required information    Status
  ----------------------- ----------------------- -----------------------
  ESP32                   Exact board/variant,    TBD
                          module, flash/RAM,      
                          framework               

  Front obstacle          Exact model,            TBD
  sensor(s)               technology, range,      
                          field of view, update   
                          rate                    

  Left/right sensors      Exact model and         TBD
                          mounting orientation,   
                          if present              

  Other sensors           Exact model and         TBD
                          purpose, if present     

  SOS button              GPIO, active level,     TBD
                          pull-up/down, debounce, 
                          press semantics         

  Assistant button        GPIO, active level,     TBD
                          pull-up/down, debounce, 
                          press semantics         

  Feedback actuator(s)    Buzzer/vibration/LED    TBD
                          model, driver circuit,  
                          GPIO/PWM needs          

  Battery                 Chemistry, nominal      TBD
                          voltage, capacity,      
                          protection and charging 

  Battery sensing         Circuit, ADC scaling,   TBD
                          calibration, if         
                          available               

  GPS                     Confirm whether         TBD
                          physically present;     
                          model/interface if      
                          present                 

  BLE                     ESP32 capability,       TBD
                          pairing/bonding         
                          approach                

  Enclosure               Sensor windows,         TBD
                          mounting angles,        
                          physical protection     
  -----------------------------------------------------------------------

No sensor thresholds or obstacle classes may be finalized until the
exact sensor data sheets and physical mounting are reviewed.

### 3.2 Sensor specification record

For every sensor, document:

-   Manufacturer and exact model.
-   Measurement principle.
-   Minimum and maximum rated range.
-   Reliable range under expected indoor/outdoor conditions.
-   Field of view and blind zones.
-   Accuracy, repeatability and resolution.
-   Typical and worst-case update time.
-   Interface and electrical levels.
-   Power/current requirements.
-   Environmental limitations, including sunlight, rain,
    reflective/absorptive surfaces or temperature where relevant.
-   Mounting height, angle and orientation on the cane.
-   Known failure modes.
-   Whether it measures distance, presence, motion or another physical
    quantity.

A sensor's distance reading alone does not establish that an object is a
person, a wall, a safe path or a collision risk. Classification must be
limited to what the sensor arrangement can support.

### 3.3 Physical coordinate convention

The team must agree on a coordinate convention before implementing
left/right logic. At minimum define:

-   Forward direction relative to the user's normal cane orientation.
-   Left and right from the user's perspective.
-   Sensor IDs and physical mounting positions.
-   Sensor field-of-view overlap and blind zones.
-   How cane tilt, swing and user movement affect readings.

Store this convention in `docs/SENSOR_INTEGRATION_CONTRACT.md`.

### 3.4 Electrical and pin contract

Record for every input/output:

-   GPIO number.
-   Input/output mode.
-   Active-high/active-low behavior.
-   Pull-up/pull-down arrangement.
-   Voltage compatibility.
-   Driver/transistor/MOSFET requirement for actuators.
-   PWM/timer/channel requirements, if any.
-   Boot-strapping pin restrictions.
-   Shared bus and address conflicts.
-   Power-on default state.

Do not connect motors or high-current loads directly to an ESP32 GPIO
unless the hardware design explicitly supports the load. The hardware
owner must validate driver and power circuitry.

### 3.5 Ownership boundary

Hardware team supplies verified electrical and physical facts. Software
team implements acquisition, state logic, timing, BLE and feedback
control against those facts. Neither team independently changes pin
mappings, UUIDs, payload schemas or actuator semantics without updating
the shared contract and notifying the other team.

------------------------------------------------------------------------

## 4. Local environmental intelligence specification

### 4.1 Required software modules

Firmware must be structured into separate modules:

1.  `sensor_manager` --- initializes sensors and schedules reads.
2.  `sensor_validation` --- rejects invalid, out-of-range, timed-out or
    implausible readings.
3.  `filtering` --- applies suitable filtering without hiding fast
    hazards.
4.  `environment_state` --- maintains recent observations and state
    transitions.
5.  `obstacle_detection` --- determines whether a relevant obstacle
    condition is present.
6.  `wall_awareness` --- tracks a wall-like boundary where the sensor
    arrangement supports it.
7.  `decision_engine` --- assigns alert priority and selects feedback.
8.  `alert_manager` --- arbitrates and schedules buzzer/vibration/LED
    patterns.
9.  `button_manager` --- debounces and interprets SOS/assistant inputs.
10. `ble_service` --- device identity, GATT, event transmission and
    acknowledgements.
11. `device_health` --- battery/status, sensor faults, uptime and
    firmware version.
12. `diagnostics` --- safe logs and test instrumentation.

Keep modules independently testable. Sensor acquisition must not block
button handling or alert output.

### 4.2 Sensor acquisition and timing

The exact sampling rate is a Phase 1 engineering decision based on
sensor update time, ESP32 load, physical walking speed and measured
response latency.

Define and record:

-   Per-sensor acquisition interval.
-   Sensor timeout.
-   Maximum age allowed for a reading.
-   Filtering method and parameters.
-   Decision-loop period.
-   Maximum acceptable sensor-to-alert latency.
-   Behavior when one sensor is unavailable.
-   CPU/task priorities and watchdog strategy.

Do not choose a long averaging window that can delay a warning. Use
measured test data to balance noise rejection and responsiveness.

### 4.3 Obstacle awareness

The system should evaluate sensor observations relative to the cane's
physical orientation and validated sensor coverage.

The requirements are:

-   Detect relevant obstacles within the validated sensing envelope.
-   Distinguish a valid measurement from missing, stale or implausible
    data.
-   Use configurable and experimentally validated distance bands where
    distance sensing is available.
-   Avoid repeated alert chatter when readings fluctuate around a
    boundary.
-   Apply hysteresis and/or persistence rules where they improve
    stability without delaying urgent alerts.
-   Prioritize the most urgent valid hazard when several are present.
-   Avoid describing an unobserved region as clear.
-   Report sensor failure or degraded coverage distinctly from "no
    obstacle detected."

The project must not assume that a single distance sensor can identify a
pedestrian or infer that a pedestrian has moved aside. If the selected
hardware cannot support person classification or motion tracking,
describe the output as an obstacle observation, not human recognition.

### 4.4 Wall-awareness behavior

The intended wall-awareness concept discussed by the team is:

1.  Detect a wall-like surface within the validated sensor coverage.
2.  Track its relative distance/measurement over time.
3.  Detect a sustained change consistent with the wall ending or moving
    out of the sensor's field of view.
4.  Re-evaluate the newly exposed region for obstacles.
5.  Avoid repeatedly treating temporary missed readings, reflections or
    sensor noise as a wall ending.
6.  Provide an appropriate alert or state change without asserting that
    the route is safe.

The previously discussed approximate lateral wall distance of around one
metre is a **design hypothesis**, not a universal constant or a
finalized threshold. Validate it against the actual sensor model,
mounting geometry, cane movement and field tests. The final threshold
must be configurable and documented with evidence.

The wall-awareness state machine should include at least:

``` text
UNKNOWN
  | valid, persistent wall-like observation
  v
WALL_TRACKING
  | sustained evidence that wall is no longer observed
  v
WALL_TRANSITION_CANDIDATE
  | confirmation rule satisfied
  v
WALL_END_CONFIRMED
  | re-evaluate sensor coverage / surroundings
  v
REASSESSING
  | sufficient valid observations
  v
UNKNOWN or WALL_TRACKING
```

The transition rules, timeouts and confidence criteria must be derived
from the selected sensors and field data. Do not use a single missing
sample as proof that a wall has ended.

### 4.5 Left/right awareness

Left/right labels must follow the agreed user-centric coordinate
convention. A sensor reading should be associated with its physical
sensor ID and calibrated direction.

If the hardware only has front sensing, do not implement or claim
left/right obstacle detection in software. If multiple directions are
sensed, document their actual coverage and blind spots.

### 4.6 Pedestrians and moving objects

Define capabilities from the actual sensor suite:

-   **Presence/distance sensing:** may indicate an object in a sensed
    region.
-   **Motion-capable sensing:** may indicate movement under supported
    conditions.
-   **Human classification:** requires evidence that the sensor
    arrangement can distinguish people from other objects with
    acceptable performance.

Do not label every detected object as a pedestrian. Do not assume that a
pedestrian moving aside means the walking corridor is clear. If a person
or object leaves one sensor's field of view, the system must reassess
the relevant coverage before changing its alert state.

Human confirmation may be used for uncertain or non-urgent decisions,
but it must not be the only protection for an urgent hazard. Define the
exact user interaction and feedback in the alert protocol.

### 4.7 Decision engine and degraded modes

Use explicit states, not scattered threshold checks. At minimum
represent:

-   No valid observation / unknown.
-   Normal monitoring.
-   Obstacle detected.
-   High-priority obstacle condition.
-   Wall tracking.
-   Wall transition/reassessment.
-   Sensor degraded/fault.
-   Feedback actuator fault, if detectable.

The decision engine must distinguish: - "No obstacle detected in the
current valid sensing coverage." - "Sensor reading unavailable." -
"Sensor coverage is degraded." - "Obstacle detected."

These states must never be conflated.

### 4.8 Local feedback and alert arbitration

The hardware team must confirm which actuators physically exist. The
software team must define a pattern table in
`docs/ALERT_AND_VIBRATION_PROTOCOL.md`.

For every alert pattern specify:

-   Trigger condition.
-   Priority.
-   Buzzer behavior, if fitted.
-   Vibration motor behavior, if fitted.
-   LED behavior, if fitted.
-   Pattern duration and repetition.
-   Cancellation/override rule.
-   How simultaneous alerts are arbitrated.
-   How the user learns that an input was accepted.
-   How faults are indicated.

Do not invent left/right vibration semantics if only one motor exists.
Do not use a pattern that users cannot reliably distinguish. Patterns
require supervised usability testing with intended users and appropriate
accessibility/safety review.

SOS feedback must have a defined priority over routine feedback. A
routine obstacle alert must not prevent the SOS button from being
processed.

------------------------------------------------------------------------

## 5. Connected assistance requirements

### 5.1 Physical button behavior

The hardware and product teams must freeze:

-   SOS short/long press semantics.
-   Assistant button press semantics.
-   Accidental press prevention.
-   Debounce duration.
-   Local acknowledgement pattern.
-   Whether a press is accepted while BLE is disconnected.
-   What happens when the phone is unavailable.
-   Whether a local SOS indication is possible.

ESP32 generates a unique event ID and sequence number. Repeated delivery
of the same event must be safely deduplicated by the phone/backend.

### 5.2 BLE contract

Create `docs/BLE_PROTOCOL.md` with:

-   Service UUID.
-   Characteristic UUIDs.
-   Read/write/notify properties.
-   Schema version.
-   Device identity and secure pairing.
-   Event IDs and sequence numbers.
-   Acknowledgement semantics.
-   Retry and duplicate behavior.
-   Reconnection behavior.
-   Firmware version and health reporting.
-   Security/bonding policy.
-   Android/iOS compatibility test results.

Illustrative event:

``` json
{
  "schemaVersion": 1,
  "deviceId": "device-uuid",
  "eventId": "unique-event-uuid",
  "sequence": 42,
  "eventType": "SOS_PRESSED",
  "occurredAt": "2026-11-30T10:00:00Z",
  "firmwareVersion": "0.1.0"
}
```

This is an example only. Final payloads must be frozen by the team. Do
not independently invent UUIDs or field names in firmware and mobile
code.

Suggested event types: - `SOS_PRESSED` - `ASSISTANT_PRESSED` -
`BUTTON_RELEASED` where useful - `DEVICE_STATUS` - `BATTERY_STATUS` only
if measured - `SENSOR_FAULT` - `OBSTACLE_EVENT` only if remote
visibility is useful and the event semantics are defined - `HEARTBEAT` -
`FIRMWARE_INFO`

Local obstacle feedback must not wait for BLE acknowledgement.

### 5.3 Phone location

Use phone location initially unless the hardware inventory confirms a
stick GPS module and its integration.

Every location record should include: - Latitude and longitude. -
Capture timestamp. - Server received timestamp. - Horizontal accuracy,
where available. - Source. - SOS session ID. - Fresh/stale/unavailable
status.

The backend cannot independently wake a suspended phone and obtain GPS.
Android/iOS behavior must be validated on real devices. If a fresh
location cannot be acquired, report unavailable or last-known/stale with
its timestamp. Never present stale coordinates as live.

### 5.4 SOS lifecycle

Persist the SOS state machine:

``` text
IDLE
  |
  | authenticated SOS event
  v
STARTING
  |
  | session created; initial location attempt
  v
ACTIVE
  | \
  |  \ authorized stop sharing
  |   v
  |  STOPPING
  |   |
  |   v
  |  STOPPED
  |
  | location unavailable / network issue
  v
ACTIVE_WITH_DEGRADED_LOCATION
```

Rules: - One accepted physical event creates at most one session under
the defined duplicate policy. - A session has a unique ID. - Initial
location is attempted immediately. - Next update is scheduled for 10
minutes after the initial update, then at the agreed 10-minute cadence
while sharing remains active. - The mobile app must provide a fresh
location when the platform permits. - The backend checks session/sharing
state immediately before every send. - Stop is atomic, idempotent and
invalidates future scheduled jobs. - A job racing with stop must
re-check state before sending. - Stopping location sharing is distinct
from resolving/cancelling the emergency. - Define whether the user can
stop sharing and how multiple caregivers' stop actions behave.

### 5.5 Telegram caregiver workflow

-   Caregivers link through a short-lived, single-use backend-generated
    code.
-   Bind Telegram identity to a verified caregiver relationship.
-   The backend owns the bot token and authorization.
-   Send an initial SOS alert even if location is unavailable.
-   Send a fresh location when available, with timestamp and accuracy.
-   Send subsequent updates at the defined 10-minute cadence while
    active.
-   Offer an obvious authorized **Stop location sharing** control.
-   Verify the Telegram sender and exact SOS session before stopping.
-   Confirm stop only after backend state is committed.
-   Record delivery attempts and failures.
-   Telegram outage must not terminate or falsely resolve an SOS
    session.

Choose between separate location messages and Telegram live-location
editing only after testing the actual Bot API and caregiver client
experience.

### 5.6 Assistant, navigation and calling

The assistant button sends a semantic BLE event. The phone OS/app
decides which supported experience can be invoked.

-   Android: investigate supported intents/assistant integrations;
    provide an in-app voice fallback.
-   iOS: investigate App Intents, Shortcuts and supported Siri
    integrations; provide an in-app fallback.
-   Do not claim that an ESP32 button can universally force-open Google
    Assistant or Siri.
-   Navigation should launch the selected map application with a walking
    route and destination.
-   Calling should use permitted OS handoff and require user
    confirmation where applicable.
-   Confirm the interpreted destination/contact before high-impact
    actions where appropriate.
-   Do not claim a call was placed until the OS handoff has actually
    occurred.

------------------------------------------------------------------------

## 6. Software implementation structure

The repository may be a monorepo or separate repositories. Preserve a
working existing repository after audit. Suggested logical structure:

``` text
NAVICANE/
  firmware/
    src/
      sensors/
      filtering/
      environment/
      obstacle_detection/
      wall_awareness/
      decision_engine/
      alerts/
      buttons/
      ble/
      health/
      diagnostics/
    test/
    platformio.ini or ESP-IDF project files

  mobile/
    android/
    ios/
    shared-contracts/

  backend/
    app/
      auth/
      users/
      devices/
      caregivers/
      sos/
      locations/
      telegram/
      jobs/
      audit/
    migrations/
    tests/

  web/
    src/

  docs/
    PRODUCT_REQUIREMENTS.md
    HARDWARE_INVENTORY.md
    SENSOR_INTEGRATION_CONTRACT.md
    BLE_PROTOCOL.md
    ALERT_AND_VIBRATION_PROTOCOL.md
    OBSTACLE_DETECTION_SPECIFICATION.md
    WALL_AWARENESS_LOGIC.md
    API_CONTRACT.md
    SOS_STATE_MACHINE.md
    ANDROID_IOS_CAPABILITY_MATRIX.md
    SECURITY_AND_PRIVACY.md
    TEST_STRATEGY.md
    REAL_WORLD_SCENARIO_TESTS.md
    DEPLOYMENT_RUNBOOK.md
    PHASE_STATUS.md
```

The exact framework and folder layout must follow the repository audit.
Do not create duplicate projects just to match this example.

------------------------------------------------------------------------

## 7. Ten gated implementation phases

A phase may proceed only when its entry conditions are met.
Hardware-dependent behavior must be marked verification-pending until
tested on the actual cane.

### PHASE 1 --- Repository audit, hardware discovery and contract freeze

**Goal:** Establish what exists, what hardware is actually being built
and how all software components communicate.

Work: 1. Inspect repository, branches, working tree, frontend, backend,
database, bot, firmware and tests. 2. Run the current baseline and
record exact commands/results. 3. Inventory the ESP32 board, sensors,
actuators, buttons, battery and any GPS module. 4. Obtain sensor
datasheets and physical mounting positions. 5. Record GPIO, electrical
behavior, buses, power and actuator drivers. 6. Define sensor coordinate
convention, sensing envelope and known blind zones. 7. Freeze product
requirements and capability limits. 8. Agree on BLE and API contracts.
9. Define local obstacle and wall-awareness state machines. 10. Define
alert patterns and user feedback with the hardware team. 11. Define SOS,
caregiver and 10-minute location requirements. 12. Establish supported
Android/iOS test devices. 13. Create the documentation set and CI
baseline.

Deliverables: - Repository audit. - Hardware inventory and pin map. -
Sensor integration contract. - Product requirements/traceability
matrix. - Obstacle detection specification. - Wall-awareness
specification. - Alert/vibration protocol. - BLE protocol. - API
contract draft. - SOS state machine. - Android/iOS capability matrix. -
Test strategy and phase status.

Exit criteria: - Exact hardware parts and wiring are documented. -
Sensor capabilities and limitations are understood. - BLE and API
contracts are agreed. - Alert hardware and available patterns are
known. - No unresolved decision blocks firmware architecture.

**Do not proceed with sensor-specific implementation if the sensor
model, placement or electrical interface is unknown.**

### PHASE 2 --- ESP32 sensor acquisition and hardware abstraction

**Goal:** Read the actual sensors reliably before implementing
high-level classification.

Work: - Initialize each sensor using its actual interface. - Implement
non-blocking or appropriately scheduled reads. - Validate ranges,
timeouts and invalid values. - Add timestamps and sensor health state. -
Measure sampling rate and acquisition latency. - Implement filtering
using recorded raw test data. - Keep SOS/assistant button processing
responsive. - Add serial diagnostics that do not expose secrets. - Add
unit tests using controlled input data, clearly separated from physical
tests.

Deliverables: - Sensor drivers. - Hardware abstraction layer. -
Acquisition timing report. - Raw and filtered test captures. - Sensor
fault behavior. - Bench test report.

Exit criteria: - Every fitted sensor produces valid readings on the
actual ESP32. - Invalid/disconnected sensor behavior is detected. -
Sampling and latency are measured. - Button handling is not blocked by
sensor reads.

### PHASE 3 --- Obstacle detection, wall awareness and local decision engine

**Goal:** Implement the cane's core environmental intelligence.

Work: - Define supported obstacle observations from actual sensor
capability. - Implement validated distance/state bands where
applicable. - Implement left/right mapping only for physically covered
directions. - Add filtering, hysteresis and persistence rules supported
by test evidence. - Implement wall tracking. - Implement wall transition
candidate and wall-end confirmation. - Reassess newly exposed sensor
regions after wall-end transition. - Avoid declaring a route clear based
on missing data or one sensor alone. - Handle multiple observations and
sensor faults. - Define moving-object observations only if the sensor
suite supports them. - Document human-confirmation points and
uncertainty handling. - Log state transitions for bench and field
testing.

Deliverables: - Obstacle detection module. - Wall-awareness module. -
Decision state machine. - Threshold/configuration record with
evidence. - Scenario test results.

Exit criteria: - Defined test scenarios produce expected state
transitions on the actual sensor assembly. - Wall-end detection is not
triggered by a single missing/noisy reading. - Degraded sensor coverage
is not reported as a clear path. - Unsupported human/pedestrian
classification is not claimed.

### PHASE 4 --- Local alert, button and feedback integration

**Goal:** Connect decision states to the real physical feedback and
buttons.

Work: - Implement buzzer/vibration/LED drivers for fitted actuators. -
Implement the approved alert pattern table. - Implement alert priority
and arbitration. - Prevent conflicting or endlessly repeating
patterns. - Implement SOS and assistant button debounce/press
semantics. - Give local acknowledgement for button events where hardware
supports it. - Ensure SOS handling has priority over routine feedback. -
Test simultaneous events and actuator faults where detectable. - Conduct
supervised usability checks of distinguishable patterns.

Deliverables: - Alert manager. - Button manager. - Physical feedback
implementation. - Pattern and priority documentation. - Bench test
evidence.

Exit criteria: - Each defined state produces its approved feedback on
the physical cane. - Button bounce does not create duplicate events. -
SOS is not blocked by routine alert activity. - Patterns are
distinguishable in supervised testing.

### PHASE 5 --- BLE integration and companion mobile applications

**Goal:** Connect the actual ESP32 to Android and iOS.

Work: - Implement agreed GATT service and characteristics. - Add secure
pairing/bonding and device identity checks. - Add event IDs, sequence
numbers and acknowledgements. - Implement retry, deduplication and
reconnect behavior. - Build Android Kotlin BLE central implementation. -
Build iOS CoreBluetooth implementation. - Implement login, device
pairing, connection state and permissions. - Receive SOS and assistant
events. - Forward authenticated events to backend. - Obtain phone
location with permission. - Implement navigation and calling handoffs. -
Implement supported voice-assistant action and in-app fallback. - Test
locked/background behavior on actual devices.

Deliverables: - Android app. - iOS app. - BLE integration. - Device
pairing. - Platform capability matrix with real results.

Exit criteria: - Both real mobile platforms connect to the same ESP32
firmware. - Both receive the defined button events. - Reconnect and
duplicate behavior are tested. - No claim of universal direct
Siri/Google Assistant activation is made.

### PHASE 6 --- Backend, database and SOS orchestration

**Goal:** Create the authoritative connected-assistance service.

Work: - Audit/preserve existing backend. - Implement authentication and
authorization. - Implement users, devices, caregiver links and device
ownership. - Implement versioned APIs and OpenAPI documentation. -
Implement event ingestion and idempotency. - Implement persisted SOS
state machine. - Store location with capture time, accuracy and
source. - Implement durable scheduler/worker. - Implement atomic
stop-sharing behavior. - Add audit events, delivery records, rate limits
and structured logs. - Ensure jobs survive server/worker restart. - Keep
local obstacle processing independent of backend.

Suggested stack if the existing repository gives no reason to choose
otherwise: FastAPI, PostgreSQL, SQLAlchemy/Alembic and a durable
queue/worker such as Celery with Redis. Confirm after audit.

Deliverables: - Database schema/migrations. - Backend APIs. - SOS
lifecycle. - Durable scheduler. - Authorization tests. - API
documentation.

Exit criteria: - State persists across restart. - Duplicate event does
not create duplicate SOS. - Unauthorized access is rejected. -
Stop-sharing is idempotent. - A stopped session cannot generate later
scheduled updates.

### PHASE 7 --- Telegram caregiver workflow and web application

**Goal:** Deliver the caregiver emergency experience and real dashboard.

Work: - Secure one-time caregiver Telegram linking. - Implement
authorized bot commands and inline stop control. - Send initial SOS
notification. - Send location when available. - Schedule later updates
at the agreed cadence. - Acquire fresh location through the mobile app
where platform execution permits. - Label stale/unavailable locations
accurately. - Record Telegram delivery attempts and errors. - Implement
real user/device/caregiver web management. - Implement active SOS,
location freshness, history and sharing state. - Keep emergency state
separate from location-sharing state. - Restrict location history to
authorized users. - Audit and improve the existing frontend rather than
replacing it without evidence.

Deliverables: - Working Telegram bot. - Caregiver linking and stop
control. - Real web dashboard. - Location history and state
visibility. - Delivery/error reporting.

Exit criteria: - Real caregiver accounts receive test SOS
notifications. - Authorized stop commits in backend and prevents later
sends. - Unauthorized Telegram users cannot read or control sessions. -
Dashboard reflects canonical backend state. - No mock data is used as
production data.

### PHASE 8 --- Security, privacy, reliability and failure recovery

**Goal:** Test failure behavior across both local and connected
pipelines.

Work: - Threat-model ESP32, BLE, mobile, backend, Telegram and web. -
Secure pairing and ownership. - Protect tokens and secrets. - Review
authorization and IDOR risks. - Define location consent, retention and
deletion. - Test sensor faults and degraded sensing. - Test BLE
disconnect and ESP32 reboot. - Test phone app suspension and permission
revocation. - Test internet/backend/Telegram outage. - Test queue
restart and stop/update race conditions. - Add metrics, alerts, backup
and restore tests. - Document incident response and known limitations.

Deliverables: - Security/privacy report. - Failure-mode test matrix. -
Monitoring and operational runbook. - Backup/restore evidence.

Exit criteria: - Critical authorization and privacy tests pass. - Sensor
faults do not masquerade as safe/clear conditions. - Stop/update race is
tested. - Restart recovery is verified. - Secrets are absent from source
and client bundles.

### PHASE 9 --- Full physical and end-to-end validation

**Goal:** Verify the actual user journey on the built cane and real
services.

Test environment: - Actual assembled cane and final sensor mounting. -
Actual Android phone and iPhone. - Real test backend/database. - Real
test Telegram bot and caregiver accounts. - Controlled, safe test
area. - Test checklist and redacted evidence capture.

Required local sensing scenarios: - Static obstacle in validated front
sensing area. - Obstacle at different validated distances. - Wall on the
left, if left sensing exists. - Wall on the right, if right sensing
exists. - Wall distance changes. - End of wall and reassessment. - New
obstacle after wall end. - Temporary missed reading. -
Reflective/absorptive surfaces relevant to sensor technology. -
Person/object approaching, only within supported sensor capability. -
Person/object crossing or leaving a sensor field of view. - Multiple
obstacles. - Narrow passage. - Sensor unplugged, blocked or invalid. -
Low battery and ESP32 reboot. - False-trigger and repeated-alert
testing. - Feedback pattern recognition.

Required connected scenarios: - Pairing on Android and iOS. - Physical
SOS press. - Initial location available/unavailable. - 10-minute
update. - Caregiver stop. - No update after stop. - Unauthorized stop
attempt. - Backend/worker restart. - Telegram delivery failure. - BLE
and internet loss. - Assistant action, navigation and calling
handoffs. - Dashboard state consistency.

For every test record: - Test ID. - Hardware/firmware/app versions. -
Sensor configuration and environment. - Preconditions. - Expected
result. - Actual result. - Raw/filtered sensor data where relevant. -
State transitions. - Alert output. - Latency/timing. - Pass/fail and
defect reference.

Field tests must be conducted in a controlled, safe environment with
informed consent and appropriate supervision. Do not test by exposing a
visually impaired participant to traffic or an uncontrolled hazard.
Prototype results must not be presented as proof of guaranteed collision
avoidance.

Exit criteria: - All critical local and connected acceptance tests
pass. - Android and iOS capability limits are documented. - No
critical/high-severity defect remains open. - Test evidence is stored
and reviewed.

### PHASE 10 --- Release, deployment and handover

**Goal:** Deliver reproducible firmware, mobile apps, backend, bot and
documentation.

Work: - Tag tested firmware and source commits. - Provide reproducible
build/flash instructions. - Deploy backend, database and persistent
worker. - Configure Telegram webhook securely. - Deploy web
application. - Prepare signed Android/iOS builds or approved beta
releases. - Complete privacy and permission disclosures. - Verify
production monitoring and backups. - Run production smoke tests. -
Deliver user/caregiver manuals. - Deliver hardware inventory, pin map
and sensor placement diagrams. - Deliver known limitations and support
procedures. - Obtain acceptance sign-off.

Exit criteria: - Actual hardware SOS and local alert behavior are
verified. - Emergency workflow and caregiver stop are verified. - Both
mobile platforms are installable and tested. - Monitoring and recovery
procedures are operational. - All source, build instructions, contracts
and test evidence are handed over.

------------------------------------------------------------------------

## 8. API and data contract candidates

Final schemas must be agreed in Phase 1 and generated from the
implementation. These are starting points, not frozen contracts.

### 8.1 Device event

``` json
{
  "schemaVersion": 1,
  "deviceId": "device-uuid",
  "eventId": "unique-event-uuid",
  "sequence": 42,
  "eventType": "SOS_PRESSED",
  "occurredAt": "2026-11-30T10:00:00Z",
  "firmwareVersion": "0.1.0"
}
```

### 8.2 Sensor observation (internal diagnostic example)

``` json
{
  "schemaVersion": 1,
  "sensorId": "front_sensor",
  "capturedAt": "2026-11-30T10:00:00Z",
  "measurementType": "distance",
  "value": 0.85,
  "unit": "m",
  "valid": true,
  "quality": "valid"
}
```

This example does not imply that the selected sensor measures distance
or that 0.85 m is a safe/unsafe threshold. Adapt it to the actual sensor
output.

### 8.3 Environment state event (optional remote diagnostic)

``` json
{
  "schemaVersion": 1,
  "deviceId": "device-uuid",
  "eventId": "unique-event-uuid",
  "eventType": "OBSTACLE_EVENT",
  "state": "OBSTACLE_DETECTED",
  "direction": "FRONT",
  "capturedAt": "2026-11-30T10:00:00Z",
  "confidence": null
}
```

Only include direction/confidence if the hardware and algorithm support
those semantics. Local feedback must not depend on this event reaching
the phone.

### 8.4 Location

``` json
{
  "schemaVersion": 1,
  "deviceId": "device-uuid",
  "sessionId": "sos-session-uuid",
  "locationId": "location-uuid",
  "latitude": 12.9716,
  "longitude": 77.5946,
  "accuracyMeters": 12.5,
  "capturedAt": "2026-11-30T10:00:00Z",
  "receivedAt": "2026-11-30T10:00:03Z",
  "source": "phone_gps"
}
```

Use UTC timestamps in APIs/storage and local time for display. Validate
coordinate ranges and freshness.

### 8.5 Suggested API surface

  ----------------------------------------------------------------------------------------------
  Method                  Endpoint                                       Purpose
  ----------------------- ---------------------------------------------- -----------------------
  POST                    `/api/v1/auth/register`                        Register

  POST                    `/api/v1/auth/login`                           Login

  POST                    `/api/v1/auth/refresh`                         Refresh session

  GET                     `/api/v1/me`                                   Current user

  POST                    `/api/v1/devices/pair`                         Pair device

  GET                     `/api/v1/devices`                              List devices

  POST                    `/api/v1/devices/{id}/events`                  Ingest authenticated
                                                                         event

  POST                    `/api/v1/sos`                                  Create SOS where
                                                                         appropriate

  GET                     `/api/v1/sos/active`                           Active session

  GET                     `/api/v1/sos/{id}`                             Session details

  POST                    `/api/v1/sos/{id}/locations`                   Submit location

  POST                    `/api/v1/sos/{id}/stop`                        Authorized stop

  GET                     `/api/v1/sos/{id}/locations`                   Authorized history

  POST                    `/api/v1/caregivers/invitations`               Invite caregiver

  POST                    `/api/v1/caregivers/invitations/{id}/accept`   Accept invitation

  GET                     `/api/v1/caregivers`                           List caregivers

  POST                    `/api/v1/telegram/link`                        Start Telegram linking

  POST                    `/api/v1/telegram/webhook`                     Telegram webhook

  GET                     `/api/v1/health`                               Health check
  ----------------------------------------------------------------------------------------------

Every endpoint requires authentication/authorization, validation,
appropriate rate limiting and tests.

------------------------------------------------------------------------

## 9. Required acceptance criteria

### Local cane intelligence

-   [ ] Exact fitted sensors and their coverage are documented.
-   [ ] ESP32 reads each fitted sensor at the validated interval.
-   [ ] Invalid/stale readings are detected.
-   [ ] Obstacle logic uses only supported sensor capabilities.
-   [ ] Wall tracking and wall-end transition are tested where
    supported.
-   [ ] New surroundings are reassessed after a wall-end transition.
-   [ ] Left/right behavior matches actual sensor placement.
-   [ ] Human/pedestrian classification is not claimed without evidence.
-   [ ] Sensor faults are not presented as a clear path.
-   [ ] Feedback patterns are implemented on actual fitted actuators.
-   [ ] SOS input has appropriate priority.
-   [ ] Local obstacle feedback works with phone disconnected and
    internet unavailable.

### Connected assistance

-   [ ] Physical SOS button creates one accepted event.
-   [ ] Assistant button produces the documented action.
-   [ ] BLE works with Android and iOS.
-   [ ] Device pairing/ownership is secure.
-   [ ] Phone location is permissioned and timestamped.
-   [ ] Initial Telegram SOS alert is delivered when service is
    available.
-   [ ] Fresh location update is attempted at the agreed 10-minute
    cadence while active.
-   [ ] Caregiver can stop location sharing.
-   [ ] No scheduled location update is sent after stop is committed.
-   [ ] Unauthorized caregivers cannot access/control sessions.
-   [ ] Telegram failures are recorded.
-   [ ] Web/mobile state reflects backend truth.

### Release quality

-   [ ] Real hardware tests pass.
-   [ ] Android and iOS tests pass within documented capability limits.
-   [ ] No critical/high-severity defect remains.
-   [ ] Privacy/security review is complete.
-   [ ] Known limitations are disclosed.
-   [ ] Build, flashing, deployment and recovery instructions are
    delivered.

------------------------------------------------------------------------

## 10. Real-world scenario test catalogue

Create `docs/REAL_WORLD_SCENARIO_TESTS.md` and assign IDs to each case.

  -----------------------------------------------------------------------
  ID                      Scenario                What must be verified
  ----------------------- ----------------------- -----------------------
  ENV-01                  Static obstacle ahead   Detection state and
                                                  alert within validated
                                                  sensing envelope

  ENV-02                  Obstacle at several     Correct state
                          distances               transitions; thresholds
                                                  supported by evidence

  ENV-03                  Wall on left            Only if left-side
                                                  sensor coverage exists

  ENV-04                  Wall on right           Only if right-side
                                                  sensor coverage exists

  ENV-05                  Wall distance changes   Tracking stability and
                                                  alert behavior

  ENV-06                  Wall ends               Confirmed transition,
                                                  not one missed sample

  ENV-07                  New obstacle after wall Reassessment and
                                                  correct response

  ENV-08                  Temporary sensor        No false "clear path"
                          dropout                 state

  ENV-09                  Person/object           Behavior within actual
                          approaches              sensor capability

  ENV-10                  Person/object moves     Reassessment; no
                          aside                   automatic safe-path
                                                  assumption

  ENV-11                  Multiple obstacles      Priority and feedback
                                                  arbitration

  ENV-12                  Sensor fault            Fault/degraded state

  ENV-13                  Phone disconnected      Local sensing and
                                                  alerts continue

  ENV-14                  Internet unavailable    Local sensing and
                                                  alerts continue

  ENV-15                  SOS pressed during      SOS accepted and
                          obstacle alert          priority respected

  CON-01                  Android BLE pairing     Secure connection

  CON-02                  iOS BLE pairing         Secure connection

  CON-03                  Physical SOS            One session created

  CON-04                  Initial location        SOS alert still sent
                          unavailable             with unavailable status

  CON-05                  10-minute update        Fresh location
                                                  attempted and delivery
                                                  timing recorded

  CON-06                  Caregiver stop          Sharing stopped and
                                                  future jobs invalidated

  CON-07                  Unauthorized stop       Rejected

  CON-08                  Worker restart          Active jobs recover;
                                                  stopped jobs remain
                                                  stopped

  CON-09                  Assistant action        Documented platform
                                                  action/fallback

  CON-10                  Navigation/call         Correct OS handoff and
                                                  confirmation behavior
  -----------------------------------------------------------------------

------------------------------------------------------------------------

## 11. Team ownership and integration checkpoints

  -----------------------------------------------------------------------
  Workstream                          Primary responsibility
  ----------------------------------- -----------------------------------
  Hardware                            ESP32 board, sensor
                                      selection/mounting, wiring, power,
                                      actuator drivers and physical tests

  Firmware/software                   Sensor drivers, filtering,
                                      obstacle/wall logic, decision
                                      engine, alert patterns, buttons,
                                      BLE and firmware tests

  Android                             Kotlin BLE, permissions, phone
                                      location, backend and OS actions

  iOS                                 CoreBluetooth, Core Location,
                                      backend and OS actions

  Backend                             Auth, APIs, database, SOS state,
                                      scheduling, caregiver authorization
                                      and Telegram

  Web                                 Existing frontend audit,
                                      account/device/caregiver management
                                      and monitoring

  QA/integration                      Contract verification, real-device
                                      tests, field scenarios and evidence
  -----------------------------------------------------------------------

Integration checkpoints:

-   After Phase 1: hardware inventory, sensor and BLE/API contracts
    frozen.
-   After Phase 2: sensor readings validated on ESP32.
-   After Phase 3: obstacle/wall state logic tested.
-   After Phase 4: physical feedback and buttons verified.
-   After Phase 5: Android/iOS connect to actual ESP32.
-   After Phase 6: backend and SOS lifecycle verified.
-   After Phase 7: Telegram and web reflect backend state.
-   After Phase 8: failures/security verified.
-   After Phase 9: full physical and connected acceptance tests pass.
-   After Phase 10: release and handover complete.

No team may silently change a shared contract. Propose the change,
document impact, obtain agreement and update the versioned contract.

------------------------------------------------------------------------

## 12. Antigravity / coding-agent execution rules

Use the coding agent as an implementation assistant, not as the
authority on physical hardware facts.

### Master instruction

> You are implementing NAVICANE according to this unified software and
> hardware integration plan. First inspect the actual repository and
> hardware documentation. Do not assume sensor models, pin numbers,
> mounting positions, ranges, feedback actuators or phone capabilities.
> Use the approved hardware inventory and integration contracts as the
> source of truth.
>
> The local ESP32 environmental sensing and alert loop must operate
> independently of the phone, internet, backend and Telegram. Do not
> route time-critical obstacle feedback through cloud services.
>
> Do not claim that a sensor detects a human, wall end, clear path or
> safe route unless the sensor arrangement and validation evidence
> support that exact claim. Treat missing/stale sensor data as
> unknown/degraded, not safe.
>
> Implement only the current phase. Do not start dependent phases before
> their entry conditions are met. If a required hardware fact or product
> decision is missing, stop and report the exact missing information
> instead of inventing it.
>
> Preserve existing working code after audit. Do not replace real
> integrations with mocks or hardcoded production data. Mocks may be
> used only in clearly isolated automated tests.
>
> Keep secrets out of source control, firmware, frontend bundles, logs
> and documentation examples. Do not claim a physical, mobile-platform,
> GPS, Telegram or background test passed without evidence from the
> actual target.
>
> At phase end, update README and `docs/PHASE_STATUS.md`. Report files
> changed, decisions, contracts, tests, commands, hardware evidence,
> limitations, open defects and next-phase entry conditions. A
> successful build alone is not phase completion.

### Required phase completion report

``` text
PHASE:
BRANCH:
BASE COMMIT:
IMPLEMENTATION COMMIT:

1. Repository/hardware baseline
2. Existing behavior preserved
3. Features implemented
4. Hardware assumptions and verified facts
5. Files added/changed
6. Pin/sensor/actuator contract changes
7. BLE/API contract changes
8. Database migrations
9. Environment variables added (names only)
10. Commands executed
11. Automated tests and exact results
12. Physical bench tests and evidence
13. Real Android/iOS/Telegram tests
14. Security/privacy review
15. Known limitations
16. Open defects
17. Exit criteria checklist
18. Next phase entry conditions
19. Recommended commit/PR summary
```

Mark hardware-dependent features as **Implemented --- verification
pending** until tested on the actual cane.

------------------------------------------------------------------------

## 13. Decisions that must be resolved before dependent implementation

1.  Exact ESP32 board/variant and firmware framework.
2.  Exact sensor models, quantities and mounting positions.
3.  Which directions are physically sensed.
4.  Sensor field of view, validated range and known blind zones.
5.  Whether sensors can detect motion or distinguish people from other
    obstacles.
6.  Exact GPIO/bus and electrical characteristics.
7.  Which feedback actuators are fitted and their driver circuits.
8.  Battery and battery telemetry availability.
9.  Whether the stick contains GPS; otherwise use phone GPS.
10. Exact SOS/assistant button press semantics.
11. Wall-awareness target distance and confirmation criteria, to be
    validated experimentally.
12. Approved alert patterns and user testing approach.
13. Supported Android/iOS versions and actual test phones.
14. Voice-assistant behavior and fallback on each platform.
15. Navigation app preference and calling confirmation policy.
16. Telegram message model: separate location messages or edited live
    location.
17. Whether user can stop sharing and how multiple caregivers' stop
    actions work.
18. Alternative emergency escalation if Telegram/internet is
    unavailable.
19. Location retention and deletion policy.
20. Hosting, domain, bot ownership and deployment budget.

These are not all blockers for every phase. Resolve each item before the
phase that depends on it.

------------------------------------------------------------------------

## 14. Final NAVICANE acceptance walkthrough

### Local assistance

1.  Power on the cane.
2.  ESP32 initializes sensors and checks their health.
3.  Cane enters monitoring state only for valid, available sensing
    channels.
4.  Sensors provide observations to the local processing loop.
5.  Firmware filters and validates readings.
6.  Obstacle/wall state logic updates.
7.  Decision engine selects the appropriate feedback.
8.  Buzzer/vibration/LED provides the approved local pattern.
9.  Wall-end transition, where supported, triggers reassessment of the
    newly exposed sensing region.
10. If the phone disconnects or internet fails, local sensing and
    feedback continue.

### Emergency assistance

1.  User pairs the stick with the mobile app.
2.  User links authorized caregivers through the Telegram bot.
3.  User verifies permissions and device readiness.
4.  User presses physical SOS.
5.  ESP32 transmits one BLE event.
6.  Phone forwards the authenticated event.
7.  Backend creates one persisted SOS session.
8.  Phone attempts to acquire a fresh location.
9.  Backend sends the initial Telegram alert and available location.
10. Backend schedules subsequent updates at the agreed 10-minute
    cadence.
11. Phone provides fresh location when permitted by the operating
    system.
12. Caregiver presses Stop location sharing.
13. Backend authorizes and commits the stop.
14. Future scheduled location messages are invalidated.
15. Web/mobile reflect stopped sharing.
16. The emergency record remains auditable and is not falsely marked
    resolved.

### Assistant workflow

1.  User presses the assistant button.
2.  ESP32 sends the semantic event over BLE.
3.  Mobile app performs the supported voice/action workflow.
4.  Navigation opens a walking route or calling opens the permitted
    system handoff.
5.  Any unsupported platform action is clearly explained and the agreed
    fallback is offered.

------------------------------------------------------------------------

## 15. Definition of complete

NAVICANE is ready for final acceptance only when both pillars work
together:

-   The physical cane performs its validated local sensing and feedback
    functions without requiring phone or internet connectivity.
-   The connected emergency-assistance workflow works through actual
    ESP32 hardware, Android/iOS, backend and Telegram.
-   Hardware limitations and mobile OS restrictions are documented
    honestly.
-   Critical end-to-end tests have evidence.
-   The client/team has accepted the known limitations.

**Document control**

-   Document: NAVICANE Unified Software & Hardware Integration
    Implementation Plan
-   Version: 1.1
-   Scope: Local environmental intelligence, ESP32, BLE, Android, iOS,
    backend, web and Telegram
-   Status: Working baseline; Phase 1 discovery and contract freeze are
    the first action
-   Change policy: Record every approved requirement/interface change
    with owner, reason, impact and verification evidence.
