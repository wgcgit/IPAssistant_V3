"""M5 备选库与发布回流（规格 §5 后端 10 组）：修订链 §7-7 / 发布 §7-16 / refs 两态 / rerun / node_statuses。"""
from app.models import Article, ArticleVersion, PromptCard, Run, Snapshot, Topic
import json

from tests.script_helpers import (
    SEG_LABELS,
    STRUCT_B,
    card_row,
    colloquial_json,
    make_generated_article,
    make_topic,
    para,
    prepare_env,
    script_pipeline,
    start_script_run,
    structure_choices_json,
)


def _last_run(db_session) -> Run:
    db_session.commit()
    db_session.expire_all()
    return db_session.query(Run).order_by(Run.id.desc()).first()


def _version_dict(db_session, version_id: int) -> dict:
    v = db_session.get(ArticleVersion, version_id)
    return {"content": v.content, "indicator": v.indicator, "paragraphs": v.paragraphs}


def _make_adopted_article(client, db_session, monkeypatch):
    """跑一轮写稿并采纳 A 稿（真落库：version v1 + prompt_card + run_id + topic 回写）。"""
    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch)
    script_pipeline(gw)
    start_script_run(client, headers, topic.id, ref_ids, comp_ids)
    run = _last_run(db_session)
    art = db_session.get(Article, run.result["articles"]["a"])
    resp = client.post(f"/api/articles/{art.id}/adopt", headers=headers)
    assert resp.status_code == 200
    db_session.expire_all()
    return headers, topic, db_session.get(Article, art.id)


def test_publish_lifecycle_and_history_merge(client, db_session, monkeypatch):
    """§7-16：adopted→published 只改状态；历史视图并入同一条目；再发布/其他来源 409。"""
    headers, topic, art = _make_adopted_article(client, db_session, monkeypatch)
    versions_before = db_session.query(ArticleVersion).filter_by(article_id=art.id).count()
    published_at_before = art.published_at

    resp = client.post(f"/api/articles/{art.id}/publish", headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"id": art.id, "status": "published"}
    db_session.expire_all()
    art = db_session.get(Article, art.id)
    assert art.status == "published" and art.published_at is not None and art.published_at != published_at_before
    # 不建版本、正文不动（验收 §7-16）
    assert db_session.query(ArticleVersion).filter_by(article_id=art.id).count() == versions_before
    assert art.word_count > 0 and art.content  # 未清空/未冻结副本，正文原地不动

    # 历史文章视图并入：同一条目出现，origin=generated；DB 实体数不变（无副本行）
    total_entities = db_session.query(Article).count()
    items = client.get("/api/articles?origin=history&page_size=100", headers=headers).json()
    hit = [i for i in items["items"] if i["id"] == art.id]
    assert len(hit) == 1 and hit[0]["origin"] == "generated" and hit[0]["status"] == "published"
    assert hit[0]["display_no"] == f"S-{art.script_no:03d}" and hit[0]["topic_id"] == topic.id
    assert db_session.query(Article).count() == total_entities

    # 再发布 409；draft 409；history 稿 409
    again = client.post(f"/api/articles/{art.id}/publish", headers=headers)
    assert again.status_code == 409
    hist = client.post(
        "/api/articles", headers=headers, json={"origin": "history", "title": "H", "content": "字" * 60}
    ).json()
    assert client.post(f"/api/articles/{hist['id']}/publish", headers=headers).status_code == 409


