"""run 表：L4 过程层（PRD §2.3/§4.6）。四终态 success/partial/blocked/failed；
取消映射 failed(error_code=cancelled_by_user)；input_snapshot 存全部启动输入供 M5 复用重跑。"""
from datetime import datetime

from sqlalchemy import DATETIME, Enum, ForeignKey, Integer, JSON, SmallInteger, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class Run(Base):
    __tablename__ = "runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    profile_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False
    )
    kind: Mapped[str] = mapped_column(
        Enum("topic", "script", name="run_kind"), nullable=False, default="topic"
    )
    input_snapshot: Mapped[dict] = mapped_column(JSON, nullable=False)
    status: Mapped[str] = mapped_column(
        Enum("queued", "running", "success", "partial", "failed", name="run_status"),
        nullable=False,
        default="queued",
    )
    cancel_requested: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0)
    result: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    token_usage: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    low_confidence: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=0)
    error_code: Mapped[str | None] = mapped_column(String(100), nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DATETIME, nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DATETIME, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DATETIME, nullable=False, server_default=func.now())

    profile: Mapped["Profile"] = relationship(back_populates="runs")  # noqa: F821
    node_logs: Mapped[list["NodeLog"]] = relationship(back_populates="run")  # noqa: F821
