from datetime import datetime, timezone
from sqlalchemy.orm import Session

from app.audit.service import record_audit_event
from app.core.config import get_settings
from app.db.models import (
    CaregiverRelationship,
    Device,
    LocationRecord,
    NotificationDelivery,
    SOSSession,
    TelegramLink,
    User,
)
from app.sos.state_machine import can_dispatch_scheduled_update
from app.telegram.client import TelegramBotClient
from app.telegram.formatter import build_sos_inline_keyboard, format_sos_notification


def get_bot_client() -> TelegramBotClient:
    settings = get_settings()
    if not settings.telegram_enabled or not settings.telegram_bot_token:
        return TelegramBotClient(bot_token="")
    return TelegramBotClient(bot_token=settings.telegram_bot_token)


def dispatch_pending_deliveries_for_session(
    db: Session,
    *,
    session_id: str,
    bot_client: TelegramBotClient | None = None,
) -> list[NotificationDelivery]:
    """
    Dispatch PENDING Telegram NotificationDelivery records for an SOS session.
    - Never sends to revoked/unlinked caregivers.
    - Re-checks can_dispatch_scheduled_update before any LOCATION_UPDATE send.
    - Marks SENT only after Telegram API confirms delivery with a message_id.
    """
    client = bot_client or get_bot_client()
    session = db.get(SOSSession, session_id)
    if not session:
        return []

    pending = (
        db.query(NotificationDelivery)
        .filter(
            NotificationDelivery.session_id == session_id,
            NotificationDelivery.channel == "telegram",
            NotificationDelivery.status == "PENDING",
        )
        .all()
    )
    if not pending:
        return []

    owner = db.get(User, session.user_id)
    device = db.get(Device, session.device_id) if session.device_id else None
    latest_loc = (
        db.query(LocationRecord)
        .filter(LocationRecord.session_id == session_id)
        .order_by(LocationRecord.received_at.desc())
        .first()
    )
    loc_dict = (
        {
            "latitude": latest_loc.latitude,
            "longitude": latest_loc.longitude,
            "accuracy_meters": latest_loc.accuracy_meters,
            "captured_at": latest_loc.captured_at,
            "freshness": latest_loc.freshness,
        }
        if latest_loc
        else None
    )

    now = datetime.now(timezone.utc)
    results: list[NotificationDelivery] = []

    for delivery in pending:
        if delivery.message_type == "LOCATION_UPDATE" and not can_dispatch_scheduled_update(db, session_id):
            delivery.status = "FAILED"
            delivery.error_category = "sharing_stopped"
            delivery.last_error = "Location sharing was stopped before dispatch."
            delivery.attempted_at = now
            results.append(delivery)
            continue

        rel = (
            db.query(CaregiverRelationship)
            .filter(
                CaregiverRelationship.user_id == session.user_id,
                CaregiverRelationship.caregiver_user_id == delivery.caregiver_user_id,
                CaregiverRelationship.status == "active",
            )
            .first()
        )
        tg_link = (
            db.query(TelegramLink)
            .filter(
                TelegramLink.relationship_id == rel.id,
                TelegramLink.status == "LINKED",
            )
            .first()
            if rel
            else None
        )
        if not rel or not tg_link:
            delivery.status = "FAILED"
            delivery.error_category = "caregiver_unlinked_or_revoked"
            delivery.last_error = "Caregiver is not actively linked to Telegram."
            delivery.attempted_at = now
            results.append(delivery)
            continue

        if not client.is_configured():
            delivery.error_category = "telegram_not_configured"
            delivery.last_error = "Telegram bot is disabled or token is missing."
            results.append(delivery)
            continue

        is_demo = (session.trigger_source == "virtual_device_lab") or (owner and "demo" in owner.email.lower())
        demo_tag = " [DEMO TEST]" if is_demo else ""
        heading = (
            f"NAVICANE EMERGENCY ALERT{demo_tag}"
            if delivery.message_type == "SOS_INITIAL"
            else f"NAVICANE LOCATION UPDATE{demo_tag}"
        )
        text = format_sos_notification(
            heading=heading,
            user_display_name=owner.full_name or owner.email if owner else "NAVICANE User",
            session_id=session.id,
            emergency_status=session.emergency_status,
            sharing_status=session.sharing_status,
            started_at=session.started_at,
            device_label=device.label if device else None,
            location=loc_dict,
        )
        kb = build_sos_inline_keyboard(session.id, sharing_active=(session.sharing_status == "ACTIVE"))

        delivery.attempted_at = now
        delivery.attempt_count += 1
        resp = client.send_message(chat_id=tg_link.telegram_chat_id, text=text, reply_markup=kb)

        if resp.get("ok"):
            msg_id = (resp.get("result") or {}).get("message_id")
            delivery.status = "SENT"
            delivery.provider_ref = str(msg_id) if msg_id is not None else None
            delivery.completed_at = datetime.now(timezone.utc)
            delivery.error_category = None
            delivery.last_error = None
            record_audit_event(
                db,
                actor_user_id=delivery.caregiver_user_id,
                entity_type="notification_delivery",
                entity_id=delivery.id,
                action="TELEGRAM_DELIVERY_SENT",
                metadata={"session_id": session.id, "message_type": delivery.message_type},
            )
        else:
            delivery.status = "FAILED"
            delivery.error_category = resp.get("error_category", "telegram_error")
            delivery.last_error = resp.get("description", "Telegram delivery failed.")
            record_audit_event(
                db,
                actor_user_id=delivery.caregiver_user_id,
                entity_type="notification_delivery",
                entity_id=delivery.id,
                action="TELEGRAM_DELIVERY_FAILED",
                metadata={"session_id": session.id, "error_category": delivery.error_category},
            )
        results.append(delivery)

    db.commit()
    return results
