"""node_log 表：逐节点日志（PRD §2.3/§4.4.2）。retry_count ≤3 只记节点层重试
（gateway 内部的网络重试不在此列，避免双层计数）。"""
from datetime import datetime

from sqlalchemy import DATETIME, Enum, ForeignKey, Integer, JSON, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class NodeLog(Base):
    __tablename__ = "node_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("runs.id", ondelete="CASCADE"), nullable=False
    )
    seq: Mapped[int] = mapped_column(Integer, nullable=False)
    node_name: Mapped[str] = mapped_column(String(50), nullable=False)
    status: Mapped[str] = mapped_column(
        Enum("pending", "running", "success", "failed", "skipped", name="node_status"),
        nullable=False,
        default="pending",
    )
    retry_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    error: Mapped[str | None] = mapped_column(String(300), nullable=True)
    input_ref: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    output_ref: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DATETIME, nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DATETIME, nullable=True)

    run: Mapped["Run"] = relationship(back_populates="node_logs")  # noqa: F821
