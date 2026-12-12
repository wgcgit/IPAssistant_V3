"""§5-8 档案 PUT：必填/范围 422；成功更新；profile_version 仅内部递增、响应不含。"""
from sqlalchemy.orm import Session as OrmSession

from app.models import Profile, User
from tests.conftest import VALID_PROFILE, auth_headers, register_user

REQUIRED_KEYS = ["track", "audience", "positioning", "boundary", "language_habits"]


def _version_of(db: OrmSession, username: str) -> int:
    user = db.query(User).filter_by(username=username).one()
    return db.query(Profile).filter_by(user_id=user.id).one().profile_version


def test_put_missing_required_422(client):
    token = register_user(client, "alice")["token"]
    headers = auth_headers(token)
    for key in REQUIRED_KEYS:
        body = {k: v for k, v in VALID_PROFILE.items() if k != key}
        resp = client.put("/api/profile", headers=headers, json=body)
        assert resp.status_code == 422, f"缺 {key} 应 422"


def test_put_empty_required_422(client):
    token = register_user(client, "alice")["token"]
    headers = auth_headers(token)
    for patch in [
        {"track": "   "},
        {"audience": ""},
        {"positioning": " "},
        {"boundary": {"text": "", "tags": []}},
        {"language_habits": {"text": " ", "tags": []}},
    ]:
        resp = client.put("/api/profile", headers=headers, json={**VALID_PROFILE, **patch})
        assert resp.status_code == 422, patch


def test_put_range_validation_422(client):
    token = register_user(client, "alice")["token"]
    headers = auth_headers(token)
    for patch in [
        {"speed_wpm": 20},          # < 50
        {"speed_wpm": 501},         # > 500
        {"max_sentence_len": 5},    # < 10
        {"max_sentence_len": 101},  # > 100
        {"track": "x" * 201},
        {"banned_words": ["tag" * 10]},  # 标签 > 20 字
    ]:
        resp = client.put("/api/profile", headers=headers, json={**VALID_PROFILE, **patch})
        assert resp.status_code == 422, patch


def test_put_success_and_version_internal_only(client, db_session: OrmSession):
    token = register_user(client, "alice")["token"]
    headers = auth_headers(token)
    assert _version_of(db_session, "alice") == 1

    resp = client.put("/api/profile", headers=headers, json=VALID_PROFILE)
    assert resp.status_code == 200
    out = resp.json()
    assert out["track"] == "AI 工具实测"
    assert out["speed_wpm"] == 280
    assert "profile_version" not in out  # §7-19 响应不含版本
    assert _version_of(db_session, "alice") == 2  # 内部留痕 +1

    # 原样重提交（无变化）→ 版本不再递增
    resp = client.put("/api/profile", headers=headers, json=VALID_PROFILE)
    assert resp.status_code == 200
    assert _version_of(db_session, "alice") == 2

    # GET 回读一致
    got = client.get("/api/profile", headers=headers).json()
    assert got["banned_words"] == ["震惊"]
    assert got["boundary"] == {"text": "不聊政治", "tags": ["政治"]}
    assert got["series_hooks"] == ""
