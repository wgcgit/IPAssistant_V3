"""M3 选题 Run 管线（规格 §7 后端组 1–7/10–16；FakeGateway 同步注入）。"""
import json

import pytest
from sqlalchemy.orm import Session as OrmSession

from app.llm.gateway import LlmError
from app.models import NodeLog, Profile, Rejection, Run, Snapshot, Topic, User
from app.services import topic_run_service
from tests.conftest import VALID_PROFILE, FakeGateway, auth_headers, register_user
from tests.topic_helpers import (
    cards_json,
    clusters_json,
    hook_json,
    make_cards,
    pains_json,
    prepare_env,
    script_pipeline,
    start_run,
)


def _run_rows(db_session: OrmSession):
    db_session.commit()
    db_session.expire_all()
    return db_session.query(Run).one()


def _last_run(db_session: OrmSession) -> Run:
    db_session.commit()
    db_session.expire_all()
    return db_session.query(Run).order_by(Run.id.desc()).first()


def _nodes(db_session: OrmSession, run_id: int) -> dict[int, NodeLog]:
    return {n.seq: n for n in db_session.query(NodeLog).filter_by(run_id=run_id).all()}


def test_zero_competitor_collect_failed(client, db_session, monkeypatch):
    """§7-1：0 竞品 → collect failed、run failed(collect_empty)、topic 0 行、node_log 8 行。"""
    headers, gw, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=0)
    gw.responses = [pains_json()]  # node2 正常，node3 业务失败
    out = start_run(client, headers, type_id, [])
    run = _run_rows(db_session)
    assert out["status"] == "queued"
    assert run.status == "failed" and run.error_code == "collect_empty"
    nodes = _nodes(db_session, run.id)
    assert len(nodes) == 8
    assert nodes[3].status == "failed" and "候选笔记" in nodes[3].error
    assert all(nodes[s].status == "skipped" for s in (4, 5, 6, 7, 8))
    assert db_session.query(Topic).count() == 0


def test_low_confidence_boundary(client, db_session, monkeypatch):
    """§7-2：2 篇 → low_confidence=1 照常落卡；恰好 3 篇 → 0（边界）。"""
    for comp, expect_flag, who in ((2, 1, "alice"), (3, 0, "alice2")):
        headers, gw, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=comp, user=who)
        script_pipeline(gw, comp=comp, n_cards=8)
        start_run(client, headers, type_id, comp_ids)
        run = _last_run(db_session)
        assert run.status == "success", run.result
        assert run.low_confidence == expect_flag
        topics = db_session.query(Topic).filter_by(run_id=run.id).all()
        assert len(topics) == 8
        assert all(t.status == "candidate" for t in topics)
        assert run.result["total_cards"] == 8 and run.result["qualified_cards"] == 8


def test_structure_three_rounds(client, db_session, monkeypatch):
    """§7-3：第 3 张缺 angle → 该遍作废（gw 计数+1）；3 遍均缺 → structure_3rounds、0 行。"""
    headers, gw, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=2)
    gw.responses = (
        [pains_json()]
        + [hook_json() for _ in range(2)]
        + [clusters_json()]
        + [cards_json(8, drop_angle_on=3) for _ in range(3)]
    )
    start_run(client, headers, type_id, comp_ids)
    run = _run_rows(db_session)
    assert run.status == "failed" and run.error_code == "structure_3rounds"
    assert db_session.query(Topic).count() == 0
    generate_calls = [c for c in gw.calls if "选题策划" in c[0]["content"]]
    assert len(generate_calls) == 3  # ≤3 遍真实调用
    nodes = _nodes(db_session, run.id)
    assert nodes[6].status == "failed"


def test_blocked_card_casefold(client, db_session, monkeypatch):
    """§7-4：第 5 张 claim 含禁词（大小写混合）→ blocked 落库+其余 candidate、run success。"""
    headers, gw, type_id, comp_ids, _ = prepare_env(
        client, db_session, monkeypatch, comp=2, profile_extra={"banned_words": ["Shock"]}
    )
    cards = make_cards(8)
    cards[4]["claim"] = "这种做法 SHOCK 了算法，越用越焦虑"  # 禁词 Shock 的 casefold 命中
    gw.responses = [pains_json(), hook_json(), hook_json(), clusters_json(), json.dumps({"cards": cards}, ensure_ascii=False)]
    start_run(client, headers, type_id, comp_ids)
    run = _run_rows(db_session)
    assert run.status == "success"
    topics = db_session.query(Topic).filter_by(run_id=run.id).all()
    blocked = [t for t in topics if t.status == "blocked"]
    cand = [t for t in topics if t.status == "candidate"]
    assert len(blocked) == 1 and len(cand) == 7
    assert blocked[0].blocked_reason == "系统判的：命中禁用词「Shock」"
    assert any(r["source"] == "system" for r in blocked[0].risks)
    assert run.result["blocked_ids"] == [blocked[0].id]


