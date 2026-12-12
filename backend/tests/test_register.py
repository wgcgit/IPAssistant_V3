"""§5-1 注册：users+profiles 各一条且 1:1；重复 409；弱口令 422；保留名 admin 409。"""
from sqlalchemy.orm import Session as OrmSession

from app.bootstrap import ensure_initial_admin
from app.models import Profile, User
from tests.conftest import register_user


def test_register_creates_user_and_profile_1to1(client, db_session: OrmSession):
    body = register_user(client, "alice")

    users = db_session.query(User).all()
    profiles = db_session.query(Profile).all()
    assert len(users) == 1 and len(profiles) == 1
    assert profiles[0].user_id == users[0].id
    assert body["username"] == "alice"
    assert body["role"] == "user"
    assert body["must_change_pwd"] is False
    assert isinstance(body["token"], str) and len(body["token"]) >= 32
    # 默认档案带口径默认值
    assert profiles[0].speed_wpm == 260
    assert profiles[0].max_sentence_len == 30


def test_register_duplicate_username_409(client):
    register_user(client, "bob")
    resp = client.post("/api/auth/register", json={"username": "bob", "password": "Passw0rd123"})
    assert resp.status_code == 409


def test_register_weak_password_422(client):
    resp = client.post("/api/auth/register", json={"username": "carol", "password": "short1"})
    assert resp.status_code == 422


def test_register_reserved_admin_409(client, db_session: OrmSession):
    ensure_initial_admin(db_session)  # 生产时序：启动即有 admin
    resp = client.post("/api/auth/register", json={"username": "admin", "password": "Passw0rd123"})
    assert resp.status_code == 409
