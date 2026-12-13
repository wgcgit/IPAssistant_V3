"""M5 备选库与发布回流：articles.run_id 补列（写稿 run 回填，P11/P18 参考文章链路）。

- 无 FK 的 INTEGER NULL（先例=articles.topic_id）：runs 行永不删除，快照/稿件引用
  语义由应用层维护；无 FK 则 downgrade 对称删列零风险（M1 教训：MySQL FK 自动
  索引会卡 downgrade）。
- 存量 generated 行（0005 之前落库的）run_id 为 NULL → refs API 返回 items:[]（规格拍板⑦）。

Revision ID: 0005_m5
Revises: 0004_m4
Create Date: 2026-12-13
"""
import sqlalchemy as sa
from alembic import op

revision = "0005_m5"
down_revision = "0004_m4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("articles", sa.Column("run_id", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("articles", "run_id")
