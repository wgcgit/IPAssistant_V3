"""启动引导：幂等创建初始 admin（PRD §4.1 / 验收 §7-14）。

初始密码 admin123456789 只在创建时写入数据库；日志里只提示「已创建初始 admin，
请首登改密」，密码本身不出现。重启不重复创建、不重置密码。
"""
import logging

from sqlalchemy.orm import Session as OrmSession

from app.core.security import hash_password
from app.models import Profile, User
from app.services.auth_service import RESERVED_ADMIN_USERNAME, _default_profile_fields

logger = logging.getLogger(__name__)

_INITIAL_ADMIN_PASSWORD = "admin123456789"  # 仅此处出现；不得进任何日志与前端文案


def ensure_initial_admin(db: OrmSession) -> None:
    admin = db.query(User).filter(User.username == RESERVED_ADMIN_USERNAME).first()
    if admin is not None:
        return
    admin = User(
        username=RESERVED_ADMIN_USERNAME,
        password_hash=hash_password(_INITIAL_ADMIN_PASSWORD),
        role="admin",
        must_change_pwd=True,
    )
    db.add(admin)
    db.flush()
    db.add(Profile(user_id=admin.id, **_default_profile_fields()))
    db.commit()
    logger.info("已创建初始 admin 账号，请首次登录后立即修改密码")
