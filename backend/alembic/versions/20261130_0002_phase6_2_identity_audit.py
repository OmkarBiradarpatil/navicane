"""Phase 6.2: add account_status, device last_seen_at, and caregiver relationship lifecycle timestamps

Revision ID: 20261130_0002
Revises: 20261130_0001
Create Date: 2026-11-30
"""
from alembic import op
import sqlalchemy as sa

revision = "20261130_0002"
down_revision = "20261130_0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.add_column(sa.Column("account_status", sa.String(20), nullable=False, server_default="active"))
        batch_op.create_check_constraint(
            "ck_users_account_status",
            "account_status IN ('active', 'suspended', 'disabled')",
        )

    with op.batch_alter_table("devices") as batch_op:
        batch_op.add_column(sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=True))

    with op.batch_alter_table("caregiver_relationships") as batch_op:
        batch_op.add_column(sa.Column("invited_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("caregiver_relationships") as batch_op:
        batch_op.drop_column("revoked_at")
        batch_op.drop_column("accepted_at")
        batch_op.drop_column("invited_at")

    with op.batch_alter_table("devices") as batch_op:
        batch_op.drop_column("last_seen_at")

    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_constraint("ck_users_account_status", type_="check")
        batch_op.drop_column("account_status")
