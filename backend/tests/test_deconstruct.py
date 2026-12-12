"""§7-6/7/8 拆解：只读红线、执行模型（成功/缺层/异常/过短/合并/409）、启动自愈。

全部经 fake_gateway / deconstruct_sync 夹具注入（monkeypatch 自动还原）。
"""
from sqlalchemy.orm import sessionmaker

from app.models import Article
from app.services import deconstruct_service
from tests.conftest import FakeGateway, auth_headers, register_user


def _mk_article(client, headers, content="字" * 80, origin="history") -> dict:
    body = {"origin": origin, "title": "T", "content": content}
    if origin == "competitor":
        t = client.post("/api/types", headers=headers, json={"name": "拆解测试类型"}).json()
        body.update(
            source_url="https://xhslink.com/dbg", account_name="对标账号", type_id=t["id"]
        )
    resp = client.post("/api/articles", headers=headers, json=body)
    assert resp.status_code == 201, resp.text
    return resp.json()


def _user_headers(client):
    tok = register_user(client, "alice")["token"]
    return auth_headers(tok)


def test_deconstruct_readonly_redline(client, fake_gateway):
    headers = _user_headers(client)
    art = _mk_article(client, headers)
    before = client.get(f"/api/articles/{art['id']}", headers=headers).json()

    # PUT body 带拆解字段 → 被忽略（只读红线，§7-18）
    resp = client.put(
        f"/api/articles/{art['id']}",
        headers=headers,
        json={
            "title": "T",
            "content": "字" * 80,
            "deconstruct": {"layers": {"hook": "伪造"}, "missing": []},
            "deconstruct_status": "done",
        },
    )
    assert resp.status_code == 200
    after = client.get(f"/api/articles/{art['id']}", headers=headers).json()
    assert after["deconstruct"] == before["deconstruct"]
    assert after["deconstruct"]["layers"].get("hook") != "伪造"


def test_deconstruct_missing_layers_low_confidence(client, fake_gateway):
    fake_gateway.default = (
        '{"layers": {"hook": "钩", "structure": "构"}, "missing": ["evidence", "conversion"]}'
    )
    headers = _user_headers(client)
    art = _mk_article(client, headers, origin="competitor")
    got = client.get(f"/api/articles/{art['id']}", headers=headers).json()
    assert got["deconstruct"]["missing"] == ["evidence", "conversion"]
    assert got["deconstruct"]["mode"] == "competitor"
    # 列表行的 low_confidence 语义（规格 §5）
    row = client.get("/api/articles?origin=competitor", headers=headers).json()["items"][0]
    assert row["deconstruct_missing"] == ["evidence", "conversion"]
    assert row["low_confidence"] is True


def test_deconstruct_gateway_failure_marks_failed(client, db_session, monkeypatch):
    """gateway 异常 → failed + error 摘要；手动重试恢复 done。"""
    from app.services import deconstruct_service as ds

    class BoomGateway(FakeGateway):
        model = "boom-model"

        def chat(self, messages, *, temperature: float = 0.3):
            raise RuntimeError("LLM 挂了")

    factory = sessionmaker(bind=db_session.get_bind(), autoflush=False, expire_on_commit=False)
    monkeypatch.setattr(ds, "_session_factory", factory)
    monkeypatch.setattr(ds, "_gateway_factory", lambda: BoomGateway())
    monkeypatch.setattr(ds, "_submit", lambda fn: fn())

    headers = _user_headers(client)
    art = _mk_article(client, headers)
    got = client.get(f"/api/articles/{art['id']}", headers=headers).json()
    assert got["deconstruct_status"] == "failed"
    assert "LLM 挂了" in got["deconstruct_error"]

    # 换回正常 gateway，手动重试 → done
    monkeypatch.setattr(ds, "_gateway_factory", lambda: FakeGateway())
    resp = client.post(f"/api/articles/{art['id']}/deconstruct", headers=headers)
    assert resp.status_code == 202
    got = client.get(f"/api/articles/{art['id']}", headers=headers).json()
    assert got["deconstruct_status"] == "done"
    assert got["deconstruct_error"] is None


def test_deconstruct_too_short_failed(client, monkeypatch, db_session):
    from app.services import deconstruct_service as ds

    factory = sessionmaker(bind=db_session.get_bind(), autoflush=False, expire_on_commit=False)
    monkeypatch.setattr(ds, "_session_factory", factory)
    monkeypatch.setattr(ds, "_gateway_factory", lambda: FakeGateway())
    monkeypatch.setattr(ds, "_submit", lambda fn: fn())

    headers = _user_headers(client)
    art = _mk_article(client, headers, content="太短")
    got = client.get(f"/api/articles/{art['id']}", headers=headers).json()
    assert got["deconstruct_status"] == "failed"
    assert got["deconstruct_error"] == "内容过短，无法分析"


