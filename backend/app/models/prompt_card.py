"""prompt_cards 表：提词卡（PRD §2.3 L3，按版本关联，稳定六行结构）。

package 节点落库；生成失败 → segments=[] 待重算；export_at M5 导出留痕。
"""
from datetime import datetime

from sqlalchemy import DATETIME, ForeignKey, Integer, JSON, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class PromptCard(Base):
    __tablename__ = "prompt_cards"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    article_version_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey(
            "article_versions.id", ondelete="CASCADE", name="fk_prompt_cards_article_version_id_article_versions"
        ),
        nullable=False,
    )
    segments: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    export_at: Mapped[datetime | None] = mapped_column(DATETIME, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DATETIME, nullable=False, server_default=func.now())

    version: Mapped["ArticleVersion"] = relationship(back_populates="prompt_card")  # noqa: F821
