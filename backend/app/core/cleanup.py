from datetime import datetime, timedelta, timezone
from sqlalchemy.orm import Session
from app.core.config import get_settings
from app.db.models import LocationRecord, SOSSession, TelegramLinkToken


def cleanup_expired_telegram_tokens(db: Session) -> int:
    """
    Delete TelegramLinkToken rows where status is LINKED, EXPIRED, or REVOKED and created_at
    is older than the configured cleanup window. Active LINK_PENDING tokens are retained
    until their expiry/usage lifecycle completes.
    """
    settings = get_settings()
    cutoff = datetime.now(timezone.utc) - timedelta(hours=settings.expired_token_cleanup_hours)
    deleted = (
        db.query(TelegramLinkToken)
        .filter(
            TelegramLinkToken.status.in_(["LINKED", "EXPIRED", "REVOKED"]),
            TelegramLinkToken.created_at <= cutoff,
        )
        .delete(synchronize_session=False)
    )
    db.commit()
    db.expire_all()
    return deleted


def cleanup_expired_location_records(db: Session) -> int:
    """
    Privacy-preserving data retention:
    Delete LocationRecord entries that belong to sessions where location sharing is STOPPED
    and the records are older than location_retention_days (default 90 days).
    Active SOS session locations are NEVER deleted.
    """
    settings = get_settings()
    cutoff = datetime.now(timezone.utc) - timedelta(days=settings.location_retention_days)
    stopped_ids = [
        row[0]
        for row in db.query(SOSSession.id).filter(SOSSession.sharing_status == "STOPPED").all()
    ]
    if not stopped_ids:
        return 0
    deleted = (
        db.query(LocationRecord)
        .filter(
            LocationRecord.session_id.in_(stopped_ids),
            LocationRecord.received_at <= cutoff,
        )
        .delete(synchronize_session=False)
    )
    db.commit()
    db.expire_all()
    return deleted
