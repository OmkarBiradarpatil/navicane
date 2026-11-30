"""
Isolated Hardware/BLE Event Ingestion Adapter (Phase 6 boundary).

Developer A owns Phases 1-5 (BLE UUIDs, GATT characteristics, device identity
format, event payload schema, sequence numbers, and ack semantics).
Until that contract is frozen in docs/BLE_PROTOCOL.md, hardware event ingestion
is intentionally gated behind ContractNotFrozenError (HTTP 501).
"""
from dataclasses import dataclass
from typing import Any


class ContractNotFrozenError(Exception):
    """Raised when attempting physical device ingestion before Dev A freezes the contract."""


@dataclass(frozen=True)
class PendingContractRequirements:
    required_fields: tuple[str, ...] = (
        "schemaVersion",
        "deviceId",
        "eventId",
        "sequence",
        "eventType",
        "occurredAt",
        "firmwareVersion",
    )
    missing_decisions: tuple[str, ...] = (
        "BLE GATT Service and Characteristic UUIDs",
        "Device identity format and pairing/bonding policy",
        "Frozen event payload schema and sequence/ack semantics",
    )


class DeviceEventAdapter:
    def ingest_event(self, *, device_id: str, payload: dict[str, Any]) -> None:
        raise ContractNotFrozenError(
            "BLOCKED — DEVELOPER A CONTRACT PENDING: "
            "Hardware device event ingestion requires frozen BLE/device event contract."
        )
