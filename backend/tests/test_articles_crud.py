"""§7-3/4/5 文章 CRUD：字数口径、无版本表（metadata）、竞品必填、归档、隔离 404。"""
from sqlalchemy.orm import Session as OrmSession

from app.db.base import Base
from app.models import Article, User
from tests.conftest import auth_headers, register_user

SAMPLE = ("你好，世界！ hello world。这是测试正文，含标点与空格。") * 3  # 有效字数 26×3=78（≥50 触发拆解）


def test_history_crud_and_word_count(client, fake_gateway):
    tok = register_user(client, "alice")["token"]
    headers = auth_headers(tok)

    resp = client.post(
        "/api/articles", headers=headers, json={"origin": "history", "title": "第一篇", "content": SAMPLE}
    )
    assert resp.status_code == 201, resp.text
    art = resp.json()
    # 口径：剔除标点与空格。样例=原句×3：你好世界(4)+helloworld(10)+这是测试正文含标点与空格(12)=26/句
    assert art["word_count"] == 78
    assert art["est_duration_sec"] == round(78 / 260 * 60)  # 默认语速 260
    assert art["status"] == "published"  # 历史文章恒 published
    assert art["deconstruct_status"] == "done"  # 同步调度：创建即拆解完成
    assert art["deconstruct"]["mode"] == "history"
    assert art["usage"] == {"items": []}
    # §7-17：历史/竞品无版本内容——M4 起响应的 version 键对非 generated 恒 None（版本表仍只对备选稿存在）
    assert "profile_version" not in art and art["version"] is None

    # 就地编辑：正文变 → 字数/时长重算；无版本表（metadata 断言，表推迟到 M4）
    resp = client.put(
        f"/api/articles/{art['id']}",
        headers=headers,
        json={"title": "第一篇（改）", "content": "这是修改后的正文内容，足够长，可以触发重新拆解。" * 3, "published_date": "2026-01-05"},
    )
    assert resp.status_code == 200
    updated = resp.json()
    assert updated["title"] == "第一篇（改）"
    assert updated["word_count"] == 63  # 每句 21 个有效字（10+3+8）×3
    assert updated["published_date"] == "2026-01-05"
    assert "article_version" not in Base.metadata.tables

    # 详情一致；删除 200；再取 404
    got = client.get(f"/api/articles/{art['id']}", headers=headers).json()
    assert got["word_count"] == 63
    assert client.delete(f"/api/articles/{art['id']}", headers=headers).status_code == 200
    assert client.get(f"/api/articles/{art['id']}", headers=headers).status_code == 404


def test_delete_blocked_when_snapshot_referenced(client, fake_gateway, db_session: OrmSession):
    """被快照引用的文章禁删（快照不可变溯源链；验收 §7-8 前置）。"""
    tok = register_user(client, "alice")["token"]
    headers = auth_headers(tok)
    art = client.post(
        "/api/articles", headers=headers, json={"origin": "history", "title": "被引用稿", "content": "字" * 60}
    ).json()
    from app.models import Profile, Snapshot

    profile = db_session.query(Profile).filter_by(user_id=db_session.query(User).filter_by(username="alice").one().id).one()
    db_session.add(
        Snapshot(run_id=_mk_run(db_session, profile.id), article_id=art["id"], content_copy=art["content"])
    )
    db_session.commit()
    resp = client.delete(f"/api/articles/{art['id']}", headers=headers)
    assert resp.status_code == 400
    assert "快照" in resp.json()["detail"]


def _mk_run(db_session: OrmSession, profile_id: int) -> int:
    from app.models import Run

    run = Run(profile_id=profile_id, kind="topic", input_snapshot={}, status="success")
    db_session.add(run)
    db_session.commit()
    return run.id


