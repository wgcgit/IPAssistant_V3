"""M3 裁决与备选库（规格 §7 组 8/9：驳回 422/删行+归档/409；采纳回写 admitted；P08 库内三态）。"""
from sqlalchemy.orm import Session as OrmSession

from app.models import Rejection, Run, Topic
from tests.topic_helpers import prepare_env, script_pipeline, start_run


def _fresh_run(client, db_session, monkeypatch, *, comp=2, n_cards=8, profile_extra=None):
    headers, gw, type_id, comp_ids, _ = prepare_env(
        client, db_session, monkeypatch, comp=comp, profile_extra=profile_extra
    )
    script_pipeline(gw, comp=comp, n_cards=n_cards)
    out = start_run(client, headers, type_id, comp_ids)
    db_session.expire_all()
    run = db_session.get(Run, out["id"])
    topics = db_session.query(Topic).filter_by(run_id=run.id).order_by(Topic.seq).all()
    return headers, run, topics


def test_reject_reason_validation_and_archive(client, db_session, monkeypatch):
    """§7-8：8 字 → 422；10 字 → 200+行删+rejection 落（含 target_summary）。"""
    headers, run, topics = _fresh_run(client, db_session, monkeypatch)
    topic = topics[0]
    resp = client.post(f"/api/topics/{topic.id}/reject", headers=headers, json={"reason": "理由太短"})
    assert resp.status_code == 422 and "10 字" in resp.json()["detail"]
    resp = client.post(f"/api/topics/{topic.id}/reject", headers=headers, json={"reason": "这个主张跟我的定位方向冲突，不讲"})
    assert resp.status_code == 200
    db_session.expire_all()
    assert db_session.get(Topic, topic.id) is None  # 物理删
    rejection = db_session.query(Rejection).one()
    assert rejection.target_summary == topic.claim
    assert rejection.target_kind == "topic" and rejection.run_id == run.id
    assert rejection.reason == "这个主张跟我的定位方向冲突，不讲"


def test_reject_non_candidate_409(client, db_session, monkeypatch):
    """§7-8：adopted/blocked 卡 reject → 409（防物理删库内/被拦选题）。

    禁词「第1」→ 第 1 张（seq=1）blocked，其余 candidate。
    """
    headers, run, topics = _fresh_run(
        client, db_session, monkeypatch, profile_extra={"banned_words": ["第1"]}
    )
    blocked = topics[0]
    assert blocked.status == "blocked"
    # blocked 卡 reject → 409
    resp = client.post(f"/api/topics/{blocked.id}/reject", headers=headers, json={"reason": "被系统拦下的卡也不可删"})
    assert resp.status_code == 409
    db_session.expire_all()
    assert db_session.get(Topic, blocked.id) is not None  # 没删
    # 采纳一张 → adopted reject 409
    candidate = topics[1]
    adopted = client.post(f"/api/topics/{candidate.id}/adopt", headers=headers).json()
    assert adopted["status"] == "adopted"
    resp = client.post(f"/api/topics/{candidate.id}/reject", headers=headers, json={"reason": "已采纳的不能驳回，只讲道理充分"})
    assert resp.status_code == 409
    db_session.expire_all()
    assert db_session.get(Topic, candidate.id) is not None  # 没删


def test_adopt_and_adopt_all(client, db_session, monkeypatch):
    """§7-9：candidate→adopted；再采纳 409；adopt-all 计数与 result.admitted 回写。"""
    headers, run, topics = _fresh_run(
        client, db_session, monkeypatch, profile_extra={"banned_words": ["第1"]}
    )
    candidates = [t for t in topics if t.status == "candidate"]
    assert len(candidates) == 7 and topics[0].status == "blocked"
    resp = client.post(f"/api/topics/{candidates[0].id}/adopt", headers=headers)
    assert resp.status_code == 200
    assert resp.json()["status"] == "adopted"
    db_session.expire_all()
    assert db_session.get(Topic, candidates[0].id).status == "adopted"
    assert db_session.get(Run, run.id).result["admitted"] == 1  # adopt 回写
    # 再采纳 → 409
    assert client.post(f"/api/topics/{candidates[0].id}/adopt", headers=headers).status_code == 409

    # adopt-all：剩余 candidate 全采纳
    resp = client.post(f"/api/runs/{run.id}/adopt-all", headers=headers)
    assert resp.status_code == 200
    remaining = len(candidates) - 1
    assert resp.json()["adopted"] == remaining
    db_session.expire_all()
    run = db_session.get(Run, run.id)
    assert run.result["admitted"] == len(candidates)
    assert all(
        t.status == "adopted" for t in db_session.query(Topic).filter_by(run_id=run.id) if t.status != "blocked"
    )
    # 无 candidate 再 adopt-all → 409
    assert client.post(f"/api/runs/{run.id}/adopt-all", headers=headers).status_code == 409


