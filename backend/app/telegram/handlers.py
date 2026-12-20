from sqlalchemy.orm import Session

from app.audit.service import record_audit_event
from app.db.models import (
    CaregiverRelationship,
    LocationRecord,
    SOSSession,
    TelegramLink,
    TelegramUpdateReceipt,
    User,
)
from app.sos.state_machine import stop_location_sharing
from app.telegram.client import TelegramBotClient
from app.telegram.dispatcher import get_bot_client
from app.telegram.formatter import build_sos_inline_keyboard, format_help_message, format_sos_notification
from app.telegram.linking import consume_linking_token


def _resolve_authorized_link(db: Session, *, telegram_user_id: str, telegram_chat_id: str) -> tuple[TelegramLink | None, CaregiverRelationship | None]:
    link = (
        db.query(TelegramLink)
        .filter(
            TelegramLink.telegram_user_id == str(telegram_user_id),
            TelegramLink.telegram_chat_id == str(telegram_chat_id),
            TelegramLink.status == "LINKED",
        )
        .first()
    )
    if not link:
        return None, None
    rel = (
        db.query(CaregiverRelationship)
        .filter(CaregiverRelationship.id == link.relationship_id, CaregiverRelationship.status == "active")
        .first()
    )
    if not rel:
        return None, None
    return link, rel


def _latest_session_for_relationship(db: Session, *, rel: CaregiverRelationship, session_id: str | None = None) -> SOSSession | None:
    q = db.query(SOSSession).filter(SOSSession.user_id == rel.user_id)
    if session_id:
        q = q.filter(SOSSession.id == session_id)
    else:
        q = q.order_by(SOSSession.started_at.desc())
    return q.first()


