"""认证路由：register / login / logout / me / change-password（豁免 require_password_changed）。"""
from datetime import datetime

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session as OrmSession

from app.core.deps import get_current_user
from app.core.security import hash_token
from app.db.session import get_db
from app.models import Profile, User
from app.schemas.auth import ChangePasswordIn, LoginIn, RegisterIn, TokenOut
from app.schemas.profile import MixedField, profile_completion
from app.services import auth_service

router = APIRouter(prefix="/api/auth", tags=["auth"])


class UserMeOut(BaseModel):
    username: str
    role: str
    status: str
    must_change_pwd: bool
    profile_completion: float
    last_login_at: str | None = None  # M6（P21 账号与安全）：最近登录时间


class _ProfileView:
    """把 ORM 档案包成带 .filled 属性的视图，供完善度公式使用。"""

    def __init__(self, p: Profile) -> None:
        self.track = p.track
        self.audience = p.audience
        self.positioning = p.positioning
        self.boundary = MixedField.model_validate(p.boundary or {"text": "", "tags": []})
        self.language_habits = MixedField.model_validate(
            p.language_habits or {"text": "", "tags": []}
        )
        self.speed_wpm = p.speed_wpm
        self.max_sentence_len = p.max_sentence_len


def _completion_of(db: OrmSession, user_id: int) -> float:
    profile = db.query(Profile).filter_by(user_id=user_id).first()
    if profile is None:
        return 0.0
    return profile_completion(_ProfileView(profile))


def _token_from_header(authorization: str | None) -> str | None:
    if authorization and authorization.startswith("Bearer "):
        return authorization[len("Bearer "):].strip() or None
    return None


@router.post("/register", response_model=TokenOut)
def register(body: RegisterIn, db: OrmSession = Depends(get_db)) -> TokenOut:
    user, token = auth_service.register(db, body.username, body.password)
    return TokenOut(
        token=token, username=user.username, role=user.role, must_change_pwd=user.must_change_pwd
    )


@router.post("/login", response_model=TokenOut)
def login(body: LoginIn, db: OrmSession = Depends(get_db)) -> TokenOut:
    user, token = auth_service.login(db, body.username, body.password)
    return TokenOut(
        token=token, username=user.username, role=user.role, must_change_pwd=user.must_change_pwd
    )


@router.post("/logout")
def logout(
    authorization: str | None = Header(default=None),
    db: OrmSession = Depends(get_db),
) -> dict:
    token = _token_from_header(authorization)
    if token:
        auth_service.revoke_current(db, token)
    return {"ok": True}


@router.get("/me", response_model=UserMeOut)
def me(user: User = Depends(get_current_user), db: OrmSession = Depends(get_db)) -> UserMeOut:
    return UserMeOut(
        username=user.username,
        role=user.role,
        status=user.status,
        must_change_pwd=user.must_change_pwd,
        profile_completion=_completion_of(db, user.id),
        last_login_at=user.last_login_at.isoformat(timespec="seconds") if user.last_login_at else None,
    )


@router.post("/change-password")
def change_password(
    body: ChangePasswordIn,
    authorization: str | None = Header(default=None),
    user: User = Depends(get_current_user),
    db: OrmSession = Depends(get_db),
) -> dict:
    if not user.must_change_pwd and not body.old_password:
        raise HTTPException(status_code=422, detail="请填写旧密码")
    auth_service.change_password(db, user, body.old_password, body.new_password)
    # 撤销除当前会话外的全部会话：当前会话 = 请求头里的 token
    token = _token_from_header(authorization)
    if token:
        auth_service.revoke_other_sessions(db, user, hash_token(token))
    return {
        "ok": True,
        "must_change_pwd": False,
        "changed_at": datetime.now().isoformat(timespec="seconds"),
    }
