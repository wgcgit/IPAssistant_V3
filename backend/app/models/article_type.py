"""article_type 表：类型标签（PRD §4.3.1，L1 弱标签，不预置、不约束生成）。"""
from datetime import datetime

from sqlalchemy import DATETIME, Enum, ForeignKey, Integer, JSON, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class ArticleType(Base):
    __tablename__ = "article_types"
    __table_args__ = (UniqueConstraint("profile_id", "name", name="uq_article_type_profile_name"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    profile_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(20), nullable=False)
    remark: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    status: Mapped[str] = mapped_column(
        Enum("active", "inactive", name="article_type_status"), nullable=False, default="active"
    )
    ext_config: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(DATETIME, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DATETIME, nullable=False, server_default=func.now(), onupdate=func.now()
    )

    profile: Mapped["Profile"] = relationship(back_populates="article_types")  # noqa: F821
    articles: Mapped[list["Article"]] = relationship(back_populates="type")  # noqa: F821
