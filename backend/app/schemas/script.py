"""写稿 Run 请求/响应模型（P15/P16/P17）。"""
from pydantic import BaseModel, Field, field_validator


class ScriptRunStartIn(BaseModel):
    topic_id: int
    duration_sec: int
    structure_mode: str
    structure_type: str | None = None
    refs_assimilation: list[int] = []
    refs_contrast: list[int] = []
    extra_brief: str = Field(default="", max_length=100)
    claim: str | None = Field(default=None, max_length=200)  # 用户改写主张（①）；默认后端回填 topic.claim
    force_model_claim: bool = False  # ④ opt-in：让模型重新立主张

    @field_validator("refs_assimilation", "refs_contrast")
    @classmethod
    def _ids_check(cls, v: list[int]) -> list[int]:
        if any(not isinstance(i, int) or isinstance(i, bool) or i <= 0 for i in v):
            raise ValueError("素材 id 非法")
        return v

    @field_validator("structure_mode")
    @classmethod
    def _mode(cls, v: str) -> str:
        if v not in ("user", "random"):
            raise ValueError("structure_mode 只能是 user 或 random")
        return v


class ScriptRunStartOut(BaseModel):
    id: int
    status: str


class ClaimChoiceIn(BaseModel):
    claim: str = Field(min_length=1, max_length=200)


class PromptCardRow(BaseModel):
    seg: str
    first_prompt: str
    seconds: int
    cumulative: int
    breath: str
    emphasis: str


class VersionBlock(BaseModel):
    version_no: int
    content: str
    paragraphs: list
    indicator: dict
    structure_type: str
    structure_reason: str | None
    timing_ok: bool
    prompt_card: list[PromptCardRow]


class ScriptArticleItem(BaseModel):
    id: int
    display_no: str  # S-{script_no:03d}
    version_no: int
    title: str
    structure_type: str
    structure_reason: str | None
    paragraphs: list
    indicator: dict
    timing_ok: bool
    prompt_card: list[PromptCardRow]
    status: str
    word_count: int = 0  # D4：系统重算口径，直接带 article 行值
    est_duration_sec: int = 0


class RunArticlesOut(BaseModel):
    claim: str | None
    items: list[ScriptArticleItem]
