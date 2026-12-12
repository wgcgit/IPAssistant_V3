"""§7-9/10 列表筛选分页排序 + 字数口径一致性 + 语速联动 est_duration。"""
from sqlalchemy.orm import sessionmaker

from app.services.deconstruct_service import MIN_WORDS  # noqa: F401 —— 口径下限与文本量对照
from tests.conftest import FakeGateway, auth_headers, register_user

LONG = "字" * 100  # ≥ 50 触发拆解
LONG2 = "口" * 200


def _setup_user(client, monkeypatch, db_session, username, speed_wpm=260):
    from app.services import deconstruct_service as ds

    factory = sessionmaker(bind=db_session.get_bind(), autoflush=False, expire_on_commit=False)
    monkeypatch.setattr(ds, "_session_factory", factory)
    monkeypatch.setattr(ds, "_gateway_factory", lambda: FakeGateway())
    monkeypatch.setattr(ds, "_submit", lambda fn: fn())

    tok = register_user(client, username)["token"]
    headers = auth_headers(tok)
    if speed_wpm != 260:
        body = {
            "track": "t",
            "audience": "a",
            "positioning": "p",
            "boundary": {"text": "b", "tags": []},
            "language_habits": {"text": "l", "tags": []},
            "speed_wpm": speed_wpm,
            "max_sentence_len": 30,
        }
        resp = client.put("/api/profile", headers=headers, json=body)
        assert resp.status_code == 200, resp.text
    return headers


def test_list_filters_sort_pagination(client, db_session, monkeypatch):
    from app.services import deconstruct_service as ds

    headers = _setup_user(client, monkeypatch, db_session, "alice")
    t = client.post("/api/types", headers=headers, json={"name": "类型A"}).json()

    arts = []
    arts.append(
        client.post(
            "/api/articles",
            headers=headers,
            json={"origin": "history", "type_id": t["id"], "title": "苹果篇", "content": LONG,
                  "published_date": "2026-03-01"},
        ).json()
    )
    arts.append(
        client.post(
            "/api/articles",
            headers=headers,
            json={"origin": "history", "title": "香蕉篇", "content": LONG2,
                  "published_date": "2026-01-01"},
        ).json()
    )
    arts.append(
        client.post(
            "/api/articles",
            headers=headers,
            json={"origin": "history", "title": "樱桃篇", "content": LONG},  # 无日期 → 排最后
        ).json()
    )

    # 默认 sort=date desc，NULL 最后
    got = client.get("/api/articles?origin=history", headers=headers).json()
    assert got["total"] == 3 and got["page_size"] == 20
    assert [i["title"] for i in got["items"]] == ["苹果篇", "香蕉篇", "樱桃篇"]

    # sort=words desc（200 > 100，同字数按 id 降序 → 樱桃在苹果前）
    got = client.get("/api/articles?origin=history&sort=words", headers=headers).json()
    assert [i["title"] for i in got["items"]] == ["香蕉篇", "樱桃篇", "苹果篇"]

    # 类型过滤
    got = client.get(f"/api/articles?origin=history&type_id={t['id']}", headers=headers).json()
    assert [i["title"] for i in got["items"]] == ["苹果篇"]

    # q 标题 LIKE
    got = client.get("/api/articles?origin=history&q=蕉", headers=headers).json()
    assert [i["title"] for i in got["items"]] == ["香蕉篇"]

    # 分页
    got = client.get("/api/articles?origin=history&page=2&page_size=2", headers=headers).json()
    assert got["total"] == 3 and len(got["items"]) == 1 and got["page"] == 2

    # usage_count 恒 0（M2 无快照，列保留）
    assert all(i["usage_count"] == 0 for i in got["items"])

    # 非法参数 422
    assert client.get("/api/articles?origin=nope", headers=headers).status_code == 422
    assert client.get("/api/articles?origin=history&sort=nope", headers=headers).status_code == 422


def test_est_duration_links_to_profile_speed(client, db_session, monkeypatch):
    from app.services import deconstruct_service as ds

    headers_fast = _setup_user(client, monkeypatch, db_session, "fast", speed_wpm=500)
    headers_slow = _setup_user(client, monkeypatch, db_session, "slow", speed_wpm=100)

    art_fast = client.post(
        "/api/articles", headers=headers_fast, json={"origin": "history", "title": "F", "content": LONG}
    ).json()
    art_slow = client.post(
        "/api/articles", headers=headers_slow, json={"origin": "history", "title": "S", "content": LONG}
    ).json()
    # 同文本 100 有效字：500 字/分=12s，100 字/分=60s（各存各的保存时点语速）
    assert art_fast["est_duration_sec"] == round(100 / 500 * 60)
    assert art_slow["est_duration_sec"] == round(100 / 100 * 60)


def test_word_count_matches_prd_reference(client, db_session, monkeypatch):
    """字数口径与 PRD §3.5 参考实现一致性（规格 §7-10）：另一份实现对照。"""
    import unicodedata

    def reference_count(text: str) -> int:
        return sum(
            1
            for ch in text
            if not ch.isspace() and not unicodedata.category(ch).startswith("P")
        )

    from app.services.text_metrics import count_words

    samples = [
        "你好，世界！ hello world。",
        "混合 English 与中文的句子，逗号、句号都不算字。",
        "123 数字也算、emoji 😀 算一个字？——算（非标点非空白）。",
        "    \n\t  ",
        "",
    ]
    for s in samples:
        assert count_words(s) == reference_count(s)
