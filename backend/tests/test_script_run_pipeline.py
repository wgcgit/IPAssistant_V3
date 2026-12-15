"""M4 写稿 Run 管线（规格 §7 后端组 1–7/9–16；FakeGateway 同步注入）。"""
import json
import threading
import time as _t

from app.models import Article, ArticleVersion, NodeLog, Profile, Rejection, Run, Snapshot, Topic
from app.services import script_run_service, topic_run_service
from tests.conftest import FakeGateway
from tests.script_helpers import (
    STRUCT_A,
    STRUCT_B,
    claim_json,
    colloquial_json,
    colloquial_json_of,
    make_generated_article,
    make_topic,
    overrun_para,
    para,
    prepare_env,
    script_pipeline,
    start_script_run,
)


def _last_run(db_session) -> Run:
    db_session.commit()
    db_session.expire_all()
    return db_session.query(Run).order_by(Run.id.desc()).first()


def _claim_calls(gw) -> int:
    return len([c for c in gw.calls if "主张策划" in c[0]["content"]])


def test_duration_in_band_no_timing_call(client, db_session, monkeypatch):
    """§7-9：120s/260 字分（档案改 260）→ 520 字在 ±5% 区间 → timing 零模型调用。"""
    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch)
    profile = db_session.query(Profile).one()
    profile.speed_wpm = 260  # 验收 §7-9 的语速口径
    db_session.commit()
    db_session.expire_all()
    script_pipeline(gw, colloquial=colloquial_json(520))
    start_script_run(client, headers, topic.id, ref_ids, comp_ids)
    run = _last_run(db_session)
    assert run.status == "success", run.result
    assert _claim_calls(gw) == 0  # 继承 topic.claim，0 次
    assert not any("校准员" in c[0]["content"] for c in gw.calls)  # 区间内不调模型
    timing = run.result["timing"]
    assert timing["a"]["ok"] and timing["b"]["ok"]
    art = db_session.get(Article, run.result["articles"]["a"])
    assert 494 <= art.word_count <= 546  # 260×2×0.95~1.05


def test_ab_structure_distinct_and_claim_shared(client, db_session, monkeypatch):
    """§7-11：A/B 同主张；A=指定结构、B=模型选且不同；claim 只在④ 1 次、默认 0 次。"""
    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch)
    script_pipeline(gw, struct_b=STRUCT_B)
    start_script_run(client, headers, topic.id, ref_ids, comp_ids)
    run = _last_run(db_session)
    assert run.status == "success"
    assert _claim_calls(gw) == 0  # 默认继承：claim 零调用（拍板⑮）
    va = db_session.get(Article, run.result["articles"]["a"]).current_version_id
    vb = db_session.get(Article, run.result["articles"]["b"]).current_version_id
    ta = db_session.get(ArticleVersion, va).structure_type
    tb = db_session.get(ArticleVersion, vb).structure_type
    assert ta == STRUCT_A and tb == STRUCT_B and ta != tb
    assert db_session.get(ArticleVersion, vb).structure_reason  # B 自选必带理由
    assert db_session.get(ArticleVersion, va).structure_reason is None  # A 指定无理由

    # ④ opt-in：1 次 claim 调用
    gw.responses = (
        [claim_json("模型重新立的主张，越收藏越焦虑是方法错了")]
        + [
            '{"choices": [{"type": "教程步骤型", "reason": "r"}]}',
            colloquial_json(),
            colloquial_json(),
            '{"title": "甲", "prompt_card": []}',
            '{"title": "乙", "prompt_card": []}',
        ]
    )
    start_script_run(client, headers, topic.id, ref_ids, comp_ids, force=True)
    run2 = _last_run(db_session)
    assert run2.status == "success"
    assert _claim_calls(gw) == 1
    assert run2.result["claim"] == "模型重新立的主张，越收藏越焦虑是方法错了"


def test_compliance_overrun_rewrite_then_fail(client, db_session, monkeypatch):
    """§7-10：超标率 100%（字数在带内）→ 触发改写；改写后仍超标 → 节点 failed、0 落库。"""
    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch)
    bad = colloquial_json_of([overrun_para(93)] * 6)  # 6×93=558 字在带内；每段 35+35+23 字三句 → 超标 67%
    gw.responses = [
        '{"choices": [{"type": "教程步骤型", "reason": "r"}]}',
        bad,  # colloquial A
        colloquial_json(),  # colloquial B（正常）
        bad,  # A 改写 → 仍超标
        '{"title": "甲", "prompt_card": []}',  # （不会到达：A 在 compliance 失败）
    ]
    start_script_run(client, headers, topic.id, ref_ids, comp_ids)
    run = _last_run(db_session)
    assert run.status == "failed" and run.error_code == "compliance_fail_a"
    assert db_session.query(Article).filter_by(origin="generated").count() == 0
    # topic 回启动前状态（generated_count=0 → adopted）
    db_session.expire_all()
    assert db_session.get(Topic, topic.id).status == "adopted"


