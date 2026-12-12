"""§5-7 会话：过期 401；logout 后同 token 401。§5-2 两用户档案隔离。"""
from datetime import datetime, timedelta

from sqlalchemy.orm import Session as OrmSession

from app.core.security import hash_token
from app.models import Session as SessionModel, User
from tests.conftest import VALID_PROFILE, auth_headers, register_user


def _uid(db: OrmSession, username: str) -> int:
    return db.query(User).filter_by(username=username).one().id


def test_expired_token_401(client, db_session: OrmSession):
    token = register_user(client, "alice")["token"]
    sess = db_session.query(SessionModel).filter_by(token_hash=hash_token(token)).one()
    sess.expires_at = datetime.now() - timedelta(seconds=1)
    db_session.commit()
    assert client.get("/api/auth/me", headers=auth_headers(token)).status_code == 401


def test_logout_revokes_token(client):
    token = register_user(client, "alice")["token"]
    headers = auth_headers(token)
    assert client.get("/api/auth/me", headers=headers).status_code == 200
    assert client.post("/api/auth/logout", headers=headers).status_code == 200
    assert client.get("/api/auth/me", headers=headers).status_code == 401


def test_profiles_are_isolated_per_user(client, db_session: OrmSession):
    tok_a = register_user(client, "alice")["token"]
    resp = client.put("/api/profile", headers=auth_headers(tok_a), json=VALID_PROFILE)
    assert resp.status_code == 200

    tok_b = register_user(client, "bob")["token"]
    headers_b = auth_headers(tok_b)
    got = client.get("/api/profile", headers=headers_b).json()
    # B 拿到的是自己的默认档案，不是 A 的数据
    assert got["track"] != VALID_PROFILE["track"]
    assert got["speed_wpm"] == 260

    # B 更新不触碰 A 的行
    resp = client.put("/api/profile", headers=headers_b, json={**VALID_PROFILE, "track": "B 的赛道"})
    assert resp.status_code == 200
    from app.models import Profile

    by_user = {p.user_id: p for p in db_session.query(Profile).all()}
    assert by_user[_uid(db_session, "alice")].track == "AI 工具实测"
    assert by_user[_uid(db_session, "bob")].track == "B 的赛道"
