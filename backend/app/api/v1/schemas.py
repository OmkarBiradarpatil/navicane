from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    email: str
    role: Literal["user", "caregiver"]
    full_name: str
    account_status: str = "active"


class RegisterIn(BaseModel):
    email: str = Field(min_length=5, max_length=320)
    password: str = Field(min_length=8, max_length=128)
    role: Literal["user", "caregiver"] = "user"
    full_name: str = ""

    @field_validator("password")
    @classmethod
    def validate_password_complexity(cls, v: str) -> str:
        classes = 0
        if any(c.islower() for c in v):
            classes += 1
        if any(c.isupper() for c in v):
            classes += 1
        if any(c.isdigit() for c in v):
            classes += 1
        if any(not c.isalnum() for c in v):
            classes += 1
        if classes < 2:
            raise ValueError(
                "Password must contain at least two character classes (uppercase, lowercase, digits, symbols)."
            )
        return v


class LoginIn(BaseModel):
    email: str
    password: str


class DemoLoginIn(BaseModel):
    role: Literal["user", "caregiver"] = "user"



class AuthOut(BaseModel):
    token: str
    refresh_token: str | None = None
    user: UserOut


class RefreshIn(BaseModel):
    refresh_token: str = Field(min_length=16, max_length=256)


class DevicePairIn(BaseModel):
    device_identifier: str = Field(min_length=1, max_length=128)
    label: str = "Navicane Device"


class DeviceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    owner_user_id: str
    device_identifier: str
    label: str
    pairing_status: str
    firmware_version: str | None = None
    last_seen_at: datetime | None = None
    created_at: datetime


class CaregiverInviteIn(BaseModel):
    caregiver_email: str = Field(min_length=5, max_length=320)


class CaregiverInviteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    caregiver_email: str
    invite_code: str
    status: str
    expires_at: datetime


class LocationIn(BaseModel):
    latitude: float
    longitude: float
    accuracy_meters: float | None = None
    captured_at: datetime | None = None
    source: str = "phone_gps"


class LocationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    session_id: str
    latitude: float | None
    longitude: float | None
    accuracy_meters: float | None
    captured_at: datetime | None
    received_at: datetime
    source: str
    freshness: str


class SOSCreateIn(BaseModel):
    device_id: str | None = None
    trigger_source: str = "app"
    idempotency_key: str | None = None
    location: LocationIn | None = None


class SOSSessionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    user_id: str
    device_id: str | None
    trigger_source: str
    emergency_status: str
    sharing_status: str
    location_availability: str
    started_at: datetime
    stopped_at: datetime | None
    next_update_at: datetime | None


class SOSCreateOut(BaseModel):
    created: bool
    session: SOSSessionOut


class SOSStopOut(BaseModel):
    already_stopped: bool
    session: SOSSessionOut


class DeliveryOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    session_id: str
    caregiver_user_id: str | None
    channel: str
    message_type: str
    status: str
    attempt_count: int
    error_category: str | None = None
    last_error: str | None = None
    provider_ref: str | None = None
    attempted_at: datetime | None = None
    completed_at: datetime | None = None
    created_at: datetime


class TelegramLinkIn(BaseModel):
    relationship_id: str


class TelegramLinkOut(BaseModel):
    relationship_id: str
    linking_code: str
    status: str
    expires_at: datetime
    deep_link: str | None = None


class SensorObservationItemIn(BaseModel):
    id: str = Field(min_length=1, max_length=4)
    cm: float | None = None
    q: str = Field(default="OK", max_length=8)
    h: str = Field(default="OK", max_length=8)
    t: int | None = None


class DeviceEventIn(BaseModel):
    model_config = ConfigDict(extra="allow")
    v: int = Field(default=1, ge=1, le=1)
    type: str = Field(min_length=3, max_length=32)
    seq: int = Field(ge=0)
    ts: int = Field(ge=0)
    event_id: str | None = None
    s: list[SensorObservationItemIn] | None = None
    state: str | None = None


class DeviceEventOut(BaseModel):
    ok: bool
    device_id: str
    event_type: str
    seq: int
    duplicate: bool = False
    message: str


class DeviceProvisionIn(BaseModel):
    device_identifier: str = Field(min_length=4, max_length=128)
    label: str = Field(default="My NAVICANE", min_length=1, max_length=120)
    full_name: str = Field(default="NAVICANE User", min_length=1, max_length=160)
    device_secret: str | None = Field(default=None, min_length=16, max_length=256)


class DeviceProvisionOut(BaseModel):
    token: str
    refresh_token: str
    user: UserOut
    device: DeviceOut
    device_secret: str | None = None


_VALID_BLOOD_GROUPS = {"A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "Unknown"}


def _validate_phone_number(value: str | None, *, required: bool) -> str | None:
    if value is None:
        if required:
            raise ValueError("Mobile number is required.")
        return None
    cleaned = value.strip()
    if not cleaned:
        if required:
            raise ValueError("Mobile number is required.")
        return None
    digits = [c for c in cleaned if c.isdigit()]
    if len(digits) < 7 or len(digits) > 15:
        raise ValueError("Mobile number must contain between 7 and 15 digits.")
    allowed = set("0123456789+-() ")
    if any(c not in allowed for c in cleaned):
        raise ValueError("Mobile number contains invalid characters.")
    return cleaned


class EmergencyProfileIn(BaseModel):
    full_name: str = Field(min_length=1, max_length=160)
    blood_group: str = Field(min_length=1, max_length=16)
    primary_contact_name: str = Field(min_length=1, max_length=160)
    primary_contact_phone: str = Field(min_length=7, max_length=32)
    secondary_contact_name: str | None = Field(default=None, max_length=160)
    secondary_contact_phone: str | None = Field(default=None, max_length=32)
    medical_notes: str | None = Field(default=None, max_length=1000)
    caregiver_notes: str | None = Field(default=None, max_length=1000)

    @field_validator("full_name", "primary_contact_name")
    @classmethod
    def strip_required_text(cls, v: str) -> str:
        s = v.strip()
        if not s:
            raise ValueError("Field cannot be blank.")
        return s

    @field_validator("blood_group")
    @classmethod
    def validate_blood_group(cls, v: str) -> str:
        s = v.strip()
        if s not in _VALID_BLOOD_GROUPS:
            raise ValueError(f"Blood group must be one of: {', '.join(sorted(_VALID_BLOOD_GROUPS))}.")
        return s

    @field_validator("primary_contact_phone")
    @classmethod
    def validate_primary_phone(cls, v: str) -> str:
        res = _validate_phone_number(v, required=True)
        assert res is not None
        return res

    @field_validator("secondary_contact_phone")
    @classmethod
    def validate_secondary_phone(cls, v: str | None) -> str | None:
        return _validate_phone_number(v, required=False)


class EmergencyProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    user_id: str
    full_name: str
    blood_group: str
    primary_contact_name: str
    primary_contact_phone: str
    secondary_contact_name: str | None = None
    secondary_contact_phone: str | None = None
    medical_notes: str | None = None
    caregiver_notes: str | None = None
    updated_at: datetime


class TelegramTestAlertIn(BaseModel):
    relationship_id: str | None = None


class TelegramTestAlertOut(BaseModel):
    ok: bool
    delivered_count: int
    failed_count: int
    message: str
    results: list[dict]