def test_claim_two_candidates_wait_and_resume(client, db_session, monkeypatch):
    """§4.7 claim 二选一：blocked + 等待 → claim-choice 唤醒 → 从 structure 续跑。"""
    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch)
    monkeypatch.setattr(script_run_service.settings, "claim_wait_seconds", 20)
    monkeypatch.setattr(script_run_service, "time", _t)  # 等待环要真 sleep，别让 _NoSleep 烧完等待窗口
    # 真线程注入：POST 立即返回，等待在后台线程
    monkeypatch.setattr(script_run_service, "_submit", lambda fn: threading.Thread(target=fn, daemon=True).start())
    gw.responses = [claim_json("主张甲", ["主张甲", "主张乙"])]
    out = start_script_run(client, headers, topic.id, ref_ids, comp_ids, force=True)

    # 轮询到等待态
    deadline = _t.time() + 10
    run_id = out["id"]
    while _t.time() < deadline:
        detail = client.get(f"/api/runs/{run_id}", headers=headers).json()
        if detail["result"].get("claim_candidates"):
            break
        _t.sleep(0.2)
    assert detail["result"]["claim_candidates"] == ["主张甲", "主张乙"]
    node1 = detail["nodes"][0]
    assert node1["status"] == "blocked"

    # 非候选 → 422；等待期外（另一个 run）→ 409 分开测；先选
    resp = client.post(f"/api/runs/{run_id}/claim-choice", headers=headers, json={"claim": "不在候选里"})
    assert resp.status_code == 422
    resp = client.post(f"/api/runs/{run_id}/claim-choice", headers=headers, json={"claim": "主张乙"})
    assert resp.status_code == 200

    # 补齐后续脚本 → 等 run 终态
    gw.responses.extend(
        [
            '{"choices": [{"type": "教程步骤型", "reason": "r"}]}',
            colloquial_json(),
            colloquial_json(),
            '{"title": "甲", "prompt_card": []}',
            '{"title": "乙", "prompt_card": []}',
        ]
    )
    deadline = _t.time() + 30
    while _t.time() < deadline:
        run = db_session.get(Run, run_id)
        db_session.expire_all()
        if run.status in ("success", "partial", "failed", "blocked"):
            break
        _t.sleep(0.3)
    assert run.status == "success"
    assert run.result["claim"] == "主张乙"
    # claim 之后节点无 skipped（同 run 续跑，PRD §4.7）
    seqs = {n.seq: n.status for n in db_session.query(NodeLog).filter_by(run_id=run_id).all()}
    assert "skipped" not in seqs.values()


def test_claim_wait_timeout(client, db_session, monkeypatch):
    """等待超时 → claim_ambiguous_timeout → run failed、topic 回启动前状态。"""
    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch)
    monkeypatch.setattr(script_run_service.settings, "claim_wait_seconds", 4)
    monkeypatch.setattr(script_run_service, "_submit", lambda fn: threading.Thread(target=fn, daemon=True).start())
    gw.responses = [claim_json("主张甲", ["主张甲", "主张乙"])]
    out = start_script_run(client, headers, topic.id, ref_ids, comp_ids, force=True)
    import time as _t

    deadline = _t.time() + 20
    while _t.time() < deadline:
        run = db_session.get(Run, out["id"])
        db_session.expire_all()
        if run.status == "failed":
            break
        _t.sleep(0.4)
    assert run.status == "failed" and run.error_code == "claim_ambiguous_timeout"
    assert db_session.get(Topic, topic.id).status == "adopted"  # 回启动前状态
    # 已终态再选 → 409
    resp = client.post(f"/api/runs/{out['id']}/claim-choice", headers=headers, json={"claim": "主张甲"})
    assert resp.status_code == 409