def test_competitor_required_fields_and_archive(client, fake_gateway):
    tok = register_user(client, "alice")["token"]
    headers = auth_headers(tok)
    t = client.post("/api/types", headers=headers, json={"name": "竞品对标"}).json()

    base = {"origin": "competitor", "title": "C1", "content": "字" * 60}
    # 缺 source_url / account_name / type → 422
    assert client.post("/api/articles", headers=headers, json=base).status_code == 422
    assert (
        client.post("/api/articles", headers=headers, json={**base, "account_name": "对手号"}).status_code
        == 422
    )
    resp = client.post(
        "/api/articles",
        headers=headers,
        json={**base, "account_name": "对手号", "source_url": "https://xhslink.com/a", "type_id": t["id"]},
    )
    assert resp.status_code == 201, resp.text
    art = resp.json()
    assert art["status"] == "active"
    assert art["metrics"] == {}
    assert art["deconstruct"]["mode"] == "competitor"

    # 互动数据形状校验
    bad = client.put(
        f"/api/articles/{art['id']}",
        headers=headers,
        json={"title": "C1", "content": "字" * 60, "source_url": "u", "account_name": "a",
              "metrics": {"likes": -5}},
    )
    assert bad.status_code == 422

    # origin=generated 拒收
    assert (
        client.post(
            "/api/articles", headers=headers, json={"origin": "generated", "title": "x", "content": "y" * 60}
        ).status_code
        == 422
    )

    # 归档：默认列表不出现；include_archived 可见；恢复
    assert client.get("/api/articles?origin=competitor", headers=headers).json()["total"] == 1
    assert client.patch(f"/api/articles/{art['id']}", headers=headers, json={"status": "archived"}).status_code == 200
    assert client.get("/api/articles?origin=competitor", headers=headers).json()["total"] == 0
    assert (
        client.get("/api/articles?origin=competitor&include_archived=1", headers=headers).json()["total"]
        == 1
    )
    client.patch(f"/api/articles/{art['id']}", headers=headers, json={"status": "active"})
    assert client.get("/api/articles?origin=competitor", headers=headers).json()["total"] == 1

    # history 用归档 → 422
    h = client.post(
        "/api/articles", headers=headers, json={"origin": "history", "title": "H", "content": "字" * 60}
    ).json()
    assert (
        client.patch(f"/api/articles/{h['id']}", headers=headers, json={"status": "archived"}).status_code
        == 422
    )


def test_competitor_status_filter_all_active_archived(client, fake_gateway):
    """归档状态下拉：status_filter=all/active/archived 三档；旧口径 include_archived 兼容。"""
    tok = register_user(client, "alice")["token"]
    headers = auth_headers(tok)
    t = client.post("/api/types", headers=headers, json={"name": "竞品对标"}).json()

    def _mk(title: str) -> int:
        return client.post(
            "/api/articles",
            headers=headers,
            json={
                "origin": "competitor",
                "title": title,
                "content": "字" * 60,
                "account_name": "对手号",
                "source_url": "https://xhslink.com/a",
                "type_id": t["id"],
            },
        ).json()["id"]

    a1 = _mk("活跃篇")
    a2 = _mk("待归档篇")
    client.patch(f"/api/articles/{a2}", headers=headers, json={"status": "archived"})

    def _titles(qs: str) -> set[str]:
        resp = client.get(f"/api/articles?origin=competitor&{qs}", headers=headers)
        assert resp.status_code == 200, resp.text
        return {i["title"] for i in resp.json()["items"]}

    # 默认（不带参数）= 旧口径：只出活跃
    assert _titles("") == {"活跃篇"}
    # all = 活跃 + 已归档
    assert _titles("status_filter=all") == {"活跃篇", "待归档篇"}
    # active = 只活跃
    assert _titles("status_filter=active") == {"活跃篇"}
    # archived = 只归档
    assert _titles("status_filter=archived") == {"待归档篇"}
    # 旧参数 include_archived=1 ≡ all
    assert _titles("include_archived=1") == {"活跃篇", "待归档篇"}
    # 非法值 → 422
    assert client.get("/api/articles?origin=competitor&status_filter=xx", headers=headers).status_code == 422
    # 恢复后回到活跃
    client.patch(f"/api/articles/{a2}", headers=headers, json={"status": "active"})
    assert _titles("status_filter=active") == {"活跃篇", "待归档篇"}
    assert _titles("status_filter=archived") == set()