def test_total_recalculated(client, db_session, monkeypatch):
    """§7-5：总分=系统重算（4*0.3+4*0.3+3*0.2+4*0.2=3.8），模型无总分话语权。"""
    headers, gw, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=2)
    script_pipeline(gw, comp=2)
    start_run(client, headers, type_id, comp_ids)
    run = _run_rows(db_session)
    topic = db_session.query(Topic).filter_by(run_id=run.id).first()
    assert topic.scores["total"] == 3.8


def test_low_score_discarded(client, db_session, monkeypatch):
    """§7-6：total 3.3 < 3.6 → 全部不落、discarded_low_score=8、终态按 N=8 仍 success。"""
    headers, gw, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=2)
    low = {"pain": 3, "diff": 4, "talk": 3, "hook": 3, "reasons": {"pain": "一", "diff": "二", "talk": "三", "hook": "四"}}
    script_pipeline(gw, comp=2, cards_kwargs={"scores": low})
    start_run(client, headers, type_id, comp_ids)
    run = _run_rows(db_session)
    assert run.status == "success"
    assert db_session.query(Topic).count() == 0
    assert run.result["discarded_low_score"] == 8
    assert run.result["total_cards"] == 0
    assert run.result["qualified_cards"] == 8


def test_quantity_branches(client, db_session, monkeypatch):
    """§7-7：6 张→partial；5 张→failed(too_few_cards) 一张不落；全 blocked 批 8 张→success。"""
    # 6 → partial
    headers, gw, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=2)
    script_pipeline(gw, comp=2, n_cards=6)
    start_run(client, headers, type_id, comp_ids)
    run = _last_run(db_session)
    assert run.status == "partial"
    assert db_session.query(Topic).filter_by(run_id=run.id).count() == 6
    # 5 → too_few_cards（D1：批量级第 7 条不过 = D3 直接失败，不烧重试轮）
    gw.responses = [pains_json(), hook_json(), hook_json(), clusters_json(), cards_json(5)]
    start_run(client, headers, type_id, comp_ids)
    run = _last_run(db_session)
    assert run.status == "failed" and run.error_code == "too_few_cards"
    assert db_session.query(Topic).filter_by(run_id=run.id).count() == 0
    assert len([c for c in gw.calls if "选题策划" in c[0]["content"]]) == 2  # 第一轮 8 张 + 第二轮 5 张 = 2 遍
    # 全 blocked（8 张 claim 全命中禁词）→ success + 全遮罩（同一环境：补档案禁词后重跑一轮）
    client.put(
        "/api/profile",
        headers=headers,
        json={**VALID_PROFILE, "banned_words": ["焦虑"]},
    )
    cards = make_cards(8)
    for c in cards:
        c["claim"] = f"越努力越焦虑的根源是方法错了{c['claim'][:6]}"
    gw.responses = [pains_json(), hook_json(), hook_json(), clusters_json(), json.dumps({"cards": cards}, ensure_ascii=False)]
    start_run(client, headers, type_id, comp_ids)
    run = _last_run(db_session)
    assert run.status == "success"
    topics = db_session.query(Topic).filter_by(run_id=run.id).all()
    assert len(topics) == 8 and all(t.status == "blocked" for t in topics)


