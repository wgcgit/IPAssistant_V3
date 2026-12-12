"""§5-3 登录：失败文案统一；连错 5 次 423；锁定期间正确密码仍 423；解锁恢复；停用 403。"""
from datetime import datetime, timedelta

from app.models import User
from tests.conftest import register_user

GENERIC = "用户名或密码错误"


def test_login_success(client):
    register_user(client, "alice")
    resp = client.post("/api/auth/login", json={"username": "alice", "password": "Passw0rd123"})
    assert resp.status_code == 200
    assert resp.json()["username"] == "alice"


def test_login_failure_message_identical(client):
    register_user(client, "alice")
    wrong_pwd = client.post("/api/auth/login", json={"username": "alice", "password": "WrongPass123"})
    no_user = client.post("/api/auth/login", json={"username": "ghost", "password": "WrongPass123"})
    assert wrong_pwd.status_code == no_user.status_code == 401
    assert wrong_pwd.json()["detail"] == no_user.json()["detail"] == GENERIC


def test_login_lock_after_5_failures(client, db_session):
    register_user(client, "alice")
    for _ in range(5):
        resp = client.post("/api/auth/login", json={"username": "alice", "password": "WrongPass123"})
        assert resp.status_code == 401
    user = db_session.query(User).filter_by(username="alice").one()

    # 第 5 次即触发锁定（failed 计数清零、locked_until 落库）
    resp = client.post("/api/auth/login", json={"username": "alice", "password": "Passw0rd123"})
    assert resp.status_code == 423
    assert resp.json()["detail"]["code"] == "LOGIN_LOCKED"
    assert user.locked_until is not None and user.locked_until > datetime.now()

    # 解锁（把 locked_until 拨到过去）后正确密码恢复
    user.locked_until = datetime.now() - timedelta(seconds=1)
    db_session.commit()
    resp = client.post("/api/auth/login", json={"username": "alice", "password": "Passw0rd123"})
    assert resp.status_code == 200
    assert user.failed_login_count == 0 and user.locked_until is None


def test_login_disabled_user_403(client, db_session):
    register_user(client, "alice")
    user = db_session.query(User).filter_by(username="alice").one()
    user.status = "disabled"
    db_session.commit()
    resp = client.post("/api/auth/login", json={"username": "alice", "password": "Passw0rd123"})
    assert resp.status_code == 403
