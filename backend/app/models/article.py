"""article 表：统一文章实体（PRD §2.3/§2.4，origin+status 区分三处入口）。

M2 只写 history/competitor；generated 相关列（topic_id/current_version_id/published_at）
先建好占位，M4/M5 启用。历史/竞品单版本就地改，无版本字段写入（验收 §7-16/17）。
"""
from datetime import date, datetime

from sqlalchemy import (
    DATE,
    DATETIME,
    Enum,
    ForeignKey,
    Integer,
    JSON,
    SmallInteger,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class Article(Base):
    __tablename__ = "articles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    profile_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False
    )
    origin: Mapped[str] = mapped_column(
        Enum("history", "competitor", "generated", name="article_origin"), nullable=False
    )
    type_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("article_types.id", ondelete="SET NULL"), nullable=True
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    source_url: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    account_name: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    metrics: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    published_date: Mapped[date | None] = mapped_column(DATE, nullable=True)
    word_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    est_duration_sec: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    deconstruct: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    deconstruct_status: Mapped[str] = mapped_column(
        Enum("pending", "running", "done", "failed", name="deconstruct_status"),
        nullable=False,
        default="pending",
    )
    deconstruct_queued: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0)
    deconstruct_error: Mapped[str | None] = mapped_column(String(200), nullable=True)
    topic_id: Mapped[int | None] = mapped_column(Integer, nullable=True)  # generated 专用（M4）
    # 来源写稿 run（M5：P11/P18 参考文章链路按它定位快照集；无 FK，先例同 topic_id）
    run_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # 稿件编号 S-{script_no:03d}（PRD §4.5.3 档案内自增；generated 专用，历史/竞品恒 NULL）
    script_no: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="published")
    current_version_id: Mapped[int | None] = mapped_column(Integer, nullable=True)  # generated（M4）
    published_at: Mapped[datetime | None] = mapped_column(DATETIME, nullable=True)  # generated（M5）
    created_at: Mapped[datetime] = mapped_column(DATETIME, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DATETIME, nullable=False, server_default=func.now(), onupdate=func.now()
    )

    type: Mapped["ArticleType | None"] = relationship()  # noqa: F821
    profile: Mapped["Profile"] = relationship(back_populates="articles")  # noqa: F821
    versions: Mapped[list["ArticleVersion"]] = relationship(  # noqa: F821
        back_populates="article", cascade="all, delete-orphan", passive_deletes=True
    )