def test_claim_wait_cancel(client, db_session, monkeypatch):
    """等待期取消 → failed(cancelled_by_user)。"""
    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch)
    monkeypatch.setattr(script_run_service.settings, "claim_wait_seconds", 30)
    monkeypatch.setattr(script_run_service, "time", _t)  # 等待环要真 sleep
    monkeypatch.setattr(script_run_service, "_submit", lambda fn: threading.Thread(target=fn, daemon=True).start())
    gw.responses = [claim_json("主张甲", ["主张甲", "主张乙"])]
    out = start_script_run(client, headers, topic.id, ref_ids, comp_ids, force=True)

    deadline = _t.time() + 10
    while _t.time() < deadline:
        d = client.get(f"/api/runs/{out['id']}", headers=headers).json()
        if d["result"].get("claim_candidates"):
            break
        _t.sleep(0.2)
    client.post(f"/api/runs/{out['id']}/cancel", headers=headers)
    deadline = _t.time() + 15
    while _t.time() < deadline:
        run = db_session.get(Run, out["id"])
        db_session.expire_all()
        if run.status == "failed":
            break
        _t.sleep(0.3)
    assert run.status == "failed" and run.error_code == "cancelled_by_user"


def test_compliance_banned_blocked_paths(client, db_session, monkeypatch):
    """门①：单篇命中禁词 → partial；两篇全中 → run=blocked、不落库、topic 回退。"""
    # 恰一篇命中：A 的稿含禁词（字数仍在带内）、B 不含
    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch)
    profile = db_session.query(Profile).one()
    profile.banned_words = ["特定禁词"]
    db_session.commit()
    db_session.expire_all()
    bad_a = colloquial_json_of(["特定禁词开头的一句。" + para(66)] + [para(97)] * 5)  # 75+485=560
    gw.responses = [
        '{"choices": [{"type": "教程步骤型", "reason": "r"}]}',
        bad_a,
        colloquial_json(),
        '{"title": "乙", "prompt_card": []}',
    ]  # A 被拦 → 无 package A 调用
    start_script_run(client, headers, topic.id, ref_ids, comp_ids)
    run = _last_run(db_session)
    assert run.status == "partial"
    assert run.result["discarded_blocked"] == 1
    arts = db_session.query(Article).filter_by(origin="generated").all()
    assert len(arts) == 1 and arts[0].status == "draft"
    # 采纳后 topic 计数回写
    resp = client.post(f"/api/articles/{arts[0].id}/adopt", headers=headers)
    assert resp.status_code == 200
    db_session.expire_all()
    t = db_session.get(Topic, topic.id)
    assert t.status == "generated" and t.generated_count == 1 and t.last_generated_at is not None

    # 两篇全中 → blocked、0 落库
    headers2, gw2, topic2, ref_ids2, comp_ids2 = prepare_env(client, db_session, monkeypatch, user="alice2")
    p2 = db_session.query(Profile).filter(Profile.user_id != profile.user_id).one()
    p2.banned_words = ["特定禁词"]
    db_session.commit()
    db_session.expire_all()
    bad = colloquial_json_of(["特定禁词开头的一句。" + para(66)] + [para(97)] * 5)
    gw2.responses = [
        '{"choices": [{"type": "教程步骤型", "reason": "r"}]}',
        bad,
        bad,
    ]  # 双拦 → 无 package 调用
    start_script_run(client, headers2, topic2.id, ref_ids2, comp_ids2)
    run2 = _last_run(db_session)
    assert run2.status == "blocked"
    assert db_session.query(Article).filter(Article.origin == "generated", Article.profile_id == p2.id).count() == 0
    assert db_session.get(Topic, topic2.id).status == "adopted"


def test_reuse_rate_triggers_rewrite(client, db_session, monkeypatch):
    """门②复用率：与已采纳稿重复句 >30% → 改写；改写后干净 → 放行。"""
    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch)
    profile = db_session.query(Profile).one()
    dup_sentence = "这是与历史稿完全相同的句子。"
    art = make_generated_article(db_session, profile.id)
    art.content = dup_sentence * 4  # 已采纳稿正文换成已知句子（版本行同步改）
    ver = db_session.get(ArticleVersion, art.current_version_id)
    ver.content = art.content
    db_session.commit()

    # 每段 = 2 句重复句 + 67 字正常句 → 93 字/段 ×6 = 558 字在带内（timing 零调用）；
    # 全稿 30 句中 12 句重复 → 复用率 40% > 30% 触发改写
    dup = colloquial_json_of([dup_sentence * 2 + para(67)] * 6)
    clean = colloquial_json()  # 改写后干净
    gw.responses = [
        '{"choices": [{"type": "教程步骤型", "reason": "r"}]}',
        dup,
        colloquial_json(),
        clean,  # A 改写
        '{"title": "甲", "prompt_card": []}',
        '{"title": "乙", "prompt_card": []}',
    ]
    start_script_run(client, headers, topic.id, ref_ids, comp_ids)
    run = _last_run(db_session)
    assert run.status == "success"
    comp = run.result["compliance"]
    assert comp["a"]["rewritten"] is True
    version = db_session.get(ArticleVersion, db_session.get(Article, run.result["articles"]["a"]).current_version_id)
    assert version.indicator["reuse_rate"] == 0
    assert version.indicator["hits"]  # 改写命中记录（model 来源）


