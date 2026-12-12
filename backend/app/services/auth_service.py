"""认证业务逻辑（规格 §2）。

约定：服务层直接抛 HTTPException（V2 同款务实做法），路由层只做参数装配。
"""
from datetime import datetime, timedelta

from fastapi import HTTPException
from sqlalchemy.orm import Session as OrmSession

from app.core.config import settings
from app.core.security import generate_token, hash_password, hash_token, verify_password
from app.models import Profile, Session as SessionModel, User

RESERVED_ADMIN_USERNAME = "admin"


def issue_session(db: OrmSession, user: User) -> str:
    token = generate_token()
    now = datetime.now()
    db.add(
        SessionModel(
            user_id=user.id,
            token_hash=hash_token(token),
            expires_at=now + timedelta(hours=settings.session_token_ttl_hours),
        )
    )
    db.commit()
    return token


def register(db: OrmSession, username: str, password: str) -> tuple[User, str]:
    if db.query(User).filter(User.username == username).first():
        raise HTTPException(status_code=409, detail="用户名已存在")
    user = User(username=username, password_hash=hash_password(password), role="user")
    db.add(user)
    db.flush()
    db.add(Profile(user_id=user.id, **_default_profile_fields()))
    db.commit()
    token = issue_session(db, user)
    return user, token


def _default_profile_fields() -> dict:
    return dict(
        track="",
        audience="",
        positioning="",
        boundary={"text": "", "tags": []},
        language_habits={"text": "", "tags": []},
        banned_words=[],
        values_bottomline="",
        sensitive_topics=[],
        speed_wpm=260,
        max_sentence_len=30,
        series_hooks="",
    )


def login(db: OrmSession, username: str, password: str) -> tuple[User, str]:
    user = db.query(User).filter(User.username == username).first()
    now = datetime.now()
    # 统一「用户名或密码错误」文案：无论用户是否存在、是否锁定，密码错都不泄露存在性。
    generic = HTTPException(status_code=401, detail="用户名或密码错误")
    if user is None:
        raise generic
    if user.locked_until and user.locked_until > now:
        minutes = max(1, int((user.locked_until - now).total_seconds() // 60) + 1)
        raise HTTPException(
            status_code=423,
            detail={"code": "LOGIN_LOCKED", "message": f"失败次数过多，已锁定，请 {minutes} 分钟后再试"},
        )
    if user.status != "active":
        raise HTTPException(status_code=403, detail="账号已停用，请联系管理员")
    if not verify_password(password, user.password_hash):
        user.failed_login_count += 1
        if user.failed_login_count >= settings.login_max_failures:
            user.locked_until = now + timedelta(minutes=settings.login_lock_minutes)
            user.failed_login_count = 0
        db.commit()
        raise generic
    user.failed_login_count = 0
    user.locked_until = None
    user.last_login_at = now
    db.commit()
    token = issue_session(db, user)
    return user, token


def change_password(
    db: OrmSession, user: User, old_password: str | None, new_password: str
) -> None:
    if user.must_change_pwd:
        # 首登强制改密：旧密码可不填（P01 改密弹层只有新密码两个字段）
        pass
    else:
        if not old_password or not verify_password(old_password, user.password_hash):
            raise HTTPException(status_code=422, detail="旧密码不正确")
    if verify_password(new_password, user.password_hash):
        raise HTTPException(status_code=422, detail="新密码不能与旧密码相同")
    user.password_hash = hash_password(new_password)
    user.must_change_pwd = False
    # 撤销除当前会话外的全部会话（调用方负责传入 keep_session_id）
    db.commit()


def revoke_other_sessions(db: OrmSession, user: User, keep_token_hash: str) -> None:
    now = datetime.now()
    db.query(SessionModel).filter(
        SessionModel.user_id == user.id,
        SessionModel.token_hash != keep_token_hash,
        SessionModel.revoked_at.is_(None),
    ).update({"revoked_at": now})
    db.commit()


def revoke_current(db: OrmSession, token: str) -> None:
    now = datetime.now()
    sess = (
        db.query(SessionModel)
        .filter(SessionModel.token_hash == hash_token(token), SessionModel.revoked_at.is_(None))
        .first()
    )
    if sess:
        sess.revoked_at = now
        db.commit()


def revoke_all_sessions(db: OrmSession, user_id: int) -> None:
    now = datetime.now()
    db.query(SessionModel).filter(
        SessionModel.user_id == user_id, SessionModel.revoked_at.is_(None)
    ).update({"revoked_at": now})
    db.commit()
