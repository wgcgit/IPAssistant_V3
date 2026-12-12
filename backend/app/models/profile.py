"""profiles 表：账号档案（PRD §2.3 / §4.2，1:1 收口——user_id UNIQUE，无档案名字段）。

混合字段统一存 JSON 对象 {text: str, tags: [str]}（规格 §1）；数组类字段存 JSON 数组。
profile_version 仅内部留痕：内容变更 +1，不出现在任何 API 响应（验收 §7-19）。
"""
from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

EMPTY_MIXED: dict = {"text": "", "tags": []}


class Profile(Base):
    __tablename__ = "profiles"
    __table_args__ = (UniqueConstraint("user_id", name="uq_profiles_user_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    track: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    audience: Mapped[str] = mapped_column(Text, nullable=False, default="")
    positioning: Mapped[str] = mapped_column(Text, nullable=False, default="")
    boundary: Mapped[dict] = mapped_column(JSON, nullable=False, default=lambda: dict(EMPTY_MIXED))
    language_habits: Mapped[dict] = mapped_column(JSON, nullable=False, default=lambda: dict(EMPTY_MIXED))
    banned_words: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    values_bottomline: Mapped[str] = mapped_column(Text, nullable=False, default="")
    sensitive_topics: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    speed_wpm: Mapped[int] = mapped_column(Integer, nullable=False, default=260)
    max_sentence_len: Mapped[int] = mapped_column(Integer, nullable=False, default=30)
    series_hooks: Mapped[str] = mapped_column(Text, nullable=False, default="")
    profile_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )

    user: Mapped["User"] = relationship(back_populates="profile")  # noqa: F821
    article_types: Mapped[list["ArticleType"]] = relationship(  # noqa: F821
        back_populates="profile", cascade="all, delete-orphan"
    )
    articles: Mapped[list["Article"]] = relationship(  # noqa: F821
        back_populates="profile", cascade="all, delete-orphan"
    )
    runs: Mapped[list["Run"]] = relationship(  # noqa: F821
        back_populates="profile", cascade="all, delete-orphan"
    )
    topics: Mapped[list["Topic"]] = relationship(  # noqa: F821
        back_populates="profile", cascade="all, delete-orphan"
    )
    rejections: Mapped[list["Rejection"]] = relationship(  # noqa: F821
        back_populates="profile", cascade="all, delete-orphan"
    )