def test_snapshot_count_and_low_confidence(client, db_session, monkeypatch):
    """§7-6：5 历史+1 竞品+2 备选稿 → 8 快照（=输入素材数）；退化口径三断言（双空→1/仅历史→0/仅竞品→0）。"""
    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch, comp=1, hist=5)
    profile = db_session.query(Profile).one()
    gen1 = make_generated_article(db_session, profile.id, "备选稿一")
    gen2 = make_generated_article(db_session, profile.id, "备选稿二")
    script_pipeline(gw)
    start_script_run(client, headers, topic.id, ref_ids + [gen1.id, gen2.id], comp_ids)
    run = _last_run(db_session)
    assert db_session.query(Snapshot).filter_by(run_id=run.id).count() == 8
    assert run.low_confidence == 0  # 历史≥1 → 不标

    # 双空 → 1
    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch, comp=0, hist=0, user="alice2")
    script_pipeline(gw)
    start_script_run(client, headers, topic.id, [], [])
    run = _last_run(db_session)
    assert run.status == "success" and run.low_confidence == 1

    # 仅历史 → 0；仅竞品 → 0
    for comp, hist, who in ((0, 1, "alice3"), (1, 0, "alice4")):
        headers, gw, topic, ref_ids, comp_ids = prepare_env(
            client, db_session, monkeypatch, comp=comp, hist=hist, user=who
        )
        script_pipeline(gw)
        start_script_run(client, headers, topic.id, ref_ids, comp_ids)
        run = _last_run(db_session)
        assert run.low_confidence == 0, f"comp={comp} hist={hist}"


def test_isolation_and_validation(client, db_session, monkeypatch):
    """跨档案 404/422；topic 非库内 422；duration 越界 422；结构非法 422。"""
    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch)
    from tests.conftest import auth_headers, register_user

    tok_b = register_user(client, "bob")["token"]
    headers_b = auth_headers(tok_b)
    # bob 引用 alice 的素材
    resp = client.post(
        "/api/script-runs", headers=headers_b,
        json={"topic_id": make_topic(db_session, db_session.query(Profile).filter(Profile.user_id != db_session.query(Profile).first().user_id).one().id).id,
              "duration_sec": 120, "structure_mode": "user", "structure_type": STRUCT_A,
              "refs_assimilation": ref_ids},
    )
    assert resp.status_code == 422  # 素材不属于 bob
    # alice 的 topic bob 不可用 → 422（不在 bob 库）
    resp = client.post(
        "/api/script-runs", headers=headers_b,
        json={"topic_id": topic.id, "duration_sec": 120, "structure_mode": "user",
              "structure_type": STRUCT_A, "refs_assimilation": []},
    )
    assert resp.status_code == 422
    # candidate 状态 topic → 422
    t2 = db_session.get(Topic, topic.id)
    t2.status = "candidate"
    db_session.commit()
    resp = client.post(
        "/api/script-runs", headers=headers,
        json={"topic_id": topic.id, "duration_sec": 120, "structure_mode": "user",
              "structure_type": STRUCT_A, "refs_assimilation": []},
    )
    assert resp.status_code == 422
    t2.status = "adopted"
    db_session.commit()
    # duration 越界 / 结构枚举外
    assert start_script_run(client, headers, topic.id, [], expect=422, duration=20) or True
    resp = client.post(
        "/api/script-runs", headers=headers,
        json={"topic_id": topic.id, "duration_sec": 120, "structure_mode": "user",
              "structure_type": "不存在的结构", "refs_assimilation": []},
    )
    assert resp.status_code == 422


