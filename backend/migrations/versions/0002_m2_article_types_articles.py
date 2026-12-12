"""M2 语料库：article_types（类型标签）+ articles（统一文章实体）。

- article_types：profile 内 name 唯一；status ENUM(active, inactive)。
- articles：origin ENUM(history, competitor, generated)——M2 只写前两个，
  generated 专用列（topic_id/current_version_id/published_at）先占位不启用。
- 历史/竞品单版本就地改：本迁移不建 article_version 表（推迟到 M4，验收 §7-17）。
- 拆解列：deconstruct JSON + status/queued/error 三列（执行模型见规格 §4.2）。
- 不建复合二级索引：MySQL 9 对 FK 列自动维护索引（profile_id 前缀可满足本模块全部
  查询路径），显式复合索引与 FK 索引管理互相干扰（实测 downgrade 被 1553/1091 卡死、
  部分索引静默消失）；个人规模数据量下无性能诉求。

Revision ID: 0002_m2
Revises: 0001_m1
Create Date: 2026-12-13
"""
import sqlalchemy as sa
from alembic import op

revision = "0002_m2"
down_revision = "0001_m1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "article_types",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "profile_id",
            sa.Integer(),
            sa.ForeignKey("profiles.id", ondelete="CASCADE", name="fk_article_types_profile_id_profiles"),
            nullable=False,
        ),
        sa.Column("name", sa.String(20), nullable=False),
        sa.Column("remark", sa.String(100), nullable=False, server_default=""),
        sa.Column(
            "status",
            sa.Enum("active", "inactive", name="article_type_status"),
            nullable=False,
            server_default="active",
        ),
        sa.Column("ext_config", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.Column(
            "updated_at", sa.DateTime(), nullable=False, server_default=sa.func.now(), onupdate=sa.func.now()
        ),
        sa.UniqueConstraint("profile_id", "name", name="uq_article_type_profile_name"),
    )

    op.create_table(
        "articles",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "profile_id",
            sa.Integer(),
            sa.ForeignKey("profiles.id", ondelete="CASCADE", name="fk_articles_profile_id_profiles"),
            nullable=False,
        ),
        sa.Column(
            "origin",
            sa.Enum("history", "competitor", "generated", name="article_origin"),
            nullable=False,
        ),
        sa.Column(
            "type_id",
            sa.Integer(),
            sa.ForeignKey("article_types.id", ondelete="SET NULL", name="fk_articles_type_id_article_types"),
            nullable=True,
        ),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("source_url", sa.String(500), nullable=False, server_default=""),
        sa.Column("account_name", sa.String(100), nullable=False, server_default=""),
        sa.Column("metrics", sa.JSON(), nullable=False),
        sa.Column("published_date", sa.Date(), nullable=True),
        sa.Column("word_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("est_duration_sec", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("deconstruct", sa.JSON(), nullable=True),
        sa.Column(
            "deconstruct_status",
            sa.Enum("pending", "running", "done", "failed", name="deconstruct_status"),
            nullable=False,
            server_default="pending",
        ),
        sa.Column("deconstruct_queued", sa.SmallInteger(), nullable=False, server_default="0"),
        sa.Column("deconstruct_error", sa.String(200), nullable=True),
        sa.Column("topic_id", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(20), nullable=False, server_default="published"),
        sa.Column("current_version_id", sa.Integer(), nullable=True),
        sa.Column("published_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.Column(
            "updated_at", sa.DateTime(), nullable=False, server_default=sa.func.now(), onupdate=sa.func.now()
        ),
    )
    # 有意不建复合二级索引：FK 前缀索引已覆盖本模块查询（见文件头说明）


def downgrade() -> None:
    op.drop_table("articles")
    op.drop_table("article_types")