def test_snapshot_frozen_and_delete_guard(client, db_session, monkeypatch):
    """§7-10：启动建 N 条快照（定格字数/指标/类型名）；改原文 → content_copy 不变；删 → 400。"""
    headers, gw, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=2)
    script_pipeline(gw, comp=2)
    out = start_run(client, headers, type_id, comp_ids)
    run = _run_rows(db_session)
    snaps = db_session.query(Snapshot).filter_by(run_id=run.id).all()
    assert len(snaps) == 2
    art0 = client.get(f"/api/articles/{comp_ids[0]}", headers=headers).json()
    snap0 = next(s for s in snaps if s.article_id == comp_ids[0])
    assert snap0.word_count == art0["word_count"]
    assert snap0.metrics == {"likes": 100, "collects": 10, "comments": 5}
    assert snap0.type_name == "效率"
    assert snap0.content_copy == art0["content"]
    # 改原文 → 快照不变
    client.put(
        f"/api/articles/{comp_ids[0]}",
        headers=headers,
        json={"title": "竞品0（改）", "content": "改头换面的全新正文内容，跟快照完全不同。" * 4, "source_url": "https://xhslink.com/c0", "account_name": "对手号0", "type_id": type_id},
    )
    db_session.expire_all()
    assert db_session.get(Snapshot, snap0.id).content_copy == snap0.content_copy
    # 删被引用文章 → 400
    resp = client.delete(f"/api/articles/{comp_ids[1]}", headers=headers)
    assert resp.status_code == 400


def test_cancel_between_nodes(client, db_session, monkeypatch):
    """§7-11：取消 → failed(cancelled_by_user)、后续节点一律 skipped。"""
    headers, gw, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=2)
    pending: list = []
    monkeypatch.setattr(topic_run_service, "_submit", lambda fn: pending.append(fn))
    out = start_run(client, headers, type_id, comp_ids)
    run = db_session.get(Run, out["id"])
    run.cancel_requested = 1
    db_session.commit()
    pending[0]()  # 同步执行线程体
    db_session.expire_all()
    run = db_session.get(Run, out["id"])
    assert run.status == "failed" and run.error_code == "cancelled_by_user"
    nodes = _nodes(db_session, run.id)
    assert all(n.status == "skipped" for n in nodes.values())
    assert db_session.query(Topic).count() == 0
    # 已终态再取消 → 409
    resp = client.post(f"/api/runs/{run.id}/cancel", headers=headers)
    assert resp.status_code == 409


def test_isolation_and_validation(client, db_session, monkeypatch):
    """§7-12：跨档案 404、candidate/blocked 详情 404、引用 B 素材 422、停用类型 422、重复 id 去重。"""
    headers_a, gw_a, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=2)
    script_pipeline(gw_a, comp=2)
    out = start_run(client, headers_a, type_id, comp_ids)
    run_a = _run_rows(db_session)
    topic_a = db_session.query(Topic).filter_by(run_id=run_a.id).first()

    tok_b = register_user(client, "bob")["token"]
    headers_b = auth_headers(tok_b)
    assert client.get(f"/api/runs/{run_a.id}", headers=headers_b).status_code == 404
    assert client.get(f"/api/runs/{run_a.id}/topics", headers=headers_b).status_code == 404
    assert client.post(f"/api/topics/{topic_a.id}/adopt", headers=headers_b).status_code == 404
    # candidate/blocked 不属于库内选题 → 404
    assert client.get(f"/api/topics/{topic_a.id}", headers=headers_a).status_code == 404
    # B 引用 A 的素材 → 422
    t_b = client.post("/api/types", headers=headers_b, json={"name": "B 类型"}).json()
    resp = client.post("/api/runs", headers=headers_b, json={"competitor_ids": comp_ids, "type_id": t_b["id"], "card_count": 8})
    assert resp.status_code == 422
    # B 引用 A 的类型 → 422
    resp = client.post("/api/runs", headers=headers_b, json={"competitor_ids": [], "type_id": type_id, "card_count": 8})
    assert resp.status_code == 422
    # 停用类型 → 422（类型状态枚举 active/inactive）
    client.patch(f"/api/types/{t_b['id']}", headers=headers_b, json={"status": "inactive"})
    resp = client.post("/api/runs", headers=headers_b, json={"competitor_ids": [], "type_id": t_b["id"], "card_count": 8})
    assert resp.status_code == 422
    # 重复 id → 自动去重后只建对应快照（同一用户 A 再开一轮）
    gw_a.responses = [pains_json(), hook_json(), clusters_json(), cards_json(8)]
    out2 = start_run(client, headers_a, type_id, [comp_ids[0], comp_ids[0]])
    run2 = db_session.query(Run).filter(Run.id == out2["id"]).one()
    assert db_session.query(Snapshot).filter_by(run_id=run2.id).count() == 1


