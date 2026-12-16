"""选题 Run 请求/响应模型（P12/P13/P14 + P06 采集清单）。"""
from pydantic import BaseModel, Field, field_validator


class RunStartIn(BaseModel):
    competitor_ids: list[int]  # 空数组在 API 层放行，由 collect 节点失败承接（规格 §5）
    # 验收优化（2026-12-13）：用户不再手选历史文章——一个开关决定是否避开已发布内容
    # （全部历史文章 + 标记已发布的备选稿的主题）
    avoid_published: bool = True
    type_id: int
    account: str = Field(default="", max_length=100)
    direction: str = Field(default="", max_length=1000)
    card_count: int = 10

    @field_validator("competitor_ids")
    @classmethod
    def _ids_positive(cls, v: list[int]) -> list[int]:
        if any(not isinstance(i, int) or isinstance(i, bool) or i <= 0 for i in v):
            raise ValueError("素材 id 非法")
        return v


class RunStartOut(BaseModel):
    id: int
    status: str


class NodeLogItem(BaseModel):
    seq: int
    node_name: str
    status: str
    retry_count: int
    error: str | None
    started_at: str | None
    finished_at: str | None
    duration_ms: int | None


class RunListItem(BaseModel):
    id: int
    kind: str
    status: str
    low_confidence: bool
    error_code: str | None
    started_at: str | None
    finished_at: str | None
    token_usage: int
    progress: dict  # {done, total}
    node_statuses: list[str] = []  # M5（拍板⑩）：P20 列表行节点方块数据源，seq 升序


class RunListOut(BaseModel):
    items: list[RunListItem]
    total: int
    page: int
    page_size: int


class RunDetailOut(BaseModel):
    id: int
    kind: str
    status: str
    low_confidence: bool
    error_code: str | None
    result: dict
    token_usage: int
    started_at: str | None
    finished_at: str | None
    nodes: list[NodeLogItem]


class TopicCardOut(BaseModel):
    """P14 裁决卡（candidate + blocked 全量）。"""

    id: int
    display_no: str
    run_id: int
    type_id: int | None
    seq: int
    claim: str
    titles: list
    angle: dict
    pain_refs: list
    ref_snapshots: list
    scores: dict
    risks: list
    status: str
    blocked_reason: str | None


class RunTopicsOut(BaseModel):
    items: list[TopicCardOut]
    total_cards: int  # = result.total_cards（P14 分母，D3 口径）


class AdoptAllOut(BaseModel):
    adopted: int


class CollectionWishlistOut(BaseModel):
    shortfall: int
    suggested_keywords: list[str]
    suggested_accounts: list[str]
    missing_fields: dict  # {missing_metrics: n, missing_publish_date: n}
