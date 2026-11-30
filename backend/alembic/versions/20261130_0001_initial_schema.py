"""Initial NAVICANE Phase 6 relational schema

Revision ID: 20261130_0001
Revises:
Create Date: 2026-11-30
"""
from alembic import op
import sqlalchemy as sa

revision = "20261130_0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("email", sa.String(320), nullable=False, unique=True),
        sa.Column("password_hash", sa.String(256), nullable=False),
        sa.Column("role", sa.String(20), nullable=False),
        sa.Column("full_name", sa.String(160), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("role IN ('user', 'caregiver')", name="ck_users_role"),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)

    op.create_table(
        "devices",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("owner_user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("device_identifier", sa.String(128), nullable=False, unique=True),
        sa.Column("label", sa.String(120), nullable=False, server_default="Navicane Device"),
        sa.Column("pairing_status", sa.String(20), nullable=False, server_default="paired"),
        sa.Column("firmware_version", sa.String(64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("pairing_status IN ('paired', 'revoked')", name="ck_devices_pairing_status"),
    )
    op.create_index("ix_devices_owner_user_id", "devices", ["owner_user_id"])

    op.create_table(
        "caregiver_invitations",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("caregiver_email", sa.String(320), nullable=False),
        sa.Column("invite_code", sa.String(32), nullable=False, unique=True),
        sa.Column("status", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('pending', 'accepted', 'revoked', 'expired')", name="ck_invitations_status"),
    )
    op.create_index("ix_caregiver_invitations_user_id", "caregiver_invitations", ["user_id"])

    op.create_table(
        "caregiver_relationships",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("caregiver_user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="active"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "caregiver_user_id", name="uq_caregiver_pair"),
        sa.CheckConstraint("status IN ('active', 'revoked')", name="ck_caregiver_rel_status"),
    )
    op.create_index("ix_caregiver_rel_user_status", "caregiver_relationships", ["user_id", "status"])
    op.create_index("ix_caregiver_rel_cg_status", "caregiver_relationships", ["caregiver_user_id", "status"])

    op.create_table(
        "sos_sessions",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("device_id", sa.String(36), sa.ForeignKey("devices.id", ondelete="SET NULL"), nullable=True),
        sa.Column("trigger_source", sa.String(40), nullable=False, server_default="app"),
        sa.Column("idempotency_key", sa.String(128), nullable=True, unique=True),
        sa.Column("emergency_status", sa.String(40), nullable=False, server_default="STARTING"),
        sa.Column("sharing_status", sa.String(20), nullable=False, server_default="ACTIVE"),
        sa.Column("location_availability", sa.String(20), nullable=False, server_default="UNAVAILABLE"),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("stopped_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("stopped_by_user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("next_update_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "emergency_status IN ('IDLE', 'STARTING', 'ACTIVE', 'ACTIVE_WITH_DEGRADED_LOCATION', 'STOPPING', 'STOPPED')",
            name="ck_sos_emergency_status",
        ),
        sa.CheckConstraint("sharing_status IN ('ACTIVE', 'STOPPED')", name="ck_sos_sharing_status"),
        sa.CheckConstraint("location_availability IN ('AVAILABLE', 'STALE', 'UNAVAILABLE')", name="ck_sos_loc_availability"),
    )
    op.create_index("ix_sos_sessions_user_id", "sos_sessions", ["user_id"])
    op.create_index("ix_sos_user_sharing", "sos_sessions", ["user_id", "sharing_status"])

    op.create_table(
        "location_records",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("session_id", sa.String(36), sa.ForeignKey("sos_sessions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("latitude", sa.Float, nullable=True),
        sa.Column("longitude", sa.Float, nullable=True),
        sa.Column("accuracy_meters", sa.Float, nullable=True),
        sa.Column("captured_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("source", sa.String(40), nullable=False, server_default="phone_gps"),
        sa.Column("freshness", sa.String(20), nullable=False, server_default="UNAVAILABLE"),
        sa.CheckConstraint("freshness IN ('FRESH', 'STALE', 'UNAVAILABLE')", name="ck_location_freshness"),
    )
    op.create_index("ix_location_records_session_id", "location_records", ["session_id"])

    op.create_table(
        "notification_deliveries",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("session_id", sa.String(36), sa.ForeignKey("sos_sessions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("caregiver_user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("channel", sa.String(32), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="PENDING"),
        sa.Column("attempt_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("last_error", sa.Text, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('PENDING', 'SENT', 'FAILED')", name="ck_delivery_status"),
    )
    op.create_index("ix_notification_deliveries_session_id", "notification_deliveries", ["session_id"])

    op.create_table(
        "scheduled_jobs",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("session_id", sa.String(36), sa.ForeignKey("sos_sessions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("job_type", sa.String(40), nullable=False),
        sa.Column("celery_task_id", sa.String(128), nullable=True),
        sa.Column("run_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="PENDING"),
        sa.Column("attempts", sa.Integer, nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('PENDING', 'RUNNING', 'COMPLETED', 'CANCELLED', 'FAILED')", name="ck_jobs_status"),
    )
    op.create_index("ix_scheduled_jobs_session_id", "scheduled_jobs", ["session_id"])
    op.create_index("ix_jobs_status_run_at", "scheduled_jobs", ["status", "run_at"])

    op.create_table(
        "audit_events",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("actor_user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("entity_type", sa.String(64), nullable=False),
        sa.Column("entity_id", sa.String(64), nullable=False),
        sa.Column("action", sa.String(64), nullable=False),
        sa.Column("metadata_json", sa.Text, nullable=False, server_default="{}"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_audit_events_actor_user_id", "audit_events", ["actor_user_id"])
    op.create_index("ix_audit_entity", "audit_events", ["entity_type", "entity_id"])


def downgrade() -> None:
    op.drop_table("audit_events")
    op.drop_table("scheduled_jobs")
    op.drop_table("notification_deliveries")
    op.drop_table("location_records")
    op.drop_table("sos_sessions")
    op.drop_table("caregiver_relationships")
    op.drop_table("caregiver_invitations")
    op.drop_table("devices")
    op.drop_table("users")