def test_revision_chain_and_v1_immutable(client, db_session, monkeypatch):
    """§7-7：修订 2 次 → v1/v2/v3；v1/v2 行逐字段不变；v3 指标本地重算（不调模型）。"""
    headers, topic, art = _make_adopted_article(client, db_session, monkeypatch)
    v1_snapshot = _version_dict(db_session, art.current_version_id)

    # v2：塞 3 个书面词 + 2 句与另一篇已采纳稿相同的句子 → formal=3、reuse>0（本地重算断言）
    other = make_generated_article(db_session, art.profile_id, "另一篇已采纳")  # 句子=已采纳稿正文 ×20
    assert other.id != art.id
    blocks_v2 = [
        "首先这一段换个说法讲钩子。已采纳稿正文。已采纳稿正文。" + para(30),
        para(80),
        para(80),
        "其次这一段讲论证。" + para(60),
        "综上所述金句一下。" + para(55),
        para(80),
    ]
    resp = client.post(
        f"/api/articles/{art.id}/revisions",
        headers=headers,
        json={"title": "修订标题一", "content": "\n\n".join(blocks_v2)},
    )
    assert resp.status_code == 200, resp.text
    v2_out = resp.json()
    assert v2_out["version_no"] == 2
    assert v2_out["indicator"]["formal_word_hits"] == 3  # 首先/其次/综上所述 去重命中
    assert v2_out["indicator"]["reuse_rate"] > 0
    assert v2_out["word_count"] > 0

    # v3：短稿 → timing 未达标；塞禁词 → system hits
    from app.models import Profile

    db_session.query(Profile).filter_by(id=art.profile_id).update({"banned_words": ["特定禁词"]})
    db_session.commit()
    blocks_v3 = ["特定禁词出现在钩子段。" + para(12)] + [para(20) for _ in range(5)]
    resp = client.post(
        f"/api/articles/{art.id}/revisions",
        headers=headers,
        json={"title": "修订标题二", "content": "\n\n".join(blocks_v3)},
    )
    assert resp.status_code == 200, resp.text
    v3_out = resp.json()
    assert v3_out["version_no"] == 3
    assert v3_out["indicator"]["timing_ok"] == 0 and v3_out["indicator"]["deviation"] < -0.5
    assert any(h["source"] == "system" and "特定禁词" in h["text"] for h in v3_out["indicator"]["hits"])

    # v1/v2 行不变（内容哈希口径）；current_version_id → v3；article 行已更新
    db_session.expire_all()
    assert _version_dict(db_session, _vid(db_session, art.id, 1)) == v1_snapshot
    assert db_session.get(Article, art.id).current_version_id == _vid(db_session, art.id, 3)
    updated = db_session.get(Article, art.id)
    assert updated.title == "修订标题二" and updated.word_count == v3_out["word_count"]
    assert updated.status == "adopted"  # 修订不改状态
    assert db_session.query(ArticleVersion).filter_by(article_id=art.id).count() == 3


def _vid(db_session, article_id: int, version_no: int) -> int:
    return (
        db_session.query(ArticleVersion.id)
        .filter_by(article_id=article_id, version_no=version_no)
        .one()[0]
    )


