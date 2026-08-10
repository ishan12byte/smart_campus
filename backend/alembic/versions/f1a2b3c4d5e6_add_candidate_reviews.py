"""add candidate reviews feedback table

Revision ID: f1a2b3c4d5e6
Revises: e8a1b2c3d4f5
Create Date: 2026-12-09 23:55:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "f1a2b3c4d5e6"
down_revision: Union[str, Sequence[str], None] = "e8a1b2c3d4f5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "candidate_reviews",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("incident_id", sa.Integer(), nullable=False),
        sa.Column("candidate_incident_id", sa.Integer(), nullable=False),
        sa.Column("reviewer_user_id", sa.Integer(), nullable=False),
        sa.Column("ai_decision", sa.String(), nullable=False),
        sa.Column("ai_score", sa.Float(), nullable=False),
        sa.Column("outcome", sa.String(), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["candidate_incident_id"], ["incidents.id"]),
        sa.ForeignKeyConstraint(["incident_id"], ["incidents.id"]),
        sa.ForeignKeyConstraint(["reviewer_user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_candidate_reviews_candidate_incident_id"), "candidate_reviews", ["candidate_incident_id"], unique=False)
    op.create_index(op.f("ix_candidate_reviews_id"), "candidate_reviews", ["id"], unique=False)
    op.create_index(op.f("ix_candidate_reviews_incident_id"), "candidate_reviews", ["incident_id"], unique=False)
    op.create_index(op.f("ix_candidate_reviews_reviewer_user_id"), "candidate_reviews", ["reviewer_user_id"], unique=False)


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(op.f("ix_candidate_reviews_reviewer_user_id"), table_name="candidate_reviews")
    op.drop_index(op.f("ix_candidate_reviews_incident_id"), table_name="candidate_reviews")
    op.drop_index(op.f("ix_candidate_reviews_id"), table_name="candidate_reviews")
    op.drop_index(op.f("ix_candidate_reviews_candidate_incident_id"), table_name="candidate_reviews")
    op.drop_table("candidate_reviews")
