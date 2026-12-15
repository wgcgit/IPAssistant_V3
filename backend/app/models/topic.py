"""topic 表：备选选题（PRD §4.4.3 卡字段 / §3.5 门槛）。
status: candidate=待裁决；blocked=被合规拦截（落库展示、不可裁决）；adopted=已进备选库。
驳回 = 物理删行 + rejection 归档（用户侧不可见，验收 §7-13）。"""
from datetime import datetime

from sqlalchemy import DATETIME, ForeignKey, Integer, JSON, String, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class Topic(Base):
    __tablename__ = "topics"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    profile_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False
    )
    run_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("runs.id", ondelete="CASCADE"), nullable=False
    )
    type_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("article_types.id", ondelete="SET NULL"), nullable=True
    )
    seq: Mapped[int] = mapped_column(Integer, nullable=False)
    claim: Mapped[str] = mapped_column(String(200), nullable=False)
    titles: Mapped[list] = mapped_column(JSON, nullable=False)  # [{type, text}] 恰 3 条互异
    angle: Mapped[dict] = mapped_column(JSON, nullable=False)  # {others, mine}
    pain_refs: Mapped[list] = mapped_column(JSON, nullable=False)  # [{no, text}]
    ref_snapshots: Mapped[list] = mapped_column(JSON, nullable=False, default=list)
    scores: Mapped[dict] = mapped_column(JSON, nullable=False)  # {pain,diff,talk,hook,reasons,total}
    risks: Mapped[list] = mapped_column(JSON, nullable=False, default=list)  # [{source, text}]
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="candidate")
    # 取值域：candidate/blocked/adopted/generating/generated
    # （adopted=页面「未生成」；generating/generated M4 写稿联动用；VARCHAR 防 M4 迁移，M2 先例）
    blocked_reason: Mapped[str | None] = mapped_column(String(300), nullable=True)
    generated_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_generated_at: Mapped[datetime | None] = mapped_column(DATETIME, nullable=True)
    # 归档（软删除）：1=已归档（默认列表隐藏，可在「已归档」里恢复）；与 status 正交——
    # status 是生命周期（candidate/blocked/adopted/generating/generated），
    # archived 是「收起来不要看」，两者互不覆盖（迁移 0006）。
    archived: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    archived_at: Mapped[datetime | None] = mapped_column(DATETIME, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DATETIME, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DATETIME, nullable=False, server_default=func.now(), onupdate=func.now()
    )

    type: Mapped["ArticleType | None"] = relationship()  # noqa: F821
    run: Mapped["Run"] = relationship()  # noqa: F821
    profile: Mapped["Profile"] = relationship(back_populates="topics")  # noqa: F821
