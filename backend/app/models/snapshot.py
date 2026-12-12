"""snapshot 表：引用快照（PRD §2.4 不可变）。Run 启动时对所选素材逐篇全文拷贝，
节点只读快照不读原文；原文删除/修改不影响快照（验收 §7-8）。
article_id 用 RESTRICT：被快照引用的文章不允许物理删（API 层 400 引导）。"""
from datetime import datetime

from sqlalchemy import DATETIME, ForeignKey, Integer, JSON, String, TEXT, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class Snapshot(Base):
    __tablename__ = "snapshots"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    run_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("runs.id", ondelete="CASCADE"), nullable=False
    )
    article_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("articles.id", ondelete="RESTRICT", name="fk_snapshots_article_id_articles"),
        nullable=False,
    )
    version_id: Mapped[int | None] = mapped_column(Integer, nullable=True)  # generated 专用（M4）
    content_copy: Mapped[str] = mapped_column(TEXT, nullable=False)
    article_url: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    # 「当时」的展示性元数据（PRD §3.2 规则 2：快照记录字数/指标/当时的类型标签），启动时定格
    word_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    metrics: Mapped[dict] = mapped_column(JSON, nullable=False, default=dict)
    type_name: Mapped[str] = mapped_column(String(60), nullable=False, default="")
    captured_at: Mapped[datetime] = mapped_column(DATETIME, nullable=False, server_default=func.now())

    run: Mapped["Run"] = relationship()  # noqa: F821
    article: Mapped["Article"] = relationship()  # noqa: F821