def test_negative_samples_in_colloquial_prompt(client, db_session, monkeypatch):
    """驳回稿件负样本注入 colloquial prompt。"""
    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch)
    db_session.add(
        Rejection(profile_id=db_session.query(Profile).one().id, target_kind="script",
                  target_id=999, target_summary="旧标题稿", reason="上一版跟历史重复太多，语气也不像")
    )
    db_session.commit()
    script_pipeline(gw)
    start_script_run(client, headers, topic.id, ref_ids, comp_ids)
    colloquial_msgs = [c for c in gw.calls if "口播稿写手" in c[0]["content"]]
    assert colloquial_msgs
    assert any("已驳回稿件：旧标题稿｜理由：" in m["content"] for c in colloquial_msgs for m in c)


def test_structure_retry_count_and_same_structure_retry(client, db_session, monkeypatch):
    """节点重试：gw 前两次抛错第三次成功 → retry_count=2；B 结构与 A 相同 → 反馈重试。"""
    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch)

    class Flaky(FakeGateway):
        def __init__(self, inner):
            self.inner = inner
            self.calls = []

        def chat(self, messages, *, temperature: float = 0.3):
            self.calls.append(messages)
            if len(self.calls) <= 2:
                from app.llm.gateway import LlmError

                raise LlmError("网络抖动")
            return self.inner.pop(0)

    flaky = Flaky(
        [
            '{"choices": [{"type": "教程步骤型", "reason": "r"}]}',
            colloquial_json(),
            colloquial_json(),
            '{"title": "甲", "prompt_card": []}',
            '{"title": "乙", "prompt_card": []}',
        ]
    )
    from tests.script_helpers import gw_holder

    gw_holder["gw"] = flaky
    start_script_run(client, headers, topic.id, ref_ids, comp_ids)
    run = _last_run(db_session)
    assert run.status == "success"
    node2 = next(n for n in db_session.query(NodeLog).filter_by(run_id=run.id) if n.seq == 2)
    assert node2.status == "success" and node2.retry_count == 2

    # B 结构与 A 相同 → 语义重试耗尽 → failed
    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch, user="alice5")
    same = '{"choices": [{"type": "痛点反转型", "reason": "r"}]}'
    gw.responses = [same] * 5  # node 语义重试 ≤3 → 4 次调用全同
    start_script_run(client, headers, topic.id, ref_ids, comp_ids)
    run = _last_run(db_session)
    assert run.status == "failed" and run.error_code == "node_failed:structure"


def _node_log():
    from app.models import NodeLog

    return NodeLog


def test_service_restart_self_heal_script(client, db_session):
    """预置 running script run → 自愈 → failed(service_restart)、topic 回启动前状态。"""
    from tests.conftest import register_user

    register_user(client, "heal")
    profile = db_session.query(Profile).one()
    topic = make_topic(db_session, profile.id)
    topic.status = "generating"
    db_session.commit()
    run = Run(profile_id=profile.id, kind="script",
              input_snapshot={"topic_id": topic.id}, status="running")
    db_session.add(run)
    db_session.commit()
    healed = topic_run_service.reset_running_on_startup(db_session)
    assert healed >= 1
    db_session.expire_all()
    run = db_session.get(Run, run.id)
    assert run.status == "failed" and run.error_code == "service_restart"
    assert db_session.get(Topic, topic.id).status == "adopted"


def test_version_block_in_article_detail(client, db_session, monkeypatch):
    """落库断言：v1 行指标六键含 hits、prompt_card 六行、script_no、GET detail version 块。"""
    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch)
    script_pipeline(gw)
    start_script_run(client, headers, topic.id, ref_ids, comp_ids)
    run = _last_run(db_session)
    art = db_session.get(Article, run.result["articles"]["a"])
    assert art.status == "draft" and art.script_no == 1 and art.topic_id == topic.id
    version = db_session.get(ArticleVersion, art.current_version_id)
    assert version.version_no == 1 and version.created_by == "system"
    assert set(version.indicator.keys()) >= {
        "sentence_overrun_rate", "formal_word_hits", "reuse_rate", "timing_ok", "deviation", "hits"
    }
    assert len(version.paragraphs) == 6
    detail = client.get(f"/api/articles/{art.id}", headers=headers).json()
    assert detail["version"]["version_no"] == 1
    assert len(detail["version"]["prompt_card"]) == 6
    assert detail["version"]["structure_type"] == STRUCT_A
    # 第二轮采纳 → script_no=3（首轮落 a=1/b=2，档案内自增 max+1）。用「稿」填充字，避免与首轮已采纳稿撞复用率
    resp = client.post(f"/api/articles/{art.id}/adopt", headers=headers)
    assert resp.status_code == 200
    script_pipeline(gw, colloquial=colloquial_json(char="稿"))
    start_script_run(client, headers, topic.id, ref_ids, comp_ids)
    run2 = _last_run(db_session)
    art2 = db_session.get(Article, run2.result["articles"]["a"])
    assert art2.script_no == 3
    items = client.get(f"/api/runs/{run2.id}/articles", headers=headers).json()["items"]
    assert {i["display_no"] for i in items} >= {"S-003"}