def test_revision_boundaries(client, db_session, monkeypatch):
    """修订边界：段数≠6 422/标题空 422/draft 409/history·competitor 409/published 可修订/跨档案 404。"""
    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch)
    script_pipeline(gw)
    start_script_run(client, headers, topic.id, ref_ids, comp_ids)
    run = _last_run(db_session)
    draft_id = run.result["articles"]["a"]

    # draft 修订/发布 409
    assert (
        client.post(
            f"/api/articles/{draft_id}/revisions",
            headers=headers,
            json={"title": "t", "content": "\n\n".join([para(30)] * 6)},
        ).status_code
        == 409
    )

    # 采纳后：≠6 段 422、标题空 422
    client.post(f"/api/articles/{draft_id}/adopt", headers=headers)
    bad = client.post(
        f"/api/articles/{draft_id}/revisions",
        headers=headers,
        json={"title": "t", "content": "\n\n".join([para(30)] * 5)},
    )
    assert bad.status_code == 422 and "六段" in bad.json()["detail"]
    bad_title = client.post(
        f"/api/articles/{draft_id}/revisions",
        headers=headers,
        json={"title": "  ", "content": "\n\n".join([para(30)] * 6)},
    )
    assert bad_title.status_code == 422

    # published 修订成功且保持 published
    assert client.post(f"/api/articles/{draft_id}/publish", headers=headers).status_code == 200
    ok = client.post(
        f"/api/articles/{draft_id}/revisions",
        headers=headers,
        json={"title": "发布后修订", "content": "\n\n".join([para(30)] * 6)},
    )
    assert ok.status_code == 200
    db_session.expire_all()
    assert db_session.get(Article, draft_id).status == "published"

    # history / competitor 修订 409；跨档案 404
    hist = client.post(
        "/api/articles", headers=headers, json={"origin": "history", "title": "H", "content": "字" * 60}
    ).json()
    assert (
        client.post(
            f"/api/articles/{hist['id']}/revisions",
            headers=headers,
            json={"title": "t", "content": "\n\n".join([para(30)] * 6)},
        ).status_code
        == 409
    )
    from tests.conftest import auth_headers, register_user

    tok_b = register_user(client, "bob")["token"]
    assert (
        client.post(
            f"/api/articles/{draft_id}/revisions",
            headers=auth_headers(tok_b),
            json={"title": "t", "content": "\n\n".join([para(30)] * 6)},
        ).status_code
        == 404
    )


def test_revision_prompt_card_inheritance(client, db_session, monkeypatch):
    """拍板③：新版本卡文案字段继承旧版、seconds/cumulative 按占比 × 新时长重算；无旧卡 → rows=[]。"""
    headers, topic, art = _make_adopted_article(client, db_session, monkeypatch)
    v1_card = (
        db_session.query(PromptCard).filter_by(article_version_id=art.current_version_id).one()
    )
    old_rows = [dict(r) for r in v1_card.segments]

    short_blocks = [para(20) for _ in range(6)]  # 120 字 → est=26s（旧 120s）
    resp = client.post(
        f"/api/articles/{art.id}/revisions",
        headers=headers,
        json={"title": "短稿修订", "content": "\n\n".join(short_blocks)},
    )
    assert resp.status_code == 200
    est_new = resp.json()["est_duration_sec"]
    v2_card = (
        db_session.query(PromptCard)
        .filter_by(article_version_id=_vid(db_session, art.id, 2))
        .one()
    )
    assert len(v2_card.segments) == 6
    assert [r["first_prompt"] for r in v2_card.segments] == [r["first_prompt"] for r in old_rows]
    assert [r["breath"] for r in v2_card.segments] == [r["breath"] for r in old_rows]
    assert [r["emphasis"] for r in v2_card.segments] == [r["emphasis"] for r in old_rows]
    # 秒数按旧占比缩放：旧每段 20/120 → 新每段 round(20/120*est)
    expected = round(20 / 120 * est_new)
    assert all(r["seconds"] == expected for r in v2_card.segments)
    assert v2_card.segments[-1]["cumulative"] == expected * 6

    # 无旧卡路径（拍板③兜底，M5 走查后新增）：直插一条 adopted 无卡稿 → 修订后生成六行骨架卡
    bare = make_generated_article(db_session, art.profile_id, "无卡稿")
    db_session.query(Article).filter_by(id=bare.id).update({"current_version_id": _vid_of_bare(db_session, bare.id)})
    db_session.commit()
    resp2 = client.post(
        f"/api/articles/{bare.id}/revisions",
        headers=headers,
        json={"title": "无卡修订", "content": "\n\n".join([para(40)] * 6)},
    )
    assert resp2.status_code == 200
    bare_card = (
        db_session.query(PromptCard)
        .filter_by(article_version_id=_vid(db_session, bare.id, 2))
        .one()
    )
    assert len(bare_card.segments) == 6
    assert [r["seg"] for r in bare_card.segments] == ["钩子", "共鸣", "主张", "论证", "金句", "行动"]
    assert all(r["seconds"] >= 1 for r in bare_card.segments)
    assert bare_card.segments[-1]["cumulative"] == sum(r["seconds"] for r in bare_card.segments)


