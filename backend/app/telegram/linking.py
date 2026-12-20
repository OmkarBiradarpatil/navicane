from datetime import datetime, timedelta, timezone
import hashlib
import secrets
from sqlalchemy.orm import Session

from app.audit.service import record_audit_event
from app.core.config import get_settings
from app.db.models import CaregiverRelationship, TelegramLink, TelegramLinkToken, User


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _ensure_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def create_linking_token(
    db: Session,
    *,
    owner_user_id: str,
    relationship_id: str,
) -> tuple[str, TelegramLinkToken, str | None]:
    rel = db.get(CaregiverRelationship, relationship_id)
    if not rel:
        raise ValueError("Caregiver relationship not found.")
    if rel.user_id != owner_user_id:
        raise PermissionError("Not authorized for this caregiver relationship.")
    if rel.status != "active":
        raise ValueError("Caregiver relationship must be active before linking Telegram.")

    existing_link = (
        db.query(TelegramLink)
        .filter(
            TelegramLink.relationship_id == relationship_id,
            TelegramLink.status == "LINKED",
        )
        .first()
    )
    if existing_link:
        raise ValueError(
            "A single Telegram device is already connected. Unlink it first before generating a new link."
        )

    now = datetime.now(timezone.utc)
    # Revoke prior unconsumed LINK_PENDING tokens for this relationship
    (
        db.query(TelegramLinkToken)
        .filter(TelegramLinkToken.relationship_id == relationship_id, TelegramLinkToken.status == "LINK_PENDING")
        .update({"status": "REVOKED"}, synchronize_session=False)
    )

    settings = get_settings()
    raw_token = secrets.token_urlsafe(32)
    token_row = TelegramLinkToken(
        relationship_id=rel.id,
        user_id=rel.user_id,
        caregiver_user_id=rel.caregiver_user_id,
        token_hash=_hash_token(raw_token),
        status="LINK_PENDING",
        expires_at=now + timedelta(minutes=settings.telegram_linking_ttl_minutes),
    )
    db.add(token_row)
    record_audit_event(
        db,
        actor_user_id=owner_user_id,
        entity_type="telegram_link",
        entity_id=rel.id,
        action="TELEGRAM_LINK_TOKEN_CREATED",
    )
    db.commit()
    db.refresh(token_row)

    deep_link = (
        f"https://t.me/{settings.telegram_bot_username}?start={raw_token}"
        if settings.telegram_bot_username
        else None
    )
    return raw_token, token_row, deep_link


