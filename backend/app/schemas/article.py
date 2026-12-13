"""文章请求/响应模型（P04–P07）。

- PUT 不接收 origin（收到且与现值不同 → 422，由路由判断）；deconstruct* 字段
  一律 extra=ignore（拆解只读红线，验收 §7-18）。
- 必填口径：history = title/content；competitor = title/content/source_url/account_name/type。
"""
from datetime import date

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class ArticleCreateIn(BaseModel):
    origin: str
    type_id: int | None = None
    title: str = Field(max_length=200)
    content: str
    source_url: str = Field(default="", max_length=500)
    account_name: str = Field(default="", max_length=100)
    metrics: dict = Field(default_factory=dict)
    published_date: date | None = None

    @field_validator("origin")
    @classmethod
    def _origin(cls, v: str) -> str:
        if v not in ("history", "competitor"):
            raise ValueError("录入仅支持 history 或 competitor（generated 由写稿流程产生）")
        return v

    @field_validator("title")
    @classmethod
    def _title_required(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("标题不能为空")
        return v

    @field_validator("content")
    @classmethod
    def _content_required(cls, v: str) -> str:
        if not (v or "").strip():
            raise ValueError("正文不能为空")
        return v

    @field_validator("metrics")
    @classmethod
    def _metrics_shape(cls, v: dict) -> dict:
        """竞品互动数据 {likes, collects, comments}；仅接受非负整数。"""
        out: dict = {}
        for key in ("likes", "collects", "comments"):
            val = v.get(key)
            if val in (None, ""):
                continue
            if not isinstance(val, int) or isinstance(val, bool) or val < 0:
                raise ValueError(f"互动数据 {key} 必须是非负整数")
            out[key] = val
        return out

    @model_validator(mode="after")
    def _per_origin_required(self) -> "ArticleCreateIn":
        if self.origin == "competitor":
            if not self.source_url.strip():
                raise ValueError("竞品文章必须提供原文链接")
            if not self.account_name.strip():
                raise ValueError("竞品文章必须提供对标账号")
            if self.type_id is None:
                raise ValueError("竞品文章必须选择类型标签")
        return self


class ArticleUpdateIn(BaseModel):
    """全量语义；origin 不在字段内——客户端多传了会被 extra=ignore 吃掉，
    所以路由用「同一模型+显式 origin 校验」实现「来源不可改」：见路由层说明。"""

    model_config = ConfigDict(extra="ignore")

    type_id: int | None = None
    title: str = Field(max_length=200)
    content: str
    source_url: str = Field(default="", max_length=500)
    account_name: str = Field(default="", max_length=100)
    metrics: dict = Field(default_factory=dict)
    published_date: date | None = None

    @field_validator("title")
    @classmethod
    def _title_required(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("标题不能为空")
        return v

    @field_validator("content")
    @classmethod
    def _content_required(cls, v: str) -> str:
        if not (v or "").strip():
            raise ValueError("正文不能为空")
        return v

    @field_validator("metrics")
    @classmethod
    def _metrics_shape(cls, v: dict) -> dict:
        out: dict = {}
        for key in ("likes", "collects", "comments"):
            val = v.get(key)
            if val in (None, ""):
                continue
            if not isinstance(val, int) or isinstance(val, bool) or val < 0:
                raise ValueError(f"互动数据 {key} 必须是非负整数")
            out[key] = val
        return out


class ArticleOut(BaseModel):
    """详情响应。无任何版本字段（验收 §7-17）；deconstruct 原样透出。"""

    id: int
    origin: str
    type_id: int | None
    type_name: str | None
    title: str
    content: str
    source_url: str
    account_name: str
    metrics: dict
    published_date: date | None
    word_count: int
    est_duration_sec: int
    deconstruct: dict | None
    deconstruct_status: str
    deconstruct_queued: bool
    deconstruct_error: str | None
    status: str
    usage: dict  # M2 恒 {"items": []}；M3 起填快照引用
    version: dict | None = None  # origin=generated 专属（M4）：当前版本全量块；其余恒 None（验收 §7-17 不受影响）
    script_no: int | None = None  # M5：generated 专用（P11 展示 S 编号）
    published_at: str | None = None  # M5：generated 标记发布时间（拍板④）；其余恒 None
    created_at: str
    updated_at: str


class ArticleListItem(BaseModel):
    """列表行（history/competitor/generated 共用；竞品行填 deconstruct_missing/low_confidence）。

    M5 追加 display_no/version_no/topic_id——origin=generated 行填充（P10 备选文章库：
    S 编号/当前版本/来源选题 T 链接）；其余行恒默认值。"""

    id: int
    origin: str
    type_id: int | None
    type_name: str | None
    title: str
    published_date: date | None
    word_count: int
    est_duration_sec: int
    usage_count: int  # M2 恒 0（无快照），列保留
    status: str
    account_name: str = ""
    source_url: str = ""
    metrics: dict = Field(default_factory=dict)
    deconstruct_missing: list[str] = Field(default_factory=list)
    low_confidence: bool = False
    display_no: str | None = None  # S-{script_no:03d}（generated 专用）
    version_no: int | None = None  # current_version 的版本号（generated 专用）
    topic_id: int | None = None  # 来源选题（generated 专用，P10 链接渲染）


class ArticleListOut(BaseModel):
    items: list[ArticleListItem]
    total: int
    page: int
    page_size: int


class RevisionIn(BaseModel):
    """M5 修订（拍板①）：整篇手改，正文按空行分六段（服务层校验）。"""

    title: str = Field(max_length=200)
    content: str

    @field_validator("title")
    @classmethod
    def _title_required(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("标题不能为空")
        return v

    @field_validator("content")
    @classmethod
    def _content_required(cls, v: str) -> str:
        if not (v or "").strip():
            raise ValueError("正文不能为空")
        return v


class RevisionOut(BaseModel):
    version_no: int
    word_count: int
    est_duration_sec: int
    indicator: dict


class ArticleRefsOut(BaseModel):
    """P11 参考文章卡（拍板⑥⑦）：ref_state=changed(黄)/same(绿)。"""

    items: list[dict]


class SnapshotOut(BaseModel):
    """P18 快照详情（拍板⑧）：title 为 join 素材行当前 title（快照未冻结标题）。"""

    id: int
    article_id: int
    title: str
    content_copy: str
    word_count: int
    source_url: str
    run_id: int
    created_at: str


class DeconstructPostOut(BaseModel):
    status: str
    queued: bool