def _vid_of_bare(db_session, article_id: int) -> int:
    return (
        db_session.query(ArticleVersion.id)
        .filter_by(article_id=article_id, version_no=1)
        .one()[0]
    )


def test_refs_snapshot_states_and_snapshot_api(client, db_session, monkeypatch):
    """拍板⑥⑧：refs 返回 run 全部快照、改原文→changed 其余 same；snapshot 详情 200/跨档案 404。"""
    headers, topic, art = _make_adopted_article(client, db_session, monkeypatch)
    run_id = art.run_id
    assert run_id is not None
    snaps = db_session.query(Snapshot).filter_by(run_id=run_id).all()
    assert len(snaps) >= 2  # prepare_env 默认 1 历史 + 1 竞品

    resp = client.get(f"/api/articles/{art.id}/refs", headers=headers)
    assert resp.status_code == 200
    items = resp.json()["items"]
    assert len(items) == len(snaps)
    assert all(i["ref_state"] == "same" for i in items)

    # 改其中一篇原文（未被快照引用禁删，可改）→ 黄点；其余仍绿
    target_snap = snaps[0]
    src = db_session.get(Article, target_snap.article_id)
    client.put(
        f"/api/articles/{src.id}",
        headers=headers,
        json={
            "title": src.title,
            "content": "这是修改后的正文，与快照完全不同。" * 5,
            "source_url": src.source_url,
            "account_name": src.account_name,
        },
    )
    items2 = client.get(f"/api/articles/{art.id}/refs", headers=headers).json()["items"]
    by_id = {i["snapshot_id"]: i for i in items2}
    assert by_id[target_snap.id]["ref_state"] == "changed"
    assert sum(1 for i in items2 if i["ref_state"] == "same") == len(snaps) - 1

    # snapshot 详情 200（title=素材当前标题、含外链与 Run 号）
    detail = client.get(f"/api/snapshots/{snaps[1].id}", headers=headers).json()
    assert detail["id"] == snaps[1].id and detail["run_id"] == run_id
    assert detail["content_copy"] and "Run" not in detail.keys()
    assert detail["title"] == db_session.get(Article, snaps[1].article_id).title

    # history 稿 refs 409；跨档案 refs/snapshot 404
    hist = client.post(
        "/api/articles", headers=headers, json={"origin": "history", "title": "H", "content": "字" * 60}
    ).json()
    assert client.get(f"/api/articles/{hist['id']}/refs", headers=headers).status_code == 409
    from tests.conftest import auth_headers, register_user

    tok_b = register_user(client, "bob")["token"]
    assert client.get(f"/api/articles/{art.id}/refs", headers=auth_headers(tok_b)).status_code == 404
    assert client.get(f"/api/snapshots/{snaps[0].id}", headers=auth_headers(tok_b)).status_code == 404