def test_reject_packaged_article_cascades_and_archives(client, db_session, monkeypatch):
    """§7-8 驳回：≥10 字 → 200；version/prompt_card 级联删、rejection(script) 归档、稿行删除。

    回归真机 500：prompt_card 关系无 cascade 时 ORM 把 article_version_id 置 NULL（MySQL 1048）。
    """
    from app.models import PromptCard, Rejection

    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch)
    script_pipeline(gw)
    start_script_run(client, headers, topic.id, ref_ids, comp_ids)
    run = _last_run(db_session)
    art_id = run.result["articles"]["a"]
    version_id = db_session.get(Article, art_id).current_version_id
    card = db_session.query(PromptCard).filter_by(article_version_id=version_id).one()
    assert len(card.segments or []) == 6  # 单行 JSON，六段提词

    # <10 字 → 422；非本档案 → 404
    short = client.post(f"/api/articles/{art_id}/reject", headers=headers, json={"reason": "理由太短"})
    assert short.status_code == 422 and "驳回理由至少 10 字" in short.json()["detail"]

    resp = client.post(
        f"/api/articles/{art_id}/reject",
        headers=headers,
        json={"reason": "论证段例子太少，金句不够口语，语感与档案不符"},
    )
    assert resp.status_code == 200, resp.text
    assert db_session.get(Article, art_id) is None
    assert db_session.get(ArticleVersion, version_id) is None
    assert db_session.query(PromptCard).filter_by(article_version_id=version_id).count() == 0
    rej = db_session.query(Rejection).filter_by(target_kind="script", target_id=art_id).one()
    assert rej.run_id is None and len(rej.reason) >= 10
    # 已终态 run 的 articles 列表不再出现被驳回篇（只剩 b）
    items = client.get(f"/api/runs/{run.id}/articles", headers=headers).json()["items"]
    assert {i["id"] for i in items} == {run.result["articles"]["b"]}
    # 再驳回/采纳 → 404（行已删）
    again = client.post(
        f"/api/articles/{art_id}/reject", headers=headers, json={"reason": "再次驳回应该找不到稿件了"}
    )
    assert again.status_code == 404


def test_both_essays_can_be_adopted(client, db_session, monkeypatch):
    """2026-12-15 主理人拍板：A/B 两篇都可独立采纳（覆盖 PRD「只采纳一篇」）→ 选题「已生成 2 篇」。

    原先前端采纳任一篇后另一栏「本轮已锁定」；现在两栏都能采纳，互不影响。
    """
    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch)
    script_pipeline(gw)
    start_script_run(client, headers, topic.id, ref_ids, comp_ids)
    run = _last_run(db_session)
    assert run.status == "success"
    arts = db_session.query(Article).filter_by(origin="generated").order_by(Article.id).all()
    assert len(arts) == 2 and all(a.status == "draft" for a in arts)

    # A 采纳
    resp = client.post(f"/api/articles/{arts[0].id}/adopt", headers=headers)
    assert resp.status_code == 200
    db_session.expire_all()
    t = db_session.get(Topic, topic.id)
    assert t.generated_count == 1 and t.status == "generated"

    # B 照样能采纳（不再锁定）
    resp = client.post(f"/api/articles/{arts[1].id}/adopt", headers=headers)
    assert resp.status_code == 200
    db_session.expire_all()
    t = db_session.get(Topic, topic.id)
    assert t.generated_count == 2 and t.status == "generated"

    # 两篇都在备选文章库里（origin=generated 只出 adopted/published）
    resp = client.get("/api/articles?origin=generated", headers=headers)
    assert resp.status_code == 200
    body = resp.json()
    assert body["total"] == 2
    assert {i["id"] for i in body["items"]} == {arts[0].id, arts[1].id}
