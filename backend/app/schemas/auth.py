"""认证相关请求/响应模型（规格 §2）。

密码强度口径（register 与 change-password 一致）：≥10 位且含字母与数字。
"""
from pydantic import BaseModel, Field, field_validator

from app.core.security import validate_password_strength, validate_username_chars


class RegisterIn(BaseModel):
    username: str = Field(min_length=3, max_length=50)
    password: str = Field(min_length=1)

    @field_validator("username")
    @classmethod
    def _username_chars(cls, v: str) -> str:
        msg = validate_username_chars(v)
        if msg:
            raise ValueError(msg)
        return v

    @field_validator("password")
    @classmethod
    def _strength(cls, v: str) -> str:
        msg = validate_password_strength(v)
        if msg:
            raise ValueError(msg)
        return v


class LoginIn(BaseModel):
    username: str
    password: str


class ChangePasswordIn(BaseModel):
    old_password: str | None = None
    new_password: str = Field(min_length=1)

    @field_validator("new_password")
    @classmethod
    def _strength(cls, v: str) -> str:
        msg = validate_password_strength(v)
        if msg:
            raise ValueError(msg)
        return v


class TokenOut(BaseModel):
    token: str
    token_type: str = "bearer"
    username: str
    role: str
    must_change_pwd: bool


class UserOut(BaseModel):
    username: str
    role: str
    status: str
    must_change_pwd: bool
    last_login_at: str | None = None