def test_rerun_topic_and_script(client, db_session, monkeypatch):
    """拍板⑨：rerun 复用 input_snapshot 发新 run（校验全新跑）；素材/选题失效 422；跨档案 404。"""
    from tests.conftest import FakeGateway
    from tests.script_helpers import inject_sync, gw_holder
    from tests.script_helpers import script_pipeline as script_pipe
    from tests.topic_helpers import prepare_env as base_prepare_env
    from tests.topic_helpers import script_pipeline as topic_pipeline
    from tests.topic_helpers import start_run

    headers, gw, type_id, comp_ids, hist_ids = base_prepare_env(client, db_session, monkeypatch, comp=2, hist=1)
    topic_pipeline(gw)  # 老 topic run 的响应队列（重跑轮队列已耗尽也不影响断言——rerun 只验 202+快照）
    old = start_run(client, headers, type_id, comp_ids, hist_ids)
    resp = client.post(f"/api/runs/{old['id']}/rerun", headers=headers)
    assert resp.status_code == 202, resp.text
    new = _last_run(db_session)
    assert new.id != old["id"] and new.kind == "topic"
    assert new.input_snapshot["type_id"] == type_id
    assert new.input_snapshot["competitor_ids"] == comp_ids
    assert new.input_snapshot["avoid_published"] is True  # 验收优化：避让开关原样回放
    assert "account" in new.input_snapshot  # 拍板⑨评审补：account 原样
    db_session.expire_all()
    assert db_session.get(Run, old["id"]).status == "success"  # 老 run 不动

    # script rerun：采纳选题 → 真跑一轮 → rerun 复用写稿快照（script 侧网关另行注入）
    sgw = FakeGateway()
    gw_holder["gw"] = sgw
    inject_sync(db_session, monkeypatch)
    profile_row = new.profile_id
    topic2 = make_topic(db_session, profile_row)
    script_pipe(sgw)
    s_old = start_script_run(client, headers, topic2.id, hist_ids, comp_ids)
    resp2 = client.post(f"/api/runs/{s_old['id']}/rerun", headers=headers)
    assert resp2.status_code == 202, resp2.text
    s_new = _last_run(db_session)
    assert s_new.kind == "script" and s_new.id != s_old["id"]
    assert s_new.input_snapshot["topic_id"] == topic2.id
    assert s_new.input_snapshot["duration_sec"] == 120
    assert s_new.input_snapshot["structure_mode"] == "user"

    # 校验全新跑：伪造引用不存在素材的老 run → 422 中文 detail
    bad_topic_run = Run(
        profile_id=profile_row,
        kind="topic",
        input_snapshot={"competitor_ids": [99999], "type_id": type_id,
                        "direction": "", "card_count": 8},
        status="success",
    )
    db_session.add(bad_topic_run)
    db_session.commit()
    bad = client.post(f"/api/runs/{bad_topic_run.id}/rerun", headers=headers)
    assert bad.status_code == 422

    bad_script_run = Run(
        profile_id=profile_row,
        kind="script",
        input_snapshot={"topic_id": 99999, "duration_sec": 120, "structure_mode": "user",
                        "refs_assimilation": [], "refs_contrast": []},
        status="success",
    )
    db_session.add(bad_script_run)
    db_session.commit()
    assert client.post(f"/api/runs/{bad_script_run.id}/rerun", headers=headers).status_code == 422

    # 跨档案 rerun 404
    from tests.conftest import auth_headers, register_user

    tok_b = register_user(client, "bob")["token"]
    assert client.post(f"/api/runs/{old['id']}/rerun", headers=auth_headers(tok_b)).status_code == 404


def test_topics_generated_articles_and_list_filters(client, db_session, monkeypatch):
    """拍板⑬⑤④：topics 详情稿件列表真数据；generated 列表滤 draft；history 并入无副本。"""
    headers, topic, art = _make_adopted_article(client, db_session, monkeypatch)
    run = _last_run(db_session)
    b_id = run.result["articles"]["b"]  # 仍是 draft

    detail = client.get(f"/api/topics/{topic.id}", headers=headers).json()
    arts = detail["generated_articles"]
    assert [a["id"] for a in arts] == [art.id]  # draft 不出现
    assert arts[0]["display_no"] == f"S-{art.script_no:03d}" and arts[0]["status"] == "adopted"
    assert arts[0]["version_no"] >= 1 and arts[0]["word_count"] > 0

    # generated 列表：draft 滤掉、adopted 出现
    items = client.get("/api/articles?origin=generated&page_size=100", headers=headers).json()
    ids = {i["id"] for i in items["items"]}
    assert art.id in ids and b_id not in ids

    # 发布 → 仍在 generated 列表；history 视图并入且实体总数不变（无副本行）
    assert client.post(f"/api/articles/{art.id}/publish", headers=headers).status_code == 200
    items2 = client.get("/api/articles?origin=generated&page_size=100", headers=headers).json()
    assert art.id in {i["id"] for i in items2["items"]}
    total = db_session.query(Article).count()
    hist_items = client.get("/api/articles?origin=history&page_size=100", headers=headers).json()["items"]
    assert [i["id"] for i in hist_items].count(art.id) == 1
    assert db_session.query(Article).count() == total

    # runs 列表 node_statuses（拍板⑩）：script run=6 项、真 topic run=8 项（dummy run 无节点日志）
    runs_out = client.get("/api/runs?page_size=50", headers=headers).json()["items"]
    by_kind = {}
    for r in runs_out:
        by_kind.setdefault(r["kind"], []).append(r)
    assert all(len(r["node_statuses"]) == 6 for r in by_kind["script"])
    assert all(len(r["node_statuses"]) == 8 for r in by_kind["topic"] if r["node_statuses"])
    script_row = by_kind["script"][0]
    assert script_row["progress"]["total"] == 6  # 修复：M4 起分母错写 8


