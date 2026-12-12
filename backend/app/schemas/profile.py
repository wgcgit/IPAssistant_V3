"""档案请求/响应模型。

- PUT /api/profile 为**全量语义**（规格评审修正：必填口径=PRD §4.2 区块 A 全部 7 项，
  与 P02「必填未填时保存被阻止并定位」一致；前端总是整表提交）。
- ProfileOut 不含 profile_version（PRD 修订 2：版本仅内部留痕——验收 §7-19）。
- 混合字段统一 {text: str, tags: [str]}；数组字段为 [str]。
- 「已填」判定（完善度公式同源）：混合字段 text.strip() 非空或 tags 非空。
"""
from pydantic import BaseModel, Field, field_validator


class MixedField(BaseModel):
    text: str = ""
    tags: list[str] = Field(default_factory=list)

    @property
    def filled(self) -> bool:
        return bool(self.text.strip()) or bool(self.tags)

    @field_validator("tags")
    @classmethod
    def _tags_valid(cls, v: list[str]) -> list[str]:
        for tag in v:
            if not isinstance(tag, str) or not tag.strip():
                raise ValueError("标签不能为空")
            if len(tag) > 20:
                raise ValueError("单个标签不超过 20 字")
        return [t.strip() for t in v]


class ProfileIn(BaseModel):
    """PUT /api/profile 全量请求体。必填 7 项见规格 §2 必填口径。"""

    track: str = Field(max_length=200)
    audience: str
    positioning: str
    boundary: MixedField
    language_habits: MixedField
    banned_words: list[str] = Field(default_factory=list)
    values_bottomline: str = ""
    sensitive_topics: list[str] = Field(default_factory=list)
    speed_wpm: int = Field(ge=50, le=500)
    max_sentence_len: int = Field(ge=10, le=100)
    series_hooks: str = ""

    @field_validator("track")
    @classmethod
    def _track_required(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("赛道/领域不能为空")
        return v.strip()

    @field_validator("audience", "positioning")
    @classmethod
    def _text_required(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("必填项不能为空")
        return v

    @field_validator("boundary", "language_habits")
    @classmethod
    def _mixed_required(cls, v: MixedField) -> MixedField:
        if not v.filled:
            raise ValueError("必填项不能为空")
        return v

    @field_validator("banned_words", "sensitive_topics")
    @classmethod
    def _list_valid(cls, v: list[str]) -> list[str]:
        for tag in v:
            if not isinstance(tag, str) or not tag.strip():
                raise ValueError("标签不能为空")
            if len(tag) > 20:
                raise ValueError("单个标签不超过 20 字")
        return [t.strip() for t in v]


class ProfileOut(BaseModel):
    track: str
    audience: str
    positioning: str
    boundary: MixedField
    language_habits: MixedField
    banned_words: list[str]
    values_bottomline: str
    sensitive_topics: list[str]
    speed_wpm: int
    max_sentence_len: int
    series_hooks: str


def profile_completion(p: ProfileIn | ProfileOut | object) -> float:
    """完善度公式（规格 §2）：区块 A 必填 7 项中已填项数 ÷ 7，两位小数。"""
    filled = 0
    if str(getattr(p, "track", "")).strip():
        filled += 1
    if str(getattr(p, "audience", "")).strip():
        filled += 1
    if str(getattr(p, "positioning", "")).strip():
        filled += 1
    for name in ("boundary", "language_habits"):
        obj = getattr(p, name, None)
        if obj is not None and obj.filled:
            filled += 1
    if getattr(p, "speed_wpm", None) is not None:
        filled += 1
    if getattr(p, "max_sentence_len", None) is not None:
        filled += 1
    return round(filled / 7, 2)
