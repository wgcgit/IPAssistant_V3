"""§5-9 存储安全：password_hash 是 bcrypt；sessions 只存 token 哈希、不存明文。
顺带覆盖完善度公式（评审建议）：初始 2/7=0.29，填满 7 项 1.0。"""
from sqlalchemy.orm import Session as OrmSession

from app.core.security import hash_token
from app.models import Session as SessionModel, User
from tests.conftest import VALID_PROFILE, auth_headers, register_user


def test_password_stored_as_bcrypt(client, db_session: OrmSession):
    register_user(client, "alice")
    user = db_session.query(User).filter_by(username="alice").one()
    assert user.password_hash.startswith("$2")
    assert "Passw0rd123" not in user.password_hash


def test_session_stores_hash_not_plain_token(client, db_session: OrmSession):
    token = register_user(client, "alice")["token"]
    rows = db_session.query(SessionModel).all()
    assert len(rows) == 1
    assert rows[0].token_hash == hash_token(token)  # 64 位十六进制 SHA-256
    assert len(rows[0].token_hash) == 64
    assert token not in rows[0].token_hash
    assert rows[0].revoked_at is None


def test_me_profile_completion_formula(client):
    token = register_user(client, "alice")["token"]
    headers = auth_headers(token)
    # 初始：7 项必填只有 speed_wpm/max_sentence_len 有默认值 → 2/7
    assert client.get("/api/auth/me", headers=headers).json()["profile_completion"] == 0.29

    client.put("/api/profile", headers=headers, json=VALID_PROFILE)
    assert client.get("/api/auth/me", headers=headers).json()["profile_completion"] == 1.0