def test_package_card_llm_failure_falls_back_to_skeleton(client, db_session, monkeypatch):
    """拍板⑦兜底：package 的提词卡模型调用失败 → 稿件照常落库且带骨架卡（六行、秒数占比、累计≈时长）。"""
    from app.services.script_run_service import RetryableNodeError
    from tests.conftest import FakeGateway
    from tests.script_helpers import gw_holder

    class _NoCardGateway(FakeGateway):
        def chat(self, messages, *, temperature: float = 0.3):
            if messages and "包装员" in str(messages[0].get("content")):
                raise RetryableNodeError("模型超时")
            return super().chat(messages, temperature=temperature)

    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch)
    sgw = _NoCardGateway()
    script_pipeline(sgw)
    gw_holder["gw"] = sgw  # 覆盖 prepare_env 注入的默认 gateway（inject_sync 惰性读取）
    start_script_run(client, headers, topic.id, ref_ids, comp_ids)
    run = _last_run(db_session)
    assert run.status == "success"
    art = db_session.get(Article, run.result["articles"]["a"])
    resp = client.post(f"/api/articles/{art.id}/adopt", headers=headers)
    assert resp.status_code == 200

    db_session.expire_all()
    version = db_session.get(ArticleVersion, db_session.get(Article, art.id).current_version_id)
    card = db_session.query(PromptCard).filter_by(article_version_id=version.id).one()
    rows = card.segments
    assert len(rows) == 6  # 骨架卡恰好六行（此前空卡 → P19 永远空态）
    assert [r["seg"] for r in rows] == ["钩子", "共鸣", "主张", "论证", "金句", "行动"]
    assert all(r["seconds"] >= 1 for r in rows)
    assert rows[-1]["cumulative"] == sum(r["seconds"] for r in rows)
    assert abs(rows[-1]["cumulative"] - version.est_duration_sec) <= 6  # 字数占比取整漂移 ≤ 每段 1 秒
    assert all(len(r["first_prompt"]) <= 14 and r["first_prompt"] for r in rows)
    assert all(r["breath"] == "" and r["emphasis"] == "" for r in rows)  # 模型文案字段不造假
    # 标题回退主张（拍板⑦）
    assert db_session.get(Article, art.id).title.startswith("大多数人")


