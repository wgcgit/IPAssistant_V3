"""rejection 表：驳回归档（PRD §4.4.4 / 验收 §7-13）。用户侧不可见；
下一轮 generate 注入最近 20 条 reason 作负样本；target_summary 保留主张快照供负样本可读。"""
from datetime import datetime

from sqlalchemy import DATETIME, Enum, ForeignKey, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class Rejection(Base):
    __tablename__ = "rejections"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    profile_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False
    )
    target_kind: Mapped[str] = mapped_column(
        Enum("topic", "script", name="rejection_target_kind"), nullable=False
    )
    target_id: Mapped[int] = mapped_column(Integer, nullable=False)
    target_summary: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    reason: Mapped[str] = mapped_column(String(500), nullable=False)
    run_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DATETIME, nullable=False, server_default=func.now())

    profile: Mapped["Profile"] = relationship(back_populates="rejections")  # noqa: F821
