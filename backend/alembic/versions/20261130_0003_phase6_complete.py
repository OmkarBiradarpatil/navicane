"""Phase 6 complete: refresh tokens, SOS transition history, scheduler leases, and delivery tracking

Revision ID: 20261130_0003
Revises: 20261130_0002
Create Date: 2026-11-30
"""
from alembic import op
import sqlalchemy as sa

revision = "20261130_0003"
down_revision = "20261130_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "refresh_tokens",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("token_hash", sa.String(128), nullable=False, unique=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_refresh_tokens_user_id", "refresh_tokens", ["user_id"])

    op.create_table(
        "sos_session_transitions",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("session_id", sa.String(36), sa.ForeignKey("sos_sessions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("from_status", sa.String(40), nullable=False),
        sa.Column("to_status", sa.String(40), nullable=False),
        sa.Column("actor_user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("reason", sa.String(160), nullable=False, server_default=""),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_sos_session_transitions_session_id", "sos_session_transitions", ["session_id"])

    with op.batch_alter_table("notification_deliveries") as batch_op:
        batch_op.add_column(sa.Column("message_type", sa.String(32), nullable=False, server_default="SOS_INITIAL"))
        batch_op.add_column(sa.Column("idempotency_key", sa.String(160), nullable=True))
        batch_op.add_column(sa.Column("error_category", sa.String(64), nullable=True))
        batch_op.add_column(sa.Column("provider_ref", sa.String(128), nullable=True))
        batch_op.add_column(sa.Column("attempted_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.create_unique_constraint("uq_notification_deliveries_idem", ["idempotency_key"])

    with op.batch_alter_table("scheduled_jobs") as batch_op:
        batch_op.add_column(sa.Column("idempotency_key", sa.String(160), nullable=True))
        batch_op.add_column(sa.Column("locked_by", sa.String(128), nullable=True))
        batch_op.add_column(sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column("last_attempted_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column("last_error", sa.Text, nullable=True))
        batch_op.create_unique_constraint("uq_scheduled_jobs_idem", ["idempotency_key"])


def downgrade() -> None:
    with op.batch_alter_table("scheduled_jobs") as batch_op:
        batch_op.drop_constraint("uq_scheduled_jobs_idem", type_="unique")
        batch_op.drop_column("last_error")
        batch_op.drop_column("completed_at")
        batch_op.drop_column("last_attempted_at")
        batch_op.drop_column("locked_until")
        batch_op.drop_column("locked_by")
        batch_op.drop_column("idempotency_key")

    with op.batch_alter_table("notification_deliveries") as batch_op:
        batch_op.drop_constraint("uq_notification_deliveries_idem", type_="unique")
        batch_op.drop_column("completed_at")
        batch_op.drop_column("attempted_at")
        batch_op.drop_column("provider_ref")
        batch_op.drop_column("error_category")
        batch_op.drop_column("idempotency_key")
        batch_op.drop_column("message_type")

    op.drop_table("sos_session_transitions")
    op.drop_table("refresh_tokens")