def test_revision_with_empty_old_card_gets_skeleton_card(client, db_session, monkeypatch):
    """拍板③兜底：旧版卡缺失/为空（历史遗留稿）→ 修订后 v2 仍生成六行骨架卡，P19 不再空态。"""
    headers, topic, art = _make_adopted_article(client, db_session, monkeypatch)
    # 抹掉 v1 卡模拟「package 卡调用曾失败」的历史稿
    db_session.query(PromptCard).filter_by(article_version_id=art.current_version_id).delete()
    db_session.commit()

    blocks = [f"{para(30)}第{i}段。" for i in range(6)]
    resp = client.post(
        f"/api/articles/{art.id}/revisions",
        headers=headers,
        json={"title": "修订后仍带卡", "content": "\n\n".join(blocks)},
    )
    assert resp.status_code == 200, resp.text
    v2_no = resp.json()["version_no"]

    db_session.expire_all()
    version = db_session.get(ArticleVersion, db_session.get(Article, art.id).current_version_id)
    assert version.version_no == v2_no
    card = db_session.query(PromptCard).filter_by(article_version_id=version.id).one()
    rows = card.segments
    assert len(rows) == 6
    assert [r["seg"] for r in rows] == ["钩子", "共鸣", "主张", "论证", "金句", "行动"]
    assert rows[0]["first_prompt"] == blocks[0][:14]
    assert rows[-1]["cumulative"] == sum(r["seconds"] for r in rows)
    assert abs(rows[-1]["cumulative"] - version.est_duration_sec) <= 6
    # 版本段落秒数与卡片秒数一致（此前空卡时段落秒数走均分兜底，现在同源）
    assert [p["seconds"] for p in version.paragraphs] == [r["seconds"] for r in rows]


def test_revision_with_short_old_card_gets_skeleton(client, db_session, monkeypatch):
    """评审必改（2026-12-14）：旧卡是「短卡」（package 模型只回了部分有效段行）→ 修订后 v2
    走骨架兜底出六行卡，不再 IndexError 500。"""
    headers, topic, art = _make_adopted_article(client, db_session, monkeypatch)
    card = db_session.query(PromptCard).filter_by(article_version_id=art.current_version_id).one()
    card.segments = card.segments[:3]  # 人为截成短卡
    db_session.commit()

    blocks = [f"{para(30)}短卡修订第{i}段。" for i in range(6)]
    resp = client.post(
        f"/api/articles/{art.id}/revisions",
        headers=headers,
        json={"title": "短卡修订", "content": "\n\n".join(blocks)},
    )
    assert resp.status_code == 200, resp.text
    db_session.expire_all()
    version = db_session.get(ArticleVersion, db_session.get(Article, art.id).current_version_id)
    rows = db_session.query(PromptCard).filter_by(article_version_id=version.id).one().segments
    assert len(rows) == 6
    assert [r["seg"] for r in rows] == ["钩子", "共鸣", "主张", "论证", "金句", "行动"]
    assert rows[-1]["cumulative"] == sum(r["seconds"] for r in rows)


def test_package_partial_card_rows_fall_back_to_skeleton(client, db_session, monkeypatch):
    """评审必改（2026-12-14）：package 模型只回 3 行有效段行 → 落库前被骨架卡替换为六行。"""
    from tests.conftest import FakeGateway
    from tests.script_helpers import SEG_LABELS, gw_holder

    headers, gw, topic, ref_ids, comp_ids = prepare_env(client, db_session, monkeypatch)
    gw.responses = (
        [structure_choices_json([STRUCT_B])]
        + [colloquial_json()]
        + [colloquial_json()]
        + [json.dumps({"title": "标题甲", "prompt_card": [card_row(s) for s in SEG_LABELS[:3]]}, ensure_ascii=False)]
        + [json.dumps({"title": "标题乙", "prompt_card": []}, ensure_ascii=False)]
    )
    sgw = gw  # prepare_env 注入的就是 gw
    gw_holder["gw"] = sgw
    start_script_run(client, headers, topic.id, ref_ids, comp_ids)
    run = _last_run(db_session)
    assert run.status == "success"
    for key in ("a", "b"):
        art = db_session.get(Article, run.result["articles"][key])
        version = db_session.get(ArticleVersion, art.current_version_id)
        rows = db_session.query(PromptCard).filter_by(article_version_id=version.id).one().segments
        assert len(rows) == 6, f"{key} 稿卡片应为六行骨架"
        assert rows[-1]["cumulative"] == sum(r["seconds"] for r in rows)
