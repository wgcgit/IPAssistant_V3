"""§5-6 admin 管理：非 admin 403；建号（首登强制改密）；停用撤会话+拒登录；
不能停自己；不能停最后一个 active admin。"""
from sqlalchemy.orm import Session as OrmSession

from app.bootstrap import ensure_initial_admin
from app.models import User
from tests.conftest import auth_headers, register_user


NEW_ADMIN_PWD = "Adm1nNewPass99"


def _admin_headers(client, db_session: OrmSession) -> dict:
    """生产时序：bootstrap → 首登 → 强制改密 → 用改密后的会话调管理面。"""
    ensure_initial_admin(db_session)
    resp = client.post("/api/auth/login", json={"username": "admin", "password": "admin123456789"})
    assert resp.status_code == 200
    headers = auth_headers(resp.json()["token"])
    resp = client.post(
        "/api/auth/change-password", headers=headers, json={"new_password": NEW_ADMIN_PWD}
    )
    assert resp.status_code == 200
    return headers


def test_non_admin_forbidden(client):
    token = register_user(client, "alice")["token"]
    resp = client.get("/api/admin/users", headers=auth_headers(token))
    assert resp.status_code == 403


def test_admin_list_and_create(client, db_session: OrmSession):
    headers = _admin_headers(client, db_session)
    listing = client.get("/api/admin/users", headers=headers)
    assert listing.status_code == 200
    assert any(u["username"] == "admin" for u in listing.json())
    assert listing.json()[0]["profile_completion"] == 0.29  # 2/7（speed_wpm + max_sentence_len 默认值）

    resp = client.post(
        "/api/admin/users",
        headers=headers,
        json={"username": "writer1", "password": "Initial1Pass", "role": "user"},
    )
    assert resp.status_code == 201
    created = resp.json()
    assert created["must_change_pwd"] is True

    # 新号用初始密码可登录，但撞 MUST_CHANGE_PWD 守卫
    login = client.post("/api/auth/login", json={"username": "writer1", "password": "Initial1Pass"})
    assert login.status_code == 200
    assert client.get(
        "/api/profile", headers=auth_headers(login.json()["token"])
    ).status_code == 403


def test_admin_create_weak_password_422_and_duplicate_409(client, db_session: OrmSession):
    headers = _admin_headers(client, db_session)
    resp = client.post("/api/admin/users", headers=headers, json={"username": "user1", "password": "short1"})
    assert resp.status_code == 422
    resp = client.post("/api/admin/users", headers=headers, json={"username": "user1", "password": "GoodPass123"})
    assert resp.status_code == 201
    resp = client.post("/api/admin/users", headers=headers, json={"username": "user1", "password": "GoodPass123"})
    assert resp.status_code == 409


def test_disable_user_revokes_sessions_and_blocks_login(client, db_session: OrmSession):
    headers = _admin_headers(client, db_session)
    token = register_user(client, "alice")["token"]
    uid = db_session.query(User).filter_by(username="alice").one().id

    resp = client.patch(f"/api/admin/users/{uid}", headers=headers, json={"status": "disabled"})
    assert resp.status_code == 200
    assert resp.json()["status"] == "disabled"

    assert client.get("/api/auth/me", headers=auth_headers(token)).status_code == 401  # 会话撤销
    assert client.post("/api/auth/login", json={"username": "alice", "password": "Passw0rd123"}).status_code == 403


def test_admin_cannot_disable_self(client, db_session: OrmSession):
    headers = _admin_headers(client, db_session)
    uid = db_session.query(User).filter_by(username="admin").one().id
    resp = client.patch(f"/api/admin/users/{uid}", headers=headers, json={"status": "disabled"})
    assert resp.status_code == 400


def test_admin_cannot_disable_last_active_admin(client, db_session: OrmSession):
    """请求者是 active admin 时，自己总计入 active admins，故「最后一个」守卫
    表现为与自停检查合流（均 400）；实现里保留该分支作纵深防御。"""
    headers = _admin_headers(client, db_session)
    uid = db_session.query(User).filter_by(username="admin").one().id
    resp = client.patch(f"/api/admin/users/{uid}", headers=headers, json={"status": "disabled"})
    assert resp.status_code == 400  # 唯一 admin：自停即最后一个

    # 建第二个 admin 后可互停（请求者自身仍是 active admin，不会归零）
    resp = client.post(
        "/api/admin/users", headers=headers, json={"username": "admin2", "password": "GoodPass123", "role": "admin"}
    )
    assert resp.status_code == 201
    uid2 = db_session.query(User).filter_by(username="admin2").one().id
    assert client.patch(f"/api/admin/users/{uid2}", headers=headers, json={"status": "disabled"}).status_code == 200
    # 此时 admin 又成唯一 active admin，自停仍 400
    assert client.patch(f"/api/admin/users/{uid}", headers=headers, json={"status": "disabled"}).status_code == 400
    # 恢复 admin2，系统回到双 admin
    assert client.patch(f"/api/admin/users/{uid2}", headers=headers, json={"status": "active"}).status_code == 200


def test_reenable_user_restores_login(client, db_session: OrmSession):
    headers = _admin_headers(client, db_session)
    register_user(client, "alice")
    uid = db_session.query(User).filter_by(username="alice").one().id
    client.patch(f"/api/admin/users/{uid}", headers=headers, json={"status": "disabled"})
    assert client.post("/api/auth/login", json={"username": "alice", "password": "Passw0rd123"}).status_code == 403
    client.patch(f"/api/admin/users/{uid}", headers=headers, json={"status": "active"})
    assert client.post("/api/auth/login", json={"username": "alice", "password": "Passw0rd123"}).status_code == 200
