"""M5 备选选题库：topics 加归档两列（软删除口径，对齐竞品文章库的「归档/恢复」）。

- 为什么是「归档」而不是物理删：PRD §4.3.5 明写备选选题「可无限次复用生成口播稿，
  无终态」——选题是资产不是垃圾；物理删还会留下 articles.topic_id 孤儿（该列无 FK，
  应用层语义保护），稿子详情页会指向空选题。
- 为什么不复用 status 列：status 已被生命周期占用
  （candidate/blocked/adopted/generating/generated，模型注释里 adopted 原本表示
  「页面未生成」），M4 写入 generating/generated 后该语义已失真 → 归档另立两列，
  与生命周期正交，互不干扰。
- archived 用 INTEGER 0/1（不用 Boolean，与 generated_count 同族；MySQL 无真 bool）。

Revision ID: 0006_m5
Revises: 0005_m5
Create Date: 2026-12-15
"""
import sqlalchemy as sa
from alembic import op

revision = "0006_m5"
down_revision = "0005_m5"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "topics",
        sa.Column("archived", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column("topics", sa.Column("archived_at", sa.DateTime(), nullable=True))


def downgrade() -> None:
    op.drop_column("topics", "archived_at")
    op.drop_column("topics", "archived")