def test_service_restart_self_heal(db_session):
    """§7-13：预置 running run → 自愈 → failed(service_restart)、running 节点 failed、pending skipped。"""
    profile = db_session.query(Profile).first()
    if profile is None:
        user = User(username="heal", password_hash="x")
        db_session.add(user)
        db_session.flush()
        profile = Profile(user_id=user.id)
        db_session.add(profile)
        db_session.flush()
    run = Run(profile_id=profile.id, kind="topic", input_snapshot={}, status="running")
    db_session.add(run)
    db_session.flush()
    for seq, name in enumerate(topic_run_service.NODE_NAMES, start=1):
        db_session.add(NodeLog(run_id=run.id, seq=seq, node_name=name, status="running" if seq == 4 else "pending"))
    db_session.commit()
    healed = topic_run_service.reset_running_on_startup(db_session)
    assert healed == 1
    db_session.expire_all()
    run = db_session.get(Run, run.id)
    assert run.status == "failed" and run.error_code == "service_restart" and run.finished_at is not None
    nodes = _nodes(db_session, run.id)
    assert nodes[4].status == "failed" and nodes[4].error == "服务重启中断"
    assert all(n.status == "skipped" for s, n in nodes.items() if s != 4)


def test_node_semantic_retry_count(client, db_session, monkeypatch):
    """§7-14：gw 前两次抛错第三次成功 → retry_count=2、节点 success（不与 gateway 内部重试双计）。"""
    headers, gw, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=0)

    class Flaky(FakeGateway):
        def __init__(self, responses):
            super().__init__(responses=responses)
            self.n = 0

        def chat(self, messages, *, temperature: float = 0.3):
            self.n += 1
            if self.n <= 2:
                raise LlmError("网络抖动")
            return super().chat(messages, temperature=temperature)

    flaky = Flaky([pains_json()])
    monkeypatch.setattr(topic_run_service, "_gateway_factory", lambda: flaky)
    start_run(client, headers, type_id, [])
    run = _run_rows(db_session)
    nodes = _nodes(db_session, run.id)
    assert nodes[2].status == "success" and nodes[2].retry_count == 2, (
        f"node2={nodes[2].status} retry={nodes[2].retry_count} err={nodes[2].error} run={run.status}/{run.error_code}"
    )
    assert run.status == "failed" and run.error_code == "collect_empty"


def test_node1_profile_incomplete(client, db_session, monkeypatch):
    """§7-15：node1 档案缺必填 → failed(profile_incomplete)，0 次 LLM 调用。

    M1 API 层本身就禁止空必填项，这里直改库模拟「档案被改坏」的存量数据。
    """
    headers, gw, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=1)
    profile = db_session.query(Profile).one()
    profile.track = ""
    db_session.commit()
    db_session.expire_all()
    start_run(client, headers, type_id, comp_ids)
    run = _run_rows(db_session)
    assert run.status == "failed" and run.error_code == "profile_incomplete"
    nodes = _nodes(db_session, run.id)
    assert nodes[1].status == "failed" and "档案缺少必填项" in nodes[1].error
    assert len(gw.calls) == 0


def test_node5_cluster_empty(client, db_session, monkeypatch):
    """§7-15：node5 0 簇（重试耗尽仍空）→ failed(cluster_empty)。"""
    headers, gw, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=2)
    gw.responses = (
        [pains_json(), hook_json(), hook_json()]
        + ['{"clusters": []}'] * 4  # node 语义重试 ≤3 → 共 4 次调用
    )
    start_run(client, headers, type_id, comp_ids)
    run = _run_rows(db_session)
    assert run.status == "failed" and run.error_code == "cluster_empty"
    nodes = _nodes(db_session, run.id)
    assert nodes[5].status == "failed" and nodes[5].retry_count == 3


def test_card_count_bounds(client, db_session, monkeypatch):
    """§7-15：card_count 7/13 → 422。"""
    headers, _gw, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=1)
    for bad in (7, 13):
        resp = client.post(
            "/api/runs", headers=headers, json={"competitor_ids": comp_ids, "type_id": type_id, "card_count": bad}
        )
        assert resp.status_code == 422


def test_direction_length_limit(client, db_session, monkeypatch):
    """选题方向：上限 1000 字（2026-12-16 主理人口径）⇒ 1000 通过、1001 → 422。"""
    headers, _gw, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=1)
    base = {"competitor_ids": comp_ids, "type_id": type_id, "card_count": 8}
    ok_resp = client.post("/api/runs", headers=headers, json={**base, "direction": "话" * 1000})
    assert ok_resp.status_code == 202, ok_resp.text
    too_long = client.post("/api/runs", headers=headers, json={**base, "direction": "话" * 1001})
    assert too_long.status_code == 422, too_long.text