def test_manual_reanalyze_states(client, deconstruct_sync):
    gw, factory = deconstruct_sync
    headers = _user_headers(client)
    art = _mk_article(client, headers)
    # 正常路径：202 started（同步跑完）
    resp = client.post(f"/api/articles/{art['id']}/deconstruct", headers=headers)
    assert resp.status_code == 202
    assert resp.json() == {"status": "running", "queued": False}

    # 手工置 running（模拟上一轮还在跑）
    s = factory()
    row = s.get(Article, art["id"])
    row.deconstruct_status = "running"
    s.commit()
    s.close()

    calls_before = len(gw.calls)
    resp = client.post(f"/api/articles/{art['id']}/deconstruct", headers=headers)
    assert resp.status_code == 202
    assert resp.json() == {"status": "running", "queued": True}
    assert len(gw.calls) == calls_before  # 合并位：未立即跑

    # 已 queued 再 POST → 409
    assert client.post(f"/api/articles/{art['id']}/deconstruct", headers=headers).status_code == 409

    # 原 worker 收尾（手工驱动）：跑分析 → finally 清 queued → 补跑一次
    deconstruct_service.run_deconstruct(art["id"])
    assert len(gw.calls) == calls_before + 2  # 首跑 + 合并补跑
    s2 = factory()
    row2 = s2.get(Article, art["id"])
    assert row2.deconstruct_status == "done"
    assert row2.deconstruct_queued == 0
    s2.close()


def test_startup_self_heal_resets_running(client, deconstruct_sync, db_session):
    gw, factory = deconstruct_sync
    headers = _user_headers(client)
    art = _mk_article(client, headers)
    s = factory()
    row = s.get(Article, art["id"])
    row.deconstruct_status = "running"  # 模拟重启时线程中断
    s.commit()
    s.close()

    healed = deconstruct_service.reset_running_on_startup(db_session)
    assert healed == 1
    db_session.expire_all()
    row = db_session.get(Article, art["id"])
    assert row.deconstruct_status == "failed"
    assert "服务重启中断" in row.deconstruct_error
    # 自愈后手动重试可用（不 409）
    resp = client.post(f"/api/articles/{art['id']}/deconstruct", headers=headers)
    assert resp.status_code == 202


def test_create_direct_service_put_while_running_merge(db_session, monkeypatch):
    """service 层直驱：PUT-while-running 的合并路径（不经 HTTP，聚焦状态机）。"""
    from app.models import Profile, User
    from app.services import article_service

    factory = sessionmaker(bind=db_session.get_bind(), autoflush=False, expire_on_commit=False)
    gw = FakeGateway()
    monkeypatch.setattr(deconstruct_service, "_session_factory", factory)
    monkeypatch.setattr(deconstruct_service, "_gateway_factory", lambda: gw)

    user = db_session.query(User).filter_by(username="svc").first()
    if user is None:
        user = User(username="svc", password_hash="x", role="user", must_change_pwd=False)
        db_session.add(user)
        db_session.flush()
        db_session.add(
            Profile(
                user_id=user.id,
                audience="",
                positioning="",
                boundary={"text": "", "tags": []},
                language_habits={"text": "", "tags": []},
                banned_words=[],
                sensitive_topics=[],
            )
        )
        db_session.commit()

    # 创建但不真跑（submit 截获）→ 停在 running
    monkeypatch.setattr(deconstruct_service, "_submit", lambda fn: None)
    art = article_service.create_article(
        db_session, user, _create_in("svc 稿")
    )
    assert art.deconstruct_status == "running"

    # running 期间再 schedule → queued；重复 → already_queued
    assert deconstruct_service.schedule(art.id) == "queued"
    assert deconstruct_service.schedule(art.id) == "already_queued"

    # worker 收尾：跑首遍 → finally 清 queued → 补跑第二遍（同步）
    monkeypatch.setattr(deconstruct_service, "_submit", lambda fn: fn())
    deconstruct_service.run_deconstruct(art.id)
    db_session.expire_all()
    row = db_session.get(Article, art.id)
    assert row.deconstruct_status == "done"
    assert row.deconstruct_queued == 0
    assert len(gw.calls) == 2  # 首跑 + 合并补跑


def _create_in(title: str):
    from app.schemas.article import ArticleCreateIn

    return ArticleCreateIn(origin="history", title=title, content="字" * 80)
