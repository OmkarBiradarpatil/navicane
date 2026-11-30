"""Phase 7: add Telegram caregiver linking tokens, verified links, and update idempotency receipts

Revision ID: 20261130_0004
Revises: 20261130_0003
Create Date: 2026-11-30
"""
from alembic import op
import sqlalchemy as sa

revision = "20261130_0004"
down_revision = "20261130_0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "telegram_link_tokens",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("relationship_id", sa.String(36), sa.ForeignKey("caregiver_relationships.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("caregiver_user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("token_hash", sa.String(128), nullable=False, unique=True),
        sa.Column("status", sa.String(20), nullable=False, server_default="LINK_PENDING"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('LINK_PENDING', 'LINKED', 'EXPIRED', 'REVOKED')", name="ck_tg_token_status"),
    )
    op.create_index("ix_telegram_link_tokens_relationship_id", "telegram_link_tokens", ["relationship_id"])

    op.create_table(
        "telegram_links",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("relationship_id", sa.String(36), sa.ForeignKey("caregiver_relationships.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("caregiver_user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("telegram_user_id", sa.String(64), nullable=False, unique=True),
        sa.Column("telegram_chat_id", sa.String(64), nullable=False),
        sa.Column("telegram_username", sa.String(128), nullable=True),
        sa.Column("status", sa.String(20), nullable=False, server_default="LINKED"),
        sa.Column("linked_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("unlinked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("status IN ('LINKED', 'UNLINKED', 'REVOKED')", name="ck_tg_link_status"),
    )
    op.create_index("ix_telegram_links_caregiver_user_id", "telegram_links", ["caregiver_user_id"])
    op.create_index("ix_telegram_links_telegram_user_id", "telegram_links", ["telegram_user_id"], unique=True)

    op.create_table(
        "telegram_update_receipts",
        sa.Column("update_id", sa.Integer, primary_key=True),
        sa.Column("processed_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("telegram_update_receipts")
    op.drop_table("telegram_links")
    op.drop_table("telegram_link_tokens")
