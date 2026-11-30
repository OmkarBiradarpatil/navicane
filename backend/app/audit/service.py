import json
from typing import Any
from sqlalchemy.orm import Session
from app.db.models import AuditEvent


def record_audit_event(
    db: Session,
    *,
    actor_user_id: str | None,
    entity_type: str,
    entity_id: str,
    action: str,
    metadata: dict[str, Any] | None = None,
) -> AuditEvent:
    event = AuditEvent(
        actor_user_id=actor_user_id,
        entity_type=entity_type,
        entity_id=entity_id,
        action=action,
        metadata_json=json.dumps(metadata or {}),
    )
    db.add(event)
    return event
