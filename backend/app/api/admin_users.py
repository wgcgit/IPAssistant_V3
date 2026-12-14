"""Admin 用户管理路由（P21 用户管理 tab 的数据面）。

边界（规格评审修正）：admin 不能停用自己；不能停用最后一个 active admin（均 400）。
"""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session as OrmSession

from app.core.deps import require_admin
from app.core.security import hash_password, validate_password_strength, validate_username_chars
from app.db.session import get_db
from app.models import Profile, User
from app.services import auth_service

router = APIRouter(prefix="/api/admin/users", tags=["admin-users"])


class AdminUserCreateIn(BaseModel):
    username: str = Field(min_length=3, max_length=50)
    password: str
    role: str = "user"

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

    @field_validator("role")
    @classmethod
    def _role(cls, v: str) -> str:
        if v not in ("admin", "user"):
            raise ValueError("角色只能是 admin 或 user")
        return v


class AdminUserPatchIn(BaseModel):
    status: str

    @field_validator("status")
    @classmethod
    def _status(cls, v: str) -> str:
        if v not in ("active", "disabled"):
            raise ValueError("状态只能是 active 或 disabled")
        return v


class AdminUserOut(BaseModel):
    id: int
    username: str
    role: str
    status: str
    must_change_pwd: bool
    profile_completion: float
    last_login_at: str | None = None


def _completion_of(db: OrmSession, user_id: int) -> float:
    from app.api.auth import _ProfileView, _completion_of  # 复用既有实现

    return _completion_of(db, user_id)


def _to_out(db: OrmSession, user: User) -> AdminUserOut:
    return AdminUserOut(
        id=user.id,
        username=user.username,
        role=user.role,
        status=user.status,
        must_change_pwd=user.must_change_pwd,
        profile_completion=_completion_of(db, user.id),
        last_login_at=user.last_login_at.isoformat(timespec="seconds") if user.last_login_at else None,
    )


@router.get("", response_model=list[AdminUserOut])
def list_users(
    _: User = Depends(require_admin),
    db: OrmSession = Depends(get_db),
) -> list[AdminUserOut]:
    users = db.query(User).order_by(User.id).all()
    return [_to_out(db, u) for u in users]


@router.post("", response_model=AdminUserOut, status_code=201)
def create_user(
    body: AdminUserCreateIn,
    _: User = Depends(require_admin),
    db: OrmSession = Depends(get_db),
) -> AdminUserOut:
    if db.query(User).filter(User.username == body.username).first():
        raise HTTPException(status_code=409, detail="用户名已存在")
    user = User(
        username=body.username,
        password_hash=hash_password(body.password),
        role=body.role,
        must_change_pwd=True,  # admin 建号同样首登强制改密
    )
    db.add(user)
    db.flush()
    db.add(Profile(user_id=user.id, **auth_service._default_profile_fields()))
    db.commit()
    return _to_out(db, user)


@router.patch("/{user_id}", response_model=AdminUserOut)
def patch_user(
    user_id: int,
    body: AdminUserPatchIn,
    admin: User = Depends(require_admin),
    db: OrmSession = Depends(get_db),
) -> AdminUserOut:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="用户不存在")
    if body.status == "disabled":
        if user.id == admin.id:
            raise HTTPException(status_code=400, detail="不能停用自己")
        active_admins = (
            db.query(User)
            .filter(User.role == "admin", User.status == "active")
            .count()
        )
        if user.role == "admin" and active_admins <= 1:
            raise HTTPException(status_code=400, detail="不能停用最后一个管理员")
        auth_service.revoke_all_sessions(db, user.id)
    user.status = body.status
    db.commit()
    return _to_out(db, user)