def test_origin_immutable_on_put(client, fake_gateway):
    tok = register_user(client, "alice")["token"]
    headers = auth_headers(tok)
    art = client.post(
        "/api/articles", headers=headers, json={"origin": "history", "title": "H", "content": "字" * 60}
    ).json()
    resp = client.put(
        f"/api/articles/{art['id']}",
        headers=headers,
        json={"origin": "competitor", "title": "H", "content": "字" * 60},
    )
    assert resp.status_code == 422
    assert "来源不可修改" in resp.json()["detail"]


def test_cross_profile_404(client, db_session: OrmSession):
    tok_a = register_user(client, "alice")["token"]
    tok_b = register_user(client, "bob")["token"]
    art = client.post(
        "/api/articles", headers=auth_headers(tok_a), json={"origin": "history", "title": "A稿", "content": "字" * 60}
    ).json()
    assert db_session.query(Article).count() == 1

    for method, path in [
        ("get", f"/api/articles/{art['id']}"),
        ("delete", f"/api/articles/{art['id']}"),
    ]:
        resp = getattr(client, method)(path, headers=auth_headers(tok_b))
        assert resp.status_code == 404, f"{method} {path}"
    for method, path in [
        ("put", f"/api/articles/{art['id']}"),
        ("patch", f"/api/articles/{art['id']}"),
    ]:
        resp = getattr(client, method)(
            path, headers=auth_headers(tok_b), json={"title": "x", "content": "y" * 60}
        )
        assert resp.status_code == 404, f"{method} {path}"
    # B 的列表也看不到 A 的
    assert client.get("/api/articles?origin=history", headers=auth_headers(tok_b)).json()["total"] == 0


def test_competitor_list_paging_account_filter_and_fuzzy_q(client, fake_gateway):
    """P12 竞品选择器：分页（page/page_size）+ 对标账号精确筛选 + q 模糊匹配（标题或账号）。"""
    tok = register_user(client, "alice")["token"]
    headers = auth_headers(tok)
    t = client.post("/api/types", headers=headers, json={"name": "竞品对标"}).json()

    def _mk(title: str, account: str) -> int:
        return client.post(
            "/api/articles",
            headers=headers,
            json={
                "origin": "competitor",
                "title": title,
                "content": "字" * 60,
                "account_name": account,
                "source_url": "https://xhslink.com/a",
                "type_id": t["id"],
            },
        ).json()["id"]

    for i in range(12):
        _mk(f"焦虑主题竞品{i}", "对手号甲" if i % 2 == 0 else "对手号乙")

    def _page(qs: str) -> dict:
        resp = client.get(f"/api/articles?origin=competitor&{qs}", headers=headers)
        assert resp.status_code == 200, resp.text
        return resp.json()

    # 分页：page_size=10 → 首页 10 条、total=12
    p1 = _page("page=1&page_size=10")
    assert p1["total"] == 12 and len(p1["items"]) == 10 and p1["page"] == 1
    p2 = _page("page=2&page_size=10")
    assert len(p2["items"]) == 2
    assert {i["id"] for i in p1["items"]}.isdisjoint({i["id"] for i in p2["items"]})
    # page_size 上限 100
    assert client.get("/api/articles?origin=competitor&page_size=500", headers=headers).status_code == 422

    # 对标账号精确筛选
    by_acc = _page("account=对手号甲")
    assert by_acc["total"] == 6
    assert all(i["account_name"] == "对手号甲" for i in by_acc["items"])

    # q 模糊：命中标题
    by_q = _page("q=焦虑主题")
    assert by_q["total"] == 12
    # q 模糊：命中账号名（标题不含该词）
    by_q2 = _page("q=对手号乙")
    assert by_q2["total"] == 6
    assert all(i["account_name"] == "对手号乙" for i in by_q2["items"])
    # q 无命中 → 空列表
    assert _page("q=不存在的词")["total"] == 0
