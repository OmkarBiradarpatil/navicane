"""Add device_secret_hash to devices and emergency_profiles table

Revision ID: 20261218_0005
Revises: 20261130_0004
Create Date: 2026-12-18
"""
from alembic import op
import sqlalchemy as sa

revision = "20261218_0005"
down_revision = "20261130_0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("devices", sa.Column("device_secret_hash", sa.String(128), nullable=True))

    op.create_table(
        "emergency_profiles",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("full_name", sa.String(160), nullable=False),
        sa.Column("blood_group", sa.String(16), nullable=False),
        sa.Column("primary_contact_name", sa.String(160), nullable=False),
        sa.Column("primary_contact_phone", sa.String(32), nullable=False),
        sa.Column("secondary_contact_name", sa.String(160), nullable=True),
        sa.Column("secondary_contact_phone", sa.String(32), nullable=True),
        sa.Column("medical_notes", sa.Text, nullable=True),
        sa.Column("caregiver_notes", sa.Text, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_emergency_profiles_user_id", "emergency_profiles", ["user_id"], unique=True)


def downgrade() -> None:
    op.drop_index("ix_emergency_profiles_user_id", table_name="emergency_profiles")
    op.drop_table("emergency_profiles")
    op.drop_column("devices", "device_secret_hash")
