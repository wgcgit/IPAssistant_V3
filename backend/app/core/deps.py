"""路由守卫依赖（规格 §2）：

- get_current_user：Bearer token → session（未过期/未撤销）→ active 用户
- require_password_changed：must_change_pwd 未改密 → 403 MUST_CHANGE_PWD（auth 四路径豁免）
- require_admin：仅 admin 角色
"""
from datetime import datetime

from fastapi import Depends, Header, HTTPException
from sqlalchemy.orm import Session as OrmSession

from app.core.security import hash_token
from app.db.session import get_db
from app.models import Session as SessionModel
from app.models import User


def _unauthorized() -> HTTPException:
    return HTTPException(status_code=401, detail="未登录或会话已失效")


def get_current_user(
    authorization: str | None = Header(default=None),
    db: OrmSession = Depends(get_db),
) -> User:
    if not authorization or not authorization.startswith("Bearer "):
        raise _unauthorized()
    token = authorization[len("Bearer "):].strip()
    if not token:
        raise _unauthorized()
    now = datetime.now()
    sess = (
        db.query(SessionModel)
        .filter(
            SessionModel.token_hash == hash_token(token),
            SessionModel.revoked_at.is_(None),
            SessionModel.expires_at > now,
        )
        .first()
    )
    if sess is None:
        raise _unauthorized()
    user = db.get(User, sess.user_id)
    if user is None or user.status != "active":
        raise _unauthorized()
    sess.last_seen_at = now
    db.commit()
    return user


def require_password_changed(user: User = Depends(get_current_user)) -> User:
    if user.must_change_pwd:
        raise HTTPException(
            status_code=403,
            detail={"code": "MUST_CHANGE_PWD", "message": "首次登录请先修改密码"},
        )
    return user


def require_admin(user: User = Depends(require_password_changed)) -> User:
    """管理面 = 业务面：先过 MUST_CHANGE_PWD 守卫，再验角色。"""
    if user.role != "admin":
        raise HTTPException(status_code=403, detail="需要管理员权限")
    return user
