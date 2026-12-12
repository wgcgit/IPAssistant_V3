"""M3 选题 Run 层：runs / node_logs / snapshots / topics / rejections 五表。

- 快照不可变：snapshots 无任何更新入口；article_id RESTRICT（被引用文章禁物理删，
  API 层 400 引导；SQLite 无强制，服务层显式检查）。
- 与 M2 同口径：不建复合二级索引（MySQL 9 FK 前缀索引够用，见 0002 说明）；
  TEXT 列不带 server_default。

Revision ID: 0003_m3
Revises: 0002_m2
Create Date: 2026-12-13
"""
import sqlalchemy as sa
from alembic import op

revision = "0003_m3"
down_revision = "0002_m2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "runs",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "profile_id",
            sa.Integer(),
            sa.ForeignKey("profiles.id", ondelete="CASCADE", name="fk_runs_profile_id_profiles"),
            nullable=False,
        ),
        sa.Column("kind", sa.Enum("topic", "script", name="run_kind"), nullable=False, server_default="topic"),
        sa.Column("input_snapshot", sa.JSON(), nullable=False),
        sa.Column(
            "status",
            sa.Enum("queued", "running", "success", "partial", "failed", name="run_status"),
            nullable=False,
            server_default="queued",
        ),
        sa.Column("cancel_requested", sa.SmallInteger(), nullable=False, server_default="0"),
        sa.Column("result", sa.JSON(), nullable=False),
        sa.Column("token_usage", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("low_confidence", sa.SmallInteger(), nullable=False, server_default="0"),
        sa.Column("error_code", sa.String(100), nullable=True),
        sa.Column("started_at", sa.DateTime(), nullable=True),
        sa.Column("finished_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
    )

    op.create_table(
        "node_logs",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "run_id",
            sa.Integer(),
            sa.ForeignKey("runs.id", ondelete="CASCADE", name="fk_node_logs_run_id_runs"),
            nullable=False,
        ),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("node_name", sa.String(50), nullable=False),
        sa.Column(
            "status",
            sa.Enum("pending", "running", "success", "failed", "skipped", name="node_status"),
            nullable=False,
            server_default="pending",
        ),
        sa.Column("retry_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("error", sa.String(300), nullable=True),
        sa.Column("input_ref", sa.JSON(), nullable=True),
        sa.Column("output_ref", sa.JSON(), nullable=True),
        sa.Column("started_at", sa.DateTime(), nullable=True),
        sa.Column("finished_at", sa.DateTime(), nullable=True),
    )

    op.create_table(
        "snapshots",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "run_id",
            sa.Integer(),
            sa.ForeignKey("runs.id", ondelete="CASCADE", name="fk_snapshots_run_id_runs"),
            nullable=False,
        ),
        sa.Column(
            "article_id",
            sa.Integer(),
            sa.ForeignKey("articles.id", ondelete="RESTRICT", name="fk_snapshots_article_id_articles"),
            nullable=False,
        ),
        sa.Column("version_id", sa.Integer(), nullable=True),
        sa.Column("content_copy", sa.Text(), nullable=False),
        sa.Column("article_url", sa.String(500), nullable=False, server_default=""),
        sa.Column("captured_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
    )

    op.create_table(
        "topics",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "profile_id",
            sa.Integer(),
            sa.ForeignKey("profiles.id", ondelete="CASCADE", name="fk_topics_profile_id_profiles"),
            nullable=False,
        ),
        sa.Column(
            "run_id",
            sa.Integer(),
            sa.ForeignKey("runs.id", ondelete="CASCADE", name="fk_topics_run_id_runs"),
            nullable=False,
        ),
        sa.Column(
            "type_id",
            sa.Integer(),
            sa.ForeignKey("article_types.id", ondelete="SET NULL", name="fk_topics_type_id_article_types"),
            nullable=True,
        ),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("claim", sa.String(200), nullable=False),
        sa.Column("titles", sa.JSON(), nullable=False),
        sa.Column("angle", sa.JSON(), nullable=False),
        sa.Column("pain_refs", sa.JSON(), nullable=False),
        sa.Column("ref_snapshots", sa.JSON(), nullable=False),
        sa.Column("scores", sa.JSON(), nullable=False),
        sa.Column("risks", sa.JSON(), nullable=False),
        sa.Column(
            "status",
            sa.Enum("candidate", "blocked", "adopted", name="topic_status"),
            nullable=False,
            server_default="candidate",
        ),
        sa.Column("blocked_reason", sa.String(300), nullable=True),
        sa.Column("generated_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_generated_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.Column(
            "updated_at", sa.DateTime(), nullable=False, server_default=sa.func.now(), onupdate=sa.func.now()
        ),
    )

    op.create_table(
        "rejections",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "profile_id",
            sa.Integer(),
            sa.ForeignKey("profiles.id", ondelete="CASCADE", name="fk_rejections_profile_id_profiles"),
            nullable=False,
        ),
        sa.Column("target_kind", sa.Enum("topic", "script", name="rejection_target_kind"), nullable=False),
        sa.Column("target_id", sa.Integer(), nullable=False),
        sa.Column("target_summary", sa.String(200), nullable=False, server_default=""),
        sa.Column("reason", sa.String(500), nullable=False),
        sa.Column("run_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table("rejections")
    op.drop_table("topics")
    op.drop_table("snapshots")
    op.drop_table("node_logs")
    op.drop_table("runs")