def process_telegram_update(db: Session, *, update: dict, bot_client: TelegramBotClient | None = None) -> dict:
    """
    Process a Telegram Bot API Update idempotently and enforce backend authorization
    on every command and inline callback query.
    """
    client = bot_client or get_bot_client()
    update_id = update.get("update_id")
    if isinstance(update_id, int):
        if db.get(TelegramUpdateReceipt, update_id):
            return {"ok": True, "duplicate": True}
        db.add(TelegramUpdateReceipt(update_id=update_id))
        db.commit()

    if "callback_query" in update:
        cq = update["callback_query"] or {}
        cq_id = str(cq.get("id") or "")
        from_user = cq.get("from") or {}
        msg = cq.get("message") or {}
        chat = msg.get("chat") or {}
        tg_user_id = str(from_user.get("id") or "")
        tg_chat_id = str(chat.get("id") or "")
        data = str(cq.get("data") or "")

        action, _, session_id = data.partition(":")
        link, rel = _resolve_authorized_link(db, telegram_user_id=tg_user_id, telegram_chat_id=tg_chat_id)
        if not link or not rel:
            record_audit_event(
                db,
                actor_user_id=None,
                entity_type="telegram_callback",
                entity_id=session_id or "unknown",
                action="TELEGRAM_AUTHZ_DENIED",
                metadata={"action": action},
            )
            db.commit()
            if cq_id and client.is_configured():
                client.answer_callback_query(callback_query_id=cq_id, text="Unauthorized or unlinked caregiver.")
            return {"ok": False, "reason": "unauthorized"}

        session = _latest_session_for_relationship(db, rel=rel, session_id=session_id or None)
        if not session:
            if cq_id and client.is_configured():
                client.answer_callback_query(callback_query_id=cq_id, text="SOS session not found or unauthorized.")
            return {"ok": False, "reason": "not_found"}

        if action == "stop":
            already_stopped, updated = stop_location_sharing(db, session=session, actor_user_id=rel.caregiver_user_id)
            reply = (
                "Location sharing was already stopped for this SOS session."
                if already_stopped
                else "Location sharing stopped. No further scheduled location updates will be sent. Emergency record remains active."
            )
            if cq_id and client.is_configured():
                client.answer_callback_query(callback_query_id=cq_id, text="Location sharing stopped.")
            if client.is_configured():
                client.send_message(chat_id=tg_chat_id, text=reply)
            return {"ok": True, "action": "stop", "already_stopped": already_stopped, "session_id": updated.id}

        if action in ("status", "location"):
            owner = db.get(User, session.user_id)
            loc = (
                db.query(LocationRecord)
                .filter(LocationRecord.session_id == session.id)
                .order_by(LocationRecord.received_at.desc())
                .first()
            )
            loc_dict = (
                {
                    "latitude": loc.latitude,
                    "longitude": loc.longitude,
                    "accuracy_meters": loc.accuracy_meters,
                    "captured_at": loc.captured_at,
                    "freshness": loc.freshness,
                }
                if loc
                else None
            )
            heading = "NAVICANE SOS STATUS" if action == "status" else "NAVICANE LATEST LOCATION"
            text = format_sos_notification(
                heading=heading,
                user_display_name=owner.full_name or owner.email if owner else "NAVICANE User",
                session_id=session.id,
                emergency_status=session.emergency_status,
                sharing_status=session.sharing_status,
                started_at=session.started_at,
                location=loc_dict,
            )
            if cq_id and client.is_configured():
                client.answer_callback_query(callback_query_id=cq_id, text="Updated.")
            if client.is_configured():
                client.send_message(
                    chat_id=tg_chat_id,
                    text=text,
                    reply_markup=build_sos_inline_keyboard(session.id, sharing_active=(session.sharing_status == "ACTIVE")),
                )
            return {"ok": True, "action": action, "session_id": session.id}

        return {"ok": False, "reason": "unknown_callback"}

    message = update.get("message") or {}
    text = str(message.get("text") or "").strip()
    from_user = message.get("from") or {}
    chat = message.get("chat") or {}
    tg_user_id = str(from_user.get("id") or "")
    tg_chat_id = str(chat.get("id") or "")
    tg_display_name = " ".join(
        part.strip()
        for part in [from_user.get("first_name") or "", from_user.get("last_name") or ""]
        if part and part.strip()
    )
    tg_username = from_user.get("username") or (tg_display_name or None)

    if not text or not tg_user_id or not tg_chat_id:
        return {"ok": True, "ignored": True}

    parts = text.split(maxsplit=1)
    cmd = parts[0].split("@")[0].lower()
    arg = parts[1].strip() if len(parts) > 1 else ""

    if cmd == "/start":
        if arg:
            ok, msg_text, _ = consume_linking_token(
                db,
                raw_token=arg,
                telegram_user_id=tg_user_id,
                telegram_chat_id=tg_chat_id,
                telegram_username=tg_username,
            )
            if client.is_configured():
                client.send_message(chat_id=tg_chat_id, text=msg_text)
            return {"ok": ok, "command": "/start", "linked": ok}
        link, rel = _resolve_authorized_link(db, telegram_user_id=tg_user_id, telegram_chat_id=tg_chat_id)
        intro = (
            "Welcome to NAVICANE Caregiver Bot. Your Telegram account is LINKED.\nUse /status, /location, /stop, or /help."
            if (link and rel)
            else "Welcome to NAVICANE Caregiver Bot.\nYour account is NOT_LINKED. Ask your NAVICANE user to generate a linking link from Caregivers."
        )
        if client.is_configured():
            client.send_message(chat_id=tg_chat_id, text=intro)
        return {"ok": True, "command": "/start", "linked": bool(link and rel)}

    if cmd == "/help":
        if client.is_configured():
            client.send_message(chat_id=tg_chat_id, text=format_help_message())
        return {"ok": True, "command": "/help"}

    # All operational commands require an active linked caregiver relationship
    link, rel = _resolve_authorized_link(db, telegram_user_id=tg_user_id, telegram_chat_id=tg_chat_id)
    if not link or not rel:
        record_audit_event(
            db,
            actor_user_id=None,
            entity_type="telegram_command",
            entity_id=cmd[:64],
            action="TELEGRAM_AUTHZ_DENIED",
        )
        db.commit()
        if client.is_configured():
            client.send_message(chat_id=tg_chat_id, text="Unauthorized: your Telegram account is not actively linked.")
        return {"ok": False, "command": cmd, "reason": "unauthorized"}

    session = _latest_session_for_relationship(db, rel=rel)
    if not session:
        if client.is_configured():
            client.send_message(chat_id=tg_chat_id, text="No SOS sessions found for your linked user.")
        return {"ok": True, "command": cmd, "session_found": False}

    if cmd == "/stop":
        already_stopped, updated = stop_location_sharing(db, session=session, actor_user_id=rel.caregiver_user_id)
        reply = (
            "Location sharing was already stopped for this SOS session."
            if already_stopped
            else "Location sharing stopped. No further scheduled location updates will be sent. Emergency record remains active."
        )
        if client.is_configured():
            client.send_message(chat_id=tg_chat_id, text=reply)
        return {"ok": True, "command": "/stop", "already_stopped": already_stopped, "session_id": updated.id}

    if cmd in ("/status", "/location"):
        owner = db.get(User, session.user_id)
        loc = (
            db.query(LocationRecord)
            .filter(LocationRecord.session_id == session.id)
            .order_by(LocationRecord.received_at.desc())
            .first()
        )
        loc_dict = (
            {
                "latitude": loc.latitude,
                "longitude": loc.longitude,
                "accuracy_meters": loc.accuracy_meters,
                "captured_at": loc.captured_at,
                "freshness": loc.freshness,
            }
            if loc
            else None
        )
        heading = "NAVICANE SOS STATUS" if cmd == "/status" else "NAVICANE LATEST LOCATION"
        out_text = format_sos_notification(
            heading=heading,
            user_display_name=owner.full_name or owner.email if owner else "NAVICANE User",
            session_id=session.id,
            emergency_status=session.emergency_status,
            sharing_status=session.sharing_status,
            started_at=session.started_at,
            location=loc_dict,
        )
        if client.is_configured():
            client.send_message(
                chat_id=tg_chat_id,
                text=out_text,
                reply_markup=build_sos_inline_keyboard(session.id, sharing_active=(session.sharing_status == "ACTIVE")),
            )
        return {"ok": True, "command": cmd, "session_id": session.id}

    return {"ok": True, "ignored": True}
