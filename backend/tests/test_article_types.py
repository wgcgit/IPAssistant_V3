"""§7-1/2 类型标签：CRUD、usage_count、DELETE 400、?status=active、跨档案 404。"""
from sqlalchemy.orm import Session as OrmSession

from app.models import Article
from tests.conftest import auth_headers, register_user


def _mk_type(client, headers, name="职场成长", remark=""):
    resp = client.post("/api/types", headers=headers, json={"name": name, "remark": remark})
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_type_crud_and_usage(client, db_session: OrmSession):
    tok = register_user(client, "alice")["token"]
    headers = auth_headers(tok)
    t1 = _mk_type(client, headers, "职场成长", "主栏目")
    t2 = _mk_type(client, headers, "工具测评")

    listing = client.get("/api/types", headers=headers).json()
    assert [t["name"] for t in listing] == ["职场成长", "工具测评"]
    assert all(t["usage_count"] == 0 for t in listing)
    assert all(t["status"] == "active" for t in listing)

    # 引用后 usage_count=1；DELETE 400
    art = client.post(
        "/api/articles",
        headers=headers,
        json={"origin": "history", "type_id": t1["id"], "title": "T", "content": "字" * 60},
    )
    assert art.status_code == 201
    listing = client.get("/api/types", headers=headers).json()
    assert listing[0]["usage_count"] == 1
    resp = client.delete(f"/api/types/{t1['id']}", headers=headers)
    assert resp.status_code == 400
    assert "1 篇" in resp.json()["detail"]

    # 停用后：全量列表可见、?status=active 过滤掉
    client.patch(f"/api/types/{t1['id']}", headers=headers, json={"status": "inactive"})
    assert client.get("/api/types", headers=headers).json()[0]["status"] == "inactive"
    active_only = client.get("/api/types?status=active", headers=headers).json()
    assert [t["name"] for t in active_only] == ["工具测评"]

    # 未引用的类型可删；改名撞重名 409
    resp = client.patch(f"/api/types/{t2['id']}", headers=headers, json={"name": "职场成长"})
    assert resp.status_code == 409
    resp = client.delete(f"/api/types/{t2['id']}", headers=headers)
    assert resp.status_code == 200
    assert client.get("/api/types", headers=headers).json()[0]["name"] == "职场成长"

    # 弱校验：name 空、remark 超 100
    assert client.post("/api/types", headers=headers, json={"name": "  "}).status_code == 422
    assert (
        client.post("/api/types", headers=headers, json={"name": "x", "remark": "长" * 101}).status_code
        == 422
    )


def test_type_delete_sets_articles_null_via_fk_semantics(client, db_session: OrmSession):
    """未被引用的删除 200 且文章无感（引用中的类型只能停用，上面用例已断言 400）。"""
    tok = register_user(client, "alice")["token"]
    headers = auth_headers(tok)
    t = _mk_type(client, headers, "可删类型")
    art = client.post(
        "/api/articles",
        headers=headers,
        json={"origin": "history", "title": "无类型", "content": "字" * 60},
    ).json()
    assert art["type_id"] is None
    resp = client.delete(f"/api/types/{t['id']}", headers=headers)
    assert resp.status_code == 200
    assert db_session.query(Article).count() == 1  # 文章不受影响


def test_type_isolation_404(client):
    tok_a = register_user(client, "alice")["token"]
    tok_b = register_user(client, "bob")["token"]
    t = _mk_type(client, auth_headers(tok_a), "A 的类型")

    list_b = client.get("/api/types", headers=auth_headers(tok_b)).json()
    assert list_b == []  # B 看不到 A 的类型

    for method, path, kwargs in [
        ("patch", f"/api/types/{t['id']}", {"json": {"remark": "偷改"}}),
        ("delete", f"/api/types/{t['id']}", {}),
    ]:
        resp = getattr(client, method)(path, headers=auth_headers(tok_b), **kwargs)
        assert resp.status_code == 404, f"{method} {path}"

    # B 建同名类型不冲突（唯一约束在档案内）
    resp = client.post("/api/types", headers=auth_headers(tok_b), json={"name": "A 的类型"})
    assert resp.status_code == 201
