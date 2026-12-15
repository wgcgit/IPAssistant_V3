"""备选选题库响应模型（P08 列表 / P09 详情）。"""
from pydantic import BaseModel


class TopicListItem(BaseModel):
    id: int
    display_no: str  # T-{id:03d}
    claim: str
    type_id: int | None
    type_name: str | None
    scores: dict  # {pain,diff,talk,hook,reasons,total}
    generated_count: int
    last_generated_at: str | None  # M3 恒 null（前端显示 —）
    status: str  # adopted / generating / generated
    archived: bool = False  # 软删除标记（归档/恢复）


class TopicListOut(BaseModel):
    items: list[TopicListItem]
    total: int
    page: int
    page_size: int


class TopicDetailOut(BaseModel):
    id: int
    display_no: str
    run_id: int
    type_id: int | None
    type_name: str | None
    seq: int
    claim: str
    titles: list
    angle: dict
    pain_refs: list
    ref_snapshots: list
    scores: dict
    risks: list
    status: str
    generated_count: int
    last_generated_at: str | None
    generated_articles: list  # M3 恒 []（M4 启用）
    archived: bool = False  # 软删除标记（2026-12-15：详情页要显示「已删除」）
    created_at: str
