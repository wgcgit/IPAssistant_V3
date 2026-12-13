"""M4 写稿 Run 层：article_versions / prompt_cards 两表。

- article_version：仅 origin=generated 的备选稿有版本（PRD §3.2：修订即新版本、
  旧版本不可变）。UNIQUE(article_id, version_no) 以 FK 列打头——MySQL 直接复用作
  FK 索引（业务唯一性约束，非查询二级索引，与 0002「不建复合二级索引」教训不冲突；
  downgrade 先删 UNIQUE 再删表，无 FK 卡死路径）。
- prompt_card：按版本关联（version 删卡随之 CASCADE）；本期数据在 package 落，
  页面（P19 提词卡）M5 出。
- 与 0002/0003 同口径：TEXT 不带 server_default；状态/枚举语义 VARCHAR + 注释定取值域。

Revision ID: 0004_m4
Revises: 0003_m3
Create Date: 2026-12-13
"""
import sqlalchemy as sa
from alembic import op

revision = "0004_m4"
down_revision = "0003_m3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 稿件编号（规格拍板⑭）：generated 专用、档案内自增，展示 S-{script_no:03d}
    op.add_column(
        "articles",
        sa.Column("script_no", sa.Integer(), nullable=True),
    )
    op.create_table(
        "article_versions",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "article_id",
            sa.Integer(),
            sa.ForeignKey("articles.id", ondelete="CASCADE", name="fk_article_versions_article_id_articles"),
            nullable=False,
        ),
        # v1 起；修订即新版本（M5 启用修订），旧版本不可变（无 UPDATE 入口）
        sa.Column("version_no", sa.SmallInteger(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("paragraphs", sa.JSON(), nullable=False),  # [{label, text, seconds}] 六段
        sa.Column("word_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("est_duration_sec", sa.Integer(), nullable=False, server_default="0"),
        # {sentence_overrun_rate, formal_word_hits, reuse_rate, timing_ok, deviation}
        sa.Column("indicator", sa.JSON(), nullable=False),
        sa.Column("structure_type", sa.String(20), nullable=False, server_default=""),
        sa.Column("structure_reason", sa.String(300), nullable=True),
        sa.Column("timing_ok", sa.SmallInteger(), nullable=False, server_default="1"),
        sa.Column("created_by", sa.String(10), nullable=False, server_default="system"),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("article_id", "version_no", name="uq_article_versions_article_version"),
    )

    op.create_table(
        "prompt_cards",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "article_version_id",
            sa.Integer(),
            sa.ForeignKey(
                "article_versions.id", ondelete="CASCADE", name="fk_prompt_cards_article_version_id_article_versions"
            ),
            nullable=False,
        ),
        # 六行 [{seg, first_prompt, seconds, cumulative, breath, emphasis}]；失败待重算时=[]
        sa.Column("segments", sa.JSON(), nullable=False),
        sa.Column("export_at", sa.DateTime(), nullable=True),  # M5 导出留痕
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
    )


def downgrade() -> None:
    op.drop_table("prompt_cards")
    op.drop_table("article_versions")
    op.drop_column("articles", "script_no")
