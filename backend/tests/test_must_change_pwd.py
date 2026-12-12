"""§5-4 首登强制改密：初始 admin must_change_pwd=True；业务 API 403 MUST_CHANGE_PWD；
/api/auth/* 豁免；改密后畅通。§5-10 bootstrap 幂等也在此（同库同夹具）。"""
from sqlalchemy.orm import Session as OrmSession

from app.bootstrap import ensure_initial_admin
from app.core.security import verify_password
from app.models import Profile, User
from tests.conftest import VALID_PROFILE, auth_headers


def _bootstrap_and_login(client, db_session: OrmSession) -> dict:
    ensure_initial_admin(db_session)
    resp = client.post("/api/auth/login", json={"username": "admin", "password": "admin123456789"})
    assert resp.status_code == 200
    return resp.json()


def test_bootstrap_creates_admin_once(client, db_session: OrmSession):
    ensure_initial_admin(db_session)
    ensure_initial_admin(db_session)  # 重启幂等
    admins = db_session.query(User).filter_by(username="admin").all()
    assert len(admins) == 1
    assert admins[0].must_change_pwd is True
    assert verify_password("admin123456789", admins[0].password_hash)
    assert db_session.query(Profile).filter_by(user_id=admins[0].id).count() == 1


def test_fresh_admin_hits_must_change_pwd_guard(client, db_session: OrmSession):
    body = _bootstrap_and_login(client, db_session)
    assert body["must_change_pwd"] is True
    headers = auth_headers(body["token"])

    for method, path, kwargs in [
        ("get", "/api/profile", {}),
        ("put", "/api/profile", {"json": VALID_PROFILE}),
        ("get", "/api/admin/users", {}),
    ]:
        resp = getattr(client, method)(path, headers=headers, **kwargs)
        assert resp.status_code == 403, f"{method} {path}"
        assert resp.json()["detail"]["code"] == "MUST_CHANGE_PWD"

    # 豁免路径（全部 /api/auth/*）畅通
    assert client.get("/api/auth/me", headers=headers).status_code == 200
    assert client.post("/api/auth/logout", headers=headers).status_code == 200


def test_admin_after_change_password_profile_ok(client, db_session: OrmSession):
    body = _bootstrap_and_login(client, db_session)
    headers = auth_headers(body["token"])
    resp = client.post(
        "/api/auth/change-password", headers=headers, json={"new_password": "N3wSafePass99"}
    )
    assert resp.status_code == 200
    assert resp.json()["must_change_pwd"] is False
    # 当前会话仍有效，业务接口恢复
    resp = client.get("/api/profile", headers=headers)
    assert resp.status_code == 200