def test_usage_wiring(client, db_session, monkeypatch):
    """§7-16：run 引用后 GET /api/articles/{id} usage 含 run 引用行；列表 usage_count 真实。"""
    headers, gw, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=2)
    script_pipeline(gw, comp=2)
    out = start_run(client, headers, type_id, comp_ids)
    art = client.get(f"/api/articles/{comp_ids[0]}", headers=headers).json()
    assert art["usage"]["items"], "usage 应含快照引用"
    item = art["usage"]["items"][0]
    assert item["run_id"] == out["id"] and "Run#R" in item["label"] and item["kind"] == "topic"
    lst = client.get(f"/api/articles?origin=competitor", headers=headers).json()
    row = next(r for r in lst["items"] if r["id"] == comp_ids[0])
    assert row["usage_count"] == 1


def test_negative_samples_in_prompt(client, db_session, monkeypatch):
    """§7-8 前置断言（下一轮 generate prompt 含负样本形状）。"""
    headers, gw, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=2)
    script_pipeline(gw, comp=2)
    start_run(client, headers, type_id, comp_ids)
    run = _run_rows(db_session)
    topic = db_session.query(Topic).filter_by(run_id=run.id, status="candidate").first()
    # 驳回一张（理由 ≥10 字）→ rejection 落库
    resp = client.post(f"/api/topics/{topic.id}/reject", headers=headers, json={"reason": "这个主张跟我的定位冲突，不讲"})
    assert resp.status_code == 200
    rejection = db_session.query(Rejection).one()
    assert rejection.target_summary == topic.claim and rejection.target_kind == "topic"
    # 第二轮：prompt 断言含「已驳回主张：…｜理由：…」
    gw2 = gw
    gw2.responses = []
    script_pipeline(gw2, comp=2)
    start_run(client, headers, type_id, comp_ids)
    generate_msgs = [c for c in gw2.calls if "选题策划" in c[0]["content"]]
    assert any("已驳回主张：" in m["content"] and "｜理由：" in m["content"] for c in generate_msgs for m in c)


def test_avoid_published_toggle(client, db_session, monkeypatch):
    """验收优化（2026-12-13）：avoid_published=True（默认）→ generate 提示词带全部已发布内容主题
    （历史文章 + 已发布备选稿）；False → 不带。"""
    from app.models import Article, Topic
    from tests.script_helpers import make_generated_article, make_topic

    headers, gw, type_id, comp_ids, hist_ids = prepare_env(client, db_session, monkeypatch, comp=2, hist=1)
    hist_title = db_session.get(Article, hist_ids[0]).title
    # 一篇「已发布」备选稿（带来源选题主张）
    topic = make_topic(db_session, 1, claim="已发布备选稿的来源主张甲乙丙")
    pub_art = make_generated_article(db_session, 1, "已发布备选稿戊己庚")
    db_session.query(Article).filter_by(id=pub_art.id).update({"status": "published", "topic_id": topic.id})
    # 一篇「已采纳（未发布）」备选稿——不应进避让清单
    adopted_art = make_generated_article(db_session, 1, "未发布备选稿子丑寅")
    db_session.query(Article).filter_by(id=adopted_art.id).update({"status": "adopted"})
    db_session.commit()

    script_pipeline(gw)
    start_run(client, headers, type_id, comp_ids)  # 默认 avoid_published=True
    run = _last_run(db_session)
    assert run.status == "success"
    gen_call = [c for c in gw.calls if "选题策划" in c[0]["content"]][-1]
    user_msg = gen_call[1]["content"]
    assert hist_title in user_msg and "已发布备选稿戊己庚" in user_msg
    assert "已发布备选稿的来源主张甲乙丙" in user_msg
    assert "未发布备选稿子丑寅" not in user_msg  # adopted 不避让

    # 关掉开关 → 不带任何避让清单内容
    script_pipeline(gw)
    start_run(client, headers, type_id, comp_ids, avoid_published=False)
    run2 = _last_run(db_session)
    assert run2.status == "success"
    gen_call2 = [c for c in gw.calls if "选题策划" in c[0]["content"]][-1]
    user_msg2 = gen_call2[1]["content"]
    assert hist_title not in user_msg2 and "已发布备选稿戊己庚" not in user_msg2


