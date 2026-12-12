"""§5-5 改密：普通改密需旧密码；新==旧 422；改密后其它会话 401、当前会话有效。"""
from tests.conftest import auth_headers, register_user


def test_change_password_requires_old_for_normal_user(client):
    token = register_user(client, "alice")["token"]
    headers = auth_headers(token)
    resp = client.post("/api/auth/change-password", headers=headers, json={"new_password": "N3wSafePass99"})
    assert resp.status_code == 422
    resp = client.post(
        "/api/auth/change-password",
        headers=headers,
        json={"old_password": "wrong", "new_password": "N3wSafePass99"},
    )
    assert resp.status_code == 422


def test_change_password_new_must_differ(client):
    token = register_user(client, "alice")["token"]
    headers = auth_headers(token)
    resp = client.post(
        "/api/auth/change-password",
        headers=headers,
        json={"old_password": "Passw0rd123", "new_password": "Passw0rd123"},
    )
    assert resp.status_code == 422


def test_change_password_revokes_other_sessions(client):
    token1 = register_user(client, "alice")["token"]
    # 第二个会话（模拟另一台设备）
    resp = client.post("/api/auth/login", json={"username": "alice", "password": "Passw0rd123"})
    token2 = resp.json()["token"]
    h1, h2 = auth_headers(token1), auth_headers(token2)
    assert client.get("/api/auth/me", headers=h2).status_code == 200

    resp = client.post(
        "/api/auth/change-password",
        headers=h1,
        json={"old_password": "Passw0rd123", "new_password": "N3wSafePass99"},
    )
    assert resp.status_code == 200

    # 其它会话失效，当前会话保留
    assert client.get("/api/auth/me", headers=h2).status_code == 401
    assert client.get("/api/auth/me", headers=h1).status_code == 200
    # 新密码可登录、旧密码失效
    assert client.post("/api/auth/login", json={"username": "alice", "password": "N3wSafePass99"}).status_code == 200
    assert client.post("/api/auth/login", json={"username": "alice", "password": "Passw0rd123"}).status_code == 401
