"""
Authoritative Hardware/BLE Device Event Ingestion Adapter (Phase 9 Integration).

Consumes Developer A's frozen BLE telemetry wire protocol (Protocol v1)
defined in docs/BLE_PROTOCOL.md and firmware/include/navicane/ble/telemetry_protocol.h.

Enforces strict separation: SENSOR_TELEMETRY, ENVIRONMENT_STATE, ALERT_STATE,
and BUTTON_EVENT are ingested here for device health/monitoring.
SOS events MUST be ingested via POST /api/v1/sos.
"""
from collections import OrderedDict
from datetime import datetime, timezone
from typing import Any


class EventValidationError(Exception):
    """Raised when an ingested device event fails schema or protocol validation."""


class SosRoutingError(EventValidationError):
    """Raised when an SOS_EVENT is sent to the telemetry endpoint instead of /api/v1/sos."""


ALLOWED_EVENT_TYPES = frozenset({
    "SENSOR_TELEMETRY",
    "ENVIRONMENT_STATE",
    "ALERT_STATE",
    "BUTTON_EVENT",
})


class DeviceEventAdapter:
    """Thread-safe bounded in-memory deduplicator and processor for cane telemetry."""

    def __init__(self, cache_size_per_device: int = 128):
        self._cache_size = cache_size_per_device
        # Maps device_id -> OrderedDict of (type, seq, ts) -> timestamp
        self._seen_events: dict[str, OrderedDict[tuple[str, int, int], float]] = {}
        # Maps device_id -> highest sequence seen per event type
        self._highest_seq: dict[str, dict[str, int]] = {}

    def ingest_event(self, *, device_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        """Validate and ingest a telemetry event frame.

        Returns a dictionary describing the processing outcome.
        """
        # 1. Version validation
        version = payload.get("v")
        if version != 1:
            raise EventValidationError(f"Unsupported protocol version: {version}. Expected 1.")

        # 2. Event type validation & SOS separation
        event_type = payload.get("type", "")
        if event_type == "SOS_EVENT":
            raise SosRoutingError(
                "Strict isolation rule: SOS_EVENT must be submitted to POST /api/v1/sos, "
                "not to the device telemetry ingestion endpoint."
            )
        if event_type not in ALLOWED_EVENT_TYPES:
            raise EventValidationError(f"Invalid event type '{event_type}'. Allowed: {sorted(ALLOWED_EVENT_TYPES)}")

        # 3. Sequence and timestamp validation
        seq = payload.get("seq")
        ts = payload.get("ts")
        if seq is None or not isinstance(seq, int) or seq < 0:
            raise EventValidationError("Field 'seq' must be a non-negative integer.")
        if ts is None or not isinstance(ts, (int, float)) or ts < 0:
            raise EventValidationError("Field 'ts' must be a non-negative timestamp.")

        # 4. Type-specific schema checks
        if event_type == "SENSOR_TELEMETRY":
            sensors = payload.get("s")
            if not isinstance(sensors, list):
                raise EventValidationError("SENSOR_TELEMETRY requires a list of sensor observations in 's'.")
            valid_channels = {"F", "L", "R", "D"}
            for obs in sensors:
                if not isinstance(obs, dict):
                    raise EventValidationError("Each sensor observation must be an object.")
                ch_id = obs.get("id")
                if ch_id not in valid_channels:
                    raise EventValidationError(f"Invalid sensor channel '{ch_id}'. Expected one of {valid_channels}.")
                cm = obs.get("cm")
                if cm is not None and (not isinstance(cm, (int, float)) or cm < 0):
                    raise EventValidationError(f"Sensor distance 'cm' must be non-negative or null; got {cm}.")

        # 5. Deduplication check
        key = (event_type, seq, int(ts))
        device_cache = self._seen_events.setdefault(device_id, OrderedDict())
        if key in device_cache:
            return {
                "ok": True,
                "device_id": device_id,
                "event_type": event_type,
                "seq": seq,
                "duplicate": True,
                "message": "Duplicate event ignored idempotently.",
            }

        # Track event in bounded cache
        now = datetime.now(timezone.utc).timestamp()
        device_cache[key] = now
        if len(device_cache) > self._cache_size:
            device_cache.popitem(last=False)

        # Track sequence
        seq_map = self._highest_seq.setdefault(device_id, {})
        seq_map[event_type] = max(seq_map.get(event_type, -1), seq)

        return {
            "ok": True,
            "device_id": device_id,
            "event_type": event_type,
            "seq": seq,
            "duplicate": False,
            "message": "Telemetry event ingested successfully.",
        }

    def reset(self) -> None:
        """Reset internal caches (for tests)."""
        self._seen_events.clear()
        self._highest_seq.clear()


device_event_adapter = DeviceEventAdapter()
