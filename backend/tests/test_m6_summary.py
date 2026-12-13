"""M6 工作台首页与设置（规格 §7 后端）：GET /api/summary 聚合 + me().last_login_at。"""
from app.models import Article, ArticleType, Run, Topic
from tests.conftest import register_user
from tests.script_helpers import (
    make_generated_article,
    make_topic,
    prepare_env,
    script_pipeline,
    start_script_run,
)
from tests.topic_helpers import prepare_env as base_prepare_env


def test_summary_empty_factory(client, db_session, monkeypatch):
    """出厂空态（裸注册，不建任何素材）：四计数全 0、定位 id null、track 空 → 前端引导判据。"""
    out = register_user(client, "alice")
    headers = {"Authorization": f"Bearer {out['token']}"}
    resp = client.get("/api/summary", headers=headers)
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["pending_topic_cards"] == 0
    assert data["pending_drafts"] == 0
    assert data["low_confidence_runs"] == 0
    assert data["pending_topic_run_id"] is None
    assert data["pending_draft_run_id"] is None
    assert data["corpus"] == {"competitor": 0, "history": 0, "types": 0, "unpublished_backup": 0}
    assert data["track"] == ""  # 未填档案判据（规格二轮第 9 条）：前端据此显示「还没填档案 →」
    assert data["speed_wpm"] == 260 and data["profile_updated_at"]
    assert data["account"] == "alice"


def test_summary_counts_and_run_ids(client, db_session, monkeypatch):
    """各态计数与定位 id：candidate 卡/draft 稿/低置信 run/未发布备选稿。"""
    headers, _, _, _, _ = base_prepare_env(client, db_session, monkeypatch, comp=2, hist=1)
    topic = make_topic(db_session, 1)
    # make_topic 默认插 adopted topic（供写稿用）；本用例要的是「待裁决」candidate 态
    db_session.query(Topic).filter_by(id=topic.id).update({"status": "candidate"})
    adopted = make_generated_article(db_session, 1, "已采纳稿")
    db_session.query(Article).filter_by(id=adopted.id).update({"topic_id": topic.id})
    draft = make_generated_article(db_session, 1, "待采纳稿")
    db_session.query(Article).filter_by(id=draft.id).update({"status": "draft", "run_id": 1})
    db_session.add(Run(profile_id=1, kind="script", input_snapshot={}, status="success", low_confidence=1))
    db_session.commit()

    data = client.get("/api/summary", headers=headers).json()
    assert data["pending_topic_cards"] == 1
    assert data["pending_topic_run_id"] == topic.run_id
    assert data["pending_drafts"] == 1
    assert data["pending_draft_run_id"] == 1
    assert data["low_confidence_runs"] == 1
    assert data["corpus"]["competitor"] == 2
    assert data["corpus"]["history"] == 1
    assert data["corpus"]["unpublished_backup"] == 1


def test_summary_profile_isolation(client, db_session, monkeypatch):
    """B 用户看 A 的计数全是空（含 article_types：A 有 2 个类型、B 只有自己 1 个）。"""
    headers_a, _, _, _, _ = base_prepare_env(client, db_session, monkeypatch, comp=2, hist=1, user="alice")
    profile_a_id = 1
    db_session.add(ArticleType(profile_id=profile_a_id, name="第二个类型", status="active"))
    db_session.commit()

    headers_b, _, _, _, _ = base_prepare_env(client, db_session, monkeypatch, comp=0, hist=0, user="bob")
    data_b = client.get("/api/summary", headers=headers_b).json()
    assert data_b["pending_topic_cards"] == 0 and data_b["pending_drafts"] == 0
    assert data_b["corpus"]["competitor"] == 0 and data_b["corpus"]["history"] == 0
    assert data_b["corpus"]["types"] == 1  # 只有 bob 自己的类型
    assert data_b["corpus"]["unpublished_backup"] == 0

    data_a = client.get("/api/summary", headers=headers_a).json()
    assert data_a["corpus"]["competitor"] == 2 and data_a["corpus"]["types"] == 2  # 隔离生效


def test_me_includes_last_login_at(client, db_session, monkeypatch):
    """me() 暴露 last_login_at（P21 tab1；注册不写、登录刷新）。"""
    out = register_user(client, "alice")
    headers = {"Authorization": f"Bearer {out['token']}"}
    assert client.get("/api/auth/me", headers=headers).json()["last_login_at"] is None
    login = client.post("/api/auth/login", json={"username": "alice", "password": "Passw0rd123"})
    assert login.status_code == 200, login.text
    token = login.json()["token"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).json()
    assert me["last_login_at"] is not None


def test_summary_gated_for_must_change_pwd(client, db_session, monkeypatch):
    """must_change_pwd 会话打 summary 与其它数据面同款 403（规格 §6.1 鉴权口径）。"""
    from app.models import User

    headers, _, _, _, _ = base_prepare_env(client, db_session, monkeypatch, comp=0, hist=0)
    db_session.query(User).filter_by(username="alice").update({"must_change_pwd": True})
    db_session.commit()
    assert client.get("/api/summary", headers=headers).status_code == 403


def test_summary_after_script_run_pipeline(client, db_session, monkeypatch):
    """真管线一组：写稿一轮未裁决 → drafts=2、draft_run_id=该轮；采纳 A 后 drafts=1、未发布备选=1。"""
    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch)
    script_pipeline(gw)
    start_script_run(client, headers, topic.id, ref_ids, comp_ids)
    db_session.commit()
    db_session.expire_all()
    data = client.get("/api/summary", headers=headers).json()
    assert data["pending_drafts"] == 2
    run = db_session.query(Run).order_by(Run.id.desc()).first()
    assert data["pending_draft_run_id"] == run.id
    art = db_session.get(Article, run.result["articles"]["a"])
    assert client.post(f"/api/articles/{art.id}/adopt", headers=headers).status_code == 200
    db_session.expire_all()
    data2 = client.get("/api/summary", headers=headers).json()
    assert data2["pending_drafts"] == 1 and data2["corpus"]["unpublished_backup"] == 1
