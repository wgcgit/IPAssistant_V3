"""备选选题库：分段筛选口径（按采纳数）+ 归档/恢复（2026-12-15 真机修掉的两处）。

背景：
- 分段「未生成/已生成」原先拿生命周期 status 顶替（not_generated→adopted、
  generated→generated），但 status=generated 只说明「写稿跑过」，**未必有稿被采纳**
  → 已生成 0 篇的选题（如 T-001）被踢出「未生成」，与表格「已生成 N 篇」列打架。
  正确口径=按 generated_count（采纳稿数）筛。
- 归档=软删除（与竞品文章库同口径）：默认列表藏起来，可在「已归档」里恢复；
  选题是资产（PRD §4.3.5「可无限次复用，无终态」），物理删会留 articles.topic_id 孤儿。
"""
from app.models import Run, Topic
from tests.topic_helpers import prepare_env, script_pipeline, start_run


def _library(client, db_session, monkeypatch, user="alice"):
    """跑一轮选题并采纳 3 张 → 备选库 3 条（adopted）。"""
    headers, gw, type_id, comp_ids, _ = prepare_env(
        client, db_session, monkeypatch, comp=2, user=user
    )
    script_pipeline(gw, comp=2, n_cards=8)
    out = start_run(client, headers, type_id, comp_ids)
    db_session.expire_all()
    topics = (
        db_session.query(Topic).filter_by(run_id=out["id"]).order_by(Topic.seq).all()
    )
    candidates = [t for t in topics if t.status == "candidate"]
    for t in candidates[:3]:
        client.post(f"/api/topics/{t.id}/adopt", headers=headers)
    db_session.expire_all()
    return headers, [t for t in topics if t.status == "adopted"]


def test_segment_filters_by_adopted_count(client, db_session, monkeypatch):
    """generated=0 必含「写稿跑过但没采纳」（status=generated, count=0）的选题 —— 就是 T-001 那个坑。"""
    headers, adopted = _library(client, db_session, monkeypatch)
    assert len(adopted) == 3

    # 三张都没产出过 → 未生成分段 3 条、已生成分段 0 条
    resp = client.get("/api/topics?generated=0", headers=headers)
    assert resp.status_code == 200
    assert resp.json()["total"] == 3
    resp = client.get("/api/topics?generated=1", headers=headers)
    assert resp.json()["total"] == 0

    # 模拟「写稿跑过但一篇没采纳」：status=generated 而 count 仍 0（T-001 的真实状态）
    t = adopted[0]
    row = db_session.get(Topic, t.id)
    row.status = "generated"
    row.generated_count = 0
    db_session.commit()
    db_session.expire_all()

    resp = client.get("/api/topics?generated=0", headers=headers)
    ids = [i["id"] for i in resp.json()["items"]]
    assert t.id in ids, "已生成 0 篇的选题必须留在「未生成」里"
    assert resp.json()["total"] == 3

    # 反过来：count=1 的稿被采纳 → 落到「已生成」
    row = db_session.get(Topic, t.id)
    row.generated_count = 1
    db_session.commit()
    db_session.expire_all()
    resp = client.get("/api/topics?generated=1", headers=headers)
    assert [i["id"] for i in resp.json()["items"]] == [t.id]
    resp = client.get("/api/topics?generated=0", headers=headers)
    assert t.id not in [i["id"] for i in resp.json()["items"]]


def test_archive_and_restore(client, db_session, monkeypatch):
    """归档=软删：默认列表藏起、「已归档」里可见、可恢复；行仍在库（不物理删）。"""
    headers, adopted = _library(client, db_session, monkeypatch, user="bob")
    t = adopted[0]

    resp = client.post(f"/api/topics/{t.id}/archive", headers=headers)
    assert resp.status_code == 200 and resp.json()["archived"] is True
    db_session.expire_all()

    # 默认（active）不出现
    resp = client.get("/api/topics", headers=headers)
    assert t.id not in [i["id"] for i in resp.json()["items"]]
    # 已归档视图出现，且带标记
    resp = client.get("/api/topics?status_filter=archived", headers=headers)
    items = resp.json()["items"]
    assert [i["id"] for i in items] == [t.id]
    assert items[0]["archived"] is True
    # 全部视图出现
    resp = client.get("/api/topics?status_filter=all", headers=headers)
    assert resp.json()["total"] == 3
    # 行仍在库里（软删）
    db_session.expire_all()
    assert db_session.get(Topic, t.id) is not None
    # 归档后仍可看详情（不丢数据）
    assert client.get(f"/api/topics/{t.id}", headers=headers).status_code == 200

    # 恢复
    resp = client.post(f"/api/topics/{t.id}/restore", headers=headers)
    assert resp.status_code == 200 and resp.json()["archived"] is False
    resp = client.get("/api/topics", headers=headers)
    assert t.id in [i["id"] for i in resp.json()["items"]]

    # 非法筛选值 → 422
    resp = client.get("/api/topics?status_filter=bogus", headers=headers)
    assert resp.status_code == 422 and "status_filter" in resp.json()["detail"]


def test_archive_guard_and_candidate_404(client, db_session, monkeypatch):
    """写稿中（generating）不能归档；不在库里的 candidate → 404。"""
    headers, gw, type_id, comp_ids, _ = prepare_env(
        client, db_session, monkeypatch, comp=2, user="carol"
    )
    script_pipeline(gw, comp=2, n_cards=8)
    out = start_run(client, headers, type_id, comp_ids)
    db_session.expire_all()
    topics = (
        db_session.query(Topic).filter_by(run_id=out["id"]).order_by(Topic.seq).all()
    )
    candidate = topics[0]
    assert candidate.status == "candidate"
    # candidate 不在备选库 → 归档 404
    resp = client.post(f"/api/topics/{candidate.id}/archive", headers=headers)
    assert resp.status_code == 404

    # 采纳后置 generating → 归档 409
    client.post(f"/api/topics/{candidate.id}/adopt", headers=headers)
    db_session.expire_all()
    row = db_session.get(Topic, candidate.id)
    row.status = "generating"
    db_session.commit()
    db_session.expire_all()
    resp = client.post(f"/api/topics/{candidate.id}/archive", headers=headers)
    assert resp.status_code == 409 and "写稿" in resp.json()["detail"]


def test_archive_isolated_between_profiles(client, db_session, monkeypatch):
    """归档只影响自己档案的列表（跨档案 404）。"""
    headers_a, adopted_a = _library(client, db_session, monkeypatch, user="dave")
    headers_b, adopted_b = _library(client, db_session, monkeypatch, user="erin")
    client.post(f"/api/topics/{adopted_a[0].id}/archive", headers=headers_a)
    # B 档案看不到 A 的选题 → 404
    resp = client.post(f"/api/topics/{adopted_a[0].id}/archive", headers=headers_b)
    assert resp.status_code == 404
    resp = client.get("/api/topics", headers=headers_b)
    assert len(resp.json()["items"]) == 3
