"""类型标签请求/响应模型（P03）。"""
from pydantic import BaseModel, Field, field_validator


class TypeIn(BaseModel):
    name: str = Field(max_length=20)
    remark: str = Field(default="", max_length=100)

    @field_validator("name")
    @classmethod
    def _name_required(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("标签名不能为空")
        return v

    @field_validator("remark")
    @classmethod
    def _remark(cls, v: str) -> str:
        return v.strip()


class TypePatchIn(BaseModel):
    """编辑/启停：全部可选，None=不改。"""

    name: str | None = Field(default=None, max_length=20)
    remark: str | None = Field(default=None, max_length=100)
    status: str | None = None

    @field_validator("name")
    @classmethod
    def _name(cls, v: str | None) -> str | None:
        if v is None:
            return v
        v = v.strip()
        if not v:
            raise ValueError("标签名不能为空")
        return v

    @field_validator("status")
    @classmethod
    def _status(cls, v: str | None) -> str | None:
        if v is None:
            return v
        if v not in ("active", "inactive"):
            raise ValueError("状态只能是 active 或 inactive")
        return v


class TypeOut(BaseModel):
    id: int
    name: str
    remark: str
    status: str
    usage_count: int