def consume_linking_token(
    db: Session,
    *,
    raw_token: str,
    telegram_user_id: str,
    telegram_chat_id: str,
    telegram_username: str | None = None,
) -> tuple[bool, str, TelegramLink | None]:
    clean_token = (raw_token or "").strip()
    if not clean_token:
        return False, "Missing linking code.", None

    now = datetime.now(timezone.utc)
    token_row = db.query(TelegramLinkToken).filter(TelegramLinkToken.token_hash == _hash_token(clean_token)).first()
    if not token_row:
        record_audit_event(
            db,
            actor_user_id=None,
            entity_type="telegram_link",
            entity_id="unknown",
            action="TELEGRAM_LINK_FAILED",
            metadata={"reason": "invalid_token"},
        )
        db.commit()
        return False, "Invalid or unknown linking code.", None

    if token_row.status != "LINK_PENDING":
        record_audit_event(
            db,
            actor_user_id=token_row.caregiver_user_id,
            entity_type="telegram_link",
            entity_id=token_row.relationship_id,
            action="TELEGRAM_LINK_FAILED",
            metadata={"reason": f"token_{token_row.status.lower()}"},
        )
        db.commit()
        return False, "This linking code has already been used or revoked.", None

    if _ensure_utc(token_row.expires_at) < now:
        token_row.status = "EXPIRED"
        record_audit_event(
            db,
            actor_user_id=token_row.caregiver_user_id,
            entity_type="telegram_link",
            entity_id=token_row.relationship_id,
            action="TELEGRAM_LINK_FAILED",
            metadata={"reason": "expired"},
        )
        db.commit()
        return False, "This linking code has expired. Please request a new code from NAVICANE.", None

    rel = db.get(CaregiverRelationship, token_row.relationship_id)
    if not rel or rel.status != "active":
        token_row.status = "REVOKED"
        db.commit()
        return False, "This caregiver relationship is no longer active.", None

    # Prevent binding the same Telegram identity to an unrelated caregiver user
    existing_tg = db.query(TelegramLink).filter(TelegramLink.telegram_user_id == str(telegram_user_id)).first()
    if existing_tg and existing_tg.caregiver_user_id != token_row.caregiver_user_id:
        record_audit_event(
            db,
            actor_user_id=token_row.caregiver_user_id,
            entity_type="telegram_link",
            entity_id=rel.id,
            action="TELEGRAM_LINK_FAILED",
            metadata={"reason": "telegram_identity_bound_to_other_user"},
        )
        db.commit()
        return False, "This Telegram account is already linked to another caregiver account.", None

    # Atomic single-use consumption
    consumed = (
        db.query(TelegramLinkToken)
        .filter(TelegramLinkToken.id == token_row.id, TelegramLinkToken.status == "LINK_PENDING")
        .update({"status": "LINKED", "consumed_at": now}, synchronize_session=False)
    )
    if consumed != 1:
        db.rollback()
        return False, "This linking code was already consumed.", None

    link = db.query(TelegramLink).filter(TelegramLink.relationship_id == rel.id).first()
    if link and link.status == "LINKED":
        db.rollback()
        return False, "This caregiver slot is already connected to a single Telegram device.", None
    if link:
        link.telegram_user_id = str(telegram_user_id)
        link.telegram_chat_id = str(telegram_chat_id)
        link.telegram_username = telegram_username
        link.status = "LINKED"
        link.linked_at = now
        link.unlinked_at = None
    else:
        link = TelegramLink(
            relationship_id=rel.id,
            caregiver_user_id=rel.caregiver_user_id,
            telegram_user_id=str(telegram_user_id),
            telegram_chat_id=str(telegram_chat_id),
            telegram_username=telegram_username,
            status="LINKED",
            linked_at=now,
        )
        db.add(link)

    record_audit_event(
        db,
        actor_user_id=rel.caregiver_user_id,
        entity_type="telegram_link",
        entity_id=rel.id,
        action="TELEGRAM_LINKED",
    )
    if telegram_username:
        cg_user = db.get(User, rel.caregiver_user_id)
        if (
            cg_user
            and cg_user.email.endswith("@telegram.navicane.local")
            and cg_user.full_name == "Telegram Caregiver"
        ):
            cg_user.full_name = telegram_username
    db.commit()
    db.refresh(link)
    return True, "Telegram account linked to NAVICANE caregiver alerts.", link


def unlink_telegram(db: Session, *, actor_user_id: str, relationship_id: str) -> TelegramLink | None:
    rel = db.get(CaregiverRelationship, relationship_id)
    if not rel:
        raise ValueError("Caregiver relationship not found.")
    if actor_user_id not in (rel.user_id, rel.caregiver_user_id):
        raise PermissionError("Not authorized to unlink this relationship.")

    now = datetime.now(timezone.utc)
    (
        db.query(TelegramLinkToken)
        .filter(TelegramLinkToken.relationship_id == relationship_id, TelegramLinkToken.status == "LINK_PENDING")
        .update({"status": "REVOKED"}, synchronize_session=False)
    )

    link = db.query(TelegramLink).filter(TelegramLink.relationship_id == relationship_id).first()
    if link and link.status == "LINKED":
        link.status = "UNLINKED"
        link.unlinked_at = now
    record_audit_event(
        db,
        actor_user_id=actor_user_id,
        entity_type="telegram_link",
        entity_id=relationship_id,
        action="TELEGRAM_UNLINKED",
    )
    db.commit()
    return link


def revoke_telegram_for_relationship(db: Session, *, relationship_id: str) -> None:
    now = datetime.now(timezone.utc)
    (
        db.query(TelegramLinkToken)
        .filter(TelegramLinkToken.relationship_id == relationship_id, TelegramLinkToken.status == "LINK_PENDING")
        .update({"status": "REVOKED"}, synchronize_session=False)
    )
    (
        db.query(TelegramLink)
        .filter(TelegramLink.relationship_id == relationship_id, TelegramLink.status == "LINKED")
        .update({"status": "REVOKED", "unlinked_at": now, "updated_at": now}, synchronize_session=False)
    )
