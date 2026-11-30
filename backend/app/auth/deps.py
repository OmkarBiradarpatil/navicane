from fastapi import Depends, Header, HTTPException, status
from sqlalchemy.orm import Session
from app.core.config import get_settings
from app.core.security import decode_access_token
from app.db.models import CaregiverRelationship, User
from app.db.session import get_db


def get_current_user(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> User:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")
    token = authorization.removeprefix("Bearer ").strip()
    settings = get_settings()
    claims = decode_access_token(token, settings.auth_secret_key)
    if not claims or not claims.get("sub"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token.")
    user = db.get(User, claims["sub"])
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found.")
    if user.account_status != "active":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is not active.")
    return user


def is_authorized_for_user(db: Session, *, target_user_id: str, actor_user_id: str) -> bool:
    if target_user_id == actor_user_id:
        return True
    rel = (
        db.query(CaregiverRelationship)
        .filter(
            CaregiverRelationship.user_id == target_user_id,
            CaregiverRelationship.caregiver_user_id == actor_user_id,
            CaregiverRelationship.status == "active",
        )
        .first()
    )
    return rel is not None