def test_library_list_and_detail(client, db_session, monkeypatch):
    """§7-9：P08 只含 adopted/generating/generated；last_generated_at null；P09 全字段+空稿列表。"""
    headers, run, topics = _fresh_run(
        client, db_session, monkeypatch, profile_extra={"banned_words": ["第1"]}
    )
    blocked = topics[0]
    candidates = [t for t in topics if t.status == "candidate"]
    # 裁决前：candidate/blocked 都不在库里
    resp = client.get("/api/topics", headers=headers)
    assert resp.status_code == 200 and resp.json()["items"] == []
    # 采纳 2 张、驳回 1 张 → 库里 2 条
    client.post(f"/api/topics/{candidates[0].id}/adopt", headers=headers)
    client.post(f"/api/topics/{candidates[1].id}/adopt", headers=headers)
    client.post(f"/api/topics/{candidates[2].id}/reject", headers=headers, json={"reason": "重复之前的已讲主张，没有新意"})
    resp = client.get("/api/topics", headers=headers)
    body = resp.json()
    assert body["total"] == 2
    assert all(item["status"] == "adopted" for item in body["items"])
    item = body["items"][0]
    assert item["display_no"] == f"T-{item['id']:03d}"
    assert item["last_generated_at"] is None  # M3 恒 null（前端显示 —）
    assert set(item["scores"].keys()) >= {"pain", "diff", "talk", "hook", "total"}
    # 过滤：type_id / q / status
    resp = client.get(f"/api/topics?type_id={topics[0].type_id}&q=不存在词", headers=headers)
    assert resp.json()["total"] == 0
    resp = client.get("/api/topics?status=generating", headers=headers)
    assert resp.json()["total"] == 0
    resp = client.get("/api/topics?status=bogus", headers=headers)
    assert resp.status_code == 422
    # 详情
    detail = client.get(f"/api/topics/{candidates[0].id}", headers=headers).json()
    assert detail["claim"] == candidates[0].claim
    assert detail["generated_articles"] == []
    assert len(detail["titles"]) == 3
    assert all(r["text"].startswith("模型说的：") for r in detail["risks"] if r["source"] == "model")
    # blocked 卡详情 → 404（不在库）
    assert client.get(f"/api/topics/{blocked.id}", headers=headers).status_code == 404


def test_accounts_and_collection_wishlist(client, db_session, monkeypatch):
    """P12 联想 + P06 采集清单拼装：shortfall/关键词/账号/缺失字段统计。"""
    headers, run, topics = _fresh_run(client, db_session, monkeypatch, comp=2)
    resp = client.get("/api/accounts", headers=headers)
    assert resp.status_code == 200
    assert resp.json()["items"] == ["对手号0", "对手号1"]
    resp = client.get("/api/collection-wishlist", headers=headers)
    body = resp.json()
    assert body["shortfall"] == 1  # 2 篇 < 3
    assert "AI 工具实测" in body["suggested_keywords"] and "效率" in body["suggested_keywords"]
    assert "AI 工具" in body["suggested_keywords"]  # 最近一轮 run 的 direction
    assert body["suggested_accounts"] == ["对手号0", "对手号1"]
    assert body["missing_fields"] == {"missing_metrics": 0, "missing_publish_date": 0}
