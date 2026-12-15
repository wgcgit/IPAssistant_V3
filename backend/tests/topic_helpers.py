"""M3 选题 Run 测试辅助：卡批 JSON、脚本队列、环境装配。

FakeGateway 队列顺序（2 竞品全管线）：pains → hook×N → clusters → cards。
同步注入后 POST /api/runs 返回时整轮已跑完。
"""
import json

from sqlalchemy.orm import sessionmaker

from app.services import topic_run_service


def pains_json(n: int = 5) -> str:
    return json.dumps({"pains": [{"no": i + 1, "text": f"痛点{i + 1}"} for i in range(n)]}, ensure_ascii=False)


def hook_json() -> str:
    return json.dumps({"hook": "钩子层", "structure": "结构层", "evidence": "证据层", "conversion": "转化层"}, ensure_ascii=False)


def clusters_json() -> str:
    return json.dumps(
        {"clusters": [{"name": "效率焦虑", "rationale": "痛点 1/2 高频共性", "pain_nos": [1, 2]}]},
        ensure_ascii=False,
    )


GOOD_SCORES = {
    "pain": 4,
    "diff": 4,
    "talk": 3,
    "hook": 4,
    "reasons": {"pain": "高频", "diff": "角度新", "talk": "有案例", "hook": "强冲突"},
}


def make_cards(n: int = 8, *, scores: dict | None = None, claim_fmt: str = "第{i}批人都在用的收藏法，其实越用越焦虑", drop_angle_on=None, refs: list | None = None) -> list[dict]:
    cards = []
    for i in range(1, n + 1):
        card = {
            "claim": claim_fmt.format(i=i),
            "titles": [
                {"type": "冲突", "text": f"你收藏的教程正在拖垮你{i}"},
                {"type": "利益", "text": f"一个方法省三小时{i}"},
                {"type": "好奇", "text": f"为什么留下的人产出更稳{i}"},
            ],
            "angle": {"others": "别人都在讲工具清单", "mine": "我只讲筛选方法"},
            "pain_refs": [{"no": 1, "text": "痛点1"}],
            "ref_snapshots": [dict(r) for r in refs] if refs else [],
            "scores": dict(scores) if scores else dict(GOOD_SCORES),
            "risks": [{"source": "model", "text": "模型说的：数据未经核实"}],
        }
        if drop_angle_on == i:
            del card["angle"]
        cards.append(card)
    return cards


def cards_json(n: int = 8, **kw) -> str:
    return json.dumps({"cards": make_cards(n, **kw)}, ensure_ascii=False)


def prepare_env(client, db_session, monkeypatch, *, comp: int = 2, hist: int = 0, profile_extra: dict | None = None, user: str = "alice"):
    """注册→改档案→建类型→录竞品/历史；注入 topic_run_service 同步执行。

    返回 (headers, run_gateway, type_id, comp_ids, hist_ids)。同一 db 内多次调用换 user 名。
    """
    from tests.conftest import VALID_PROFILE, FakeGateway, auth_headers, register_user

    tok = register_user(client, user)["token"]
    headers = auth_headers(tok)
    resp = client.put("/api/profile", headers=headers, json={**VALID_PROFILE, **(profile_extra or {})})
    assert resp.status_code == 200, resp.text

    t = client.post("/api/types", headers=headers, json={"name": "效率"}).json()
    comp_ids: list[int] = []
    for i in range(comp):
        art = client.post(
            "/api/articles",
            headers=headers,
            json={
                "origin": "competitor",
                "title": f"竞品{i}",
                "content": "这是竞品正文，用于快照与骨架拆解。" * 5,
                "source_url": f"https://xhslink.com/c{i}",
                "account_name": f"对手号{i}",
                "type_id": t["id"],
                "metrics": {"likes": 100, "collects": 10, "comments": 5},
                "published_date": "2026-01-10",
            },
        ).json()
        comp_ids.append(art["id"])
    hist_ids: list[int] = []
    for i in range(hist):
        art = client.post(
            "/api/articles", headers=headers, json={"origin": "history", "title": f"历史{i}", "content": "这是历史正文。" * 6}
        ).json()
        hist_ids.append(art["id"])

    gw = FakeGateway()
    factory = sessionmaker(bind=db_session.get_bind(), autoflush=False, expire_on_commit=False)
    monkeypatch.setattr(topic_run_service, "_session_factory", factory)
    monkeypatch.setattr(topic_run_service, "_gateway_factory", lambda: gw)
    monkeypatch.setattr(topic_run_service, "_submit", lambda fn: fn())
    monkeypatch.setattr(topic_run_service, "time", type("_NoSleep", (), {"sleep": staticmethod(lambda s: None)}))
    return headers, gw, t["id"], comp_ids, hist_ids


def script_pipeline(gw, *, comp: int = 2, cards_kwargs: dict | None = None, n_cards: int = 8):
    """按全管线调用顺序脚本化响应队列。"""
    gw.responses = [pains_json()] + [hook_json() for _ in range(comp)] + [clusters_json(), cards_json(n_cards, **(cards_kwargs or {}))]


def start_run(client, headers, type_id, comp_ids, hist_ids=None, card_count: int = 8, expect: int = 202, avoid_published: bool = True) -> dict:
    resp = client.post(
        "/api/runs",
        headers=headers,
        json={
            "competitor_ids": comp_ids,
            "avoid_published": avoid_published,
            "type_id": type_id,
            "direction": "AI 工具",
            "card_count": card_count,
        },
    )
    assert resp.status_code == expect, resp.text
    return resp.json()