def test_ref_snapshots_citation_persisted_and_sanitized(client, db_session, monkeypatch):
    """① 竞品骨架引用闭环：合法引用落库；幻觉的 snapshot_id / 不存在的层名被丢弃。"""
    headers, gw, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=2)
    cards = make_cards(
        8,
        refs=[
            {"snapshot_id": 1, "borrowed_layer": "hook"},          # 合法
            {"snapshot_id": 999, "borrowed_layer": "hook"},         # 幻觉快照
            {"snapshot_id": 1, "borrowed_layer": "not_a_layer"},    # 该骨架没有的层
        ],
    )
    gw.responses = [pains_json(), hook_json(), hook_json(), clusters_json(), json.dumps({"cards": cards}, ensure_ascii=False)]
    start_run(client, headers, type_id, comp_ids)
    run = _run_rows(db_session)
    assert run.status == "success"
    snaps = db_session.query(Snapshot).filter_by(run_id=run.id).all()
    snap0 = next(s for s in snaps if s.article_id == comp_ids[0])
    topics = db_session.query(Topic).filter_by(run_id=run.id).all()
    assert len(topics) == 8
    for t in topics:
        assert t.ref_snapshots == [{"snapshot_id": snap0.id, "borrowed_layer": "hook"}]


def test_ref_snapshots_all_invalid_becomes_empty(client, db_session, monkeypatch):
    """全是幻觉引用 → 落库为空数组（不因引用问题整轮作废）。"""
    headers, gw, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=1)
    cards = make_cards(8, refs=[{"snapshot_id": 888, "borrowed_layer": "hook"}])
    gw.responses = [pains_json(), hook_json(), clusters_json(), json.dumps({"cards": cards}, ensure_ascii=False)]
    start_run(client, headers, type_id, comp_ids)
    run = _run_rows(db_session)
    assert run.status == "success"
    topics = db_session.query(Topic).filter_by(run_id=run.id).all()
    assert topics and all(t.ref_snapshots == [] for t in topics)


def test_account_auto_feeds_its_competitors(client, db_session, monkeypatch):
    """② 对标账号：该账号下的活跃竞品自动并入本轮投喂素材，且作为口径进提示词。"""
    headers, gw, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=2)
    script_pipeline(gw, comp=2)
    resp = client.post(
        "/api/runs",
        headers=headers,
        json={
            "competitor_ids": [comp_ids[0]],
            "avoid_published": True,
            "type_id": type_id,
            "account": "对手号1",
            "direction": "AI 工具",
            "card_count": 8,
        },
    )
    assert resp.status_code == 202, resp.text
    run = _run_rows(db_session)
    snap = run.input_snapshot
    assert snap["account"] == "对手号1"
    # 用户只勾了 1 篇 → 账号下的第 2 篇被自动并入（共 2 篇）
    assert snap["competitor_ids"] == [comp_ids[0], comp_ids[1]]
    assert snap["account_competitor_ids"] == [comp_ids[1]]
    # 快照也定格了 2 篇（自动投喂的同样定格）
    assert db_session.query(Snapshot).filter_by(run_id=run.id).count() == 2
    # 提示词里带对标账号口径
    user_msg = gw.calls[-1][1]["content"]
    assert "本轮对标账号：对手号1" in user_msg


def test_account_without_usable_competitors_is_422(client, db_session, monkeypatch):
    """② 对标账号下没有可用竞品 → 422 明确报错（不静默跑）。"""
    headers, gw, type_id, comp_ids, _ = prepare_env(client, db_session, monkeypatch, comp=1)
    payload = {
        "competitor_ids": [comp_ids[0]],
        "avoid_published": True,
        "type_id": type_id,
        "account": "不存在的账号",
        "direction": "AI 工具",
        "card_count": 8,
    }
    resp = client.post("/api/runs", headers=headers, json=payload)
    assert resp.status_code == 422, resp.text
    assert "没有可用于投喂的竞品文章" in resp.json()["detail"]

    # 唯一一篇被归档 → 同样 422（提示可能都已归档）
    client.patch(f"/api/articles/{comp_ids[0]}", headers=headers, json={"status": "archived"})
    payload["account"] = "对手号0"
    resp = client.post("/api/runs", headers=headers, json=payload)
    assert resp.status_code == 422, resp.text
    assert "没有可用于投喂的竞品文章" in resp.json()["detail"]
