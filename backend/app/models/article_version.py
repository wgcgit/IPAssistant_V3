"""article_versions 表：备选稿版本（PRD §3.2，仅 origin=generated）。

修订即新版本、旧版本不可变（无 UPDATE 入口）；v1 由写稿 package 节点落库。
指标/字数/时长一律系统重算（D4：模型给的数值不收）。
"""
from datetime import datetime

from sqlalchemy import (
    DATETIME,
    ForeignKey,
    Integer,
    JSON,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class ArticleVersion(Base):
    __tablename__ = "article_versions"
    __table_args__ = (UniqueConstraint("article_id", "version_no", name="uq_article_versions_article_version"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    article_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("articles.id", ondelete="CASCADE", name="fk_article_versions_article_id_articles"),
        nullable=False,
    )
    version_no: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    paragraphs: Mapped[list] = mapped_column(JSON, nullable=False, default=list)  # [{label, text, seconds}] 六段
    word_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    est_duration_sec: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # {sentence_overrun_rate, formal_word_hits, reuse_rate, timing_ok, deviation}
    indicator: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    structure_type: Mapped[str] = mapped_column(String(20), nullable=False, default="")
    structure_reason: Mapped[str | None] = mapped_column(String(300), nullable=True)
    timing_ok: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=1)
    created_by: Mapped[str] = mapped_column(String(10), nullable=False, default="system")
    created_at: Mapped[datetime] = mapped_column(DATETIME, nullable=False, server_default=func.now())

    article: Mapped["Article"] = relationship(back_populates="versions")  # noqa: F821
    # 驳回/删除稿件随版本级联删卡：不配 cascade 时 ORM 会把 article_version_id 置 NULL（MySQL 1048）
    prompt_card: Mapped["PromptCard | None"] = relationship(  # noqa: F821
        back_populates="version", cascade="all, delete-orphan", passive_deletes=True, uselist=False
    )
