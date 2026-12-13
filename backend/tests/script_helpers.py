"""M4 写稿 Run 测试辅助：脚本队列、精确字数段落、环境装配。

同步注入下 POST /api/script-runs 返回时整轮已跑完（claim 等待用例除外——那条用真线程注入）。
happy path 网关队列顺序（user 模式、claim 继承）：structure(B 选择) → colloquial A → B → package A → B。
"""
import json

from sqlalchemy.orm import sessionmaker

from app.models import Article, Profile, Run, Topic
from app.services import script_run_service

STRUCT_A = "痛点反转型"
STRUCT_B = "教程步骤型"
SEG_LABELS = ["钩子", "共鸣", "主张", "论证", "金句", "行动"]

gw_holder: dict = {"gw": None}


def para(n: int, char: str = "字") -> str:
    """n 个有效字的段落（句长 ≤25，无书面词，标点不计入字数）。char 换填充字以避开复用率比对。"""
    full, rest = divmod(n, 25)
    text = (char * 25 + "。") * full + char * rest
    return text + "。" if rest else text


def colloquial_json(total_chars: int = 560, char: str = "字") -> str:
    """六段口语稿（默认 560 有效字 → 120s/280 字分[VALID_PROFILE 语速]偏离 0%，timing 零调用）。"""
    per, extra = divmod(total_chars, 6)
    sizes = [per] * 6
    sizes[-1] += extra
    data = [{"label": label, "text": para(n, char)} for label, n in zip(SEG_LABELS, sizes)]
    return json.dumps({"paragraphs": data}, ensure_ascii=False)


def overrun_para(total: int, sentence_len: int = 35) -> str:
    """由超长句构成的段落（句长 sentence_len>30 → 超标）。"""
    pieces = []
    remaining = total
    while remaining > 0:
        take = min(sentence_len, remaining)
        pieces.append("字" * take + "。")
        remaining -= take
    return "".join(pieces)


def colloquial_json_of(texts: list[str]) -> str:
    """按给定六段文本构造（labels 自动配齐）。"""
    assert len(texts) == 6
    return json.dumps(
        {"paragraphs": [{"label": label, "text": t} for label, t in zip(SEG_LABELS, texts)]},
        ensure_ascii=False,
    )


def card_row(seg: str) -> dict:
    return {"seg": seg, "first_prompt": "开头提示", "seconds": 20, "cumulative": 20, "breath": "句号", "emphasis": "字"}


def package_json(title: str) -> str:
    return json.dumps(
        {"title": title, "prompt_card": [card_row(s) for s in SEG_LABELS]}, ensure_ascii=False
    )


def structure_choices_json(types: list[str]) -> str:
    return json.dumps({"choices": [{"type": t, "reason": f"理由-{t}"} for t in types]}, ensure_ascii=False)


def claim_json(claim: str, candidates: list[str] | None = None) -> str:
    data: dict = {"claim": claim}
    if candidates:
        data["candidates"] = candidates
    return json.dumps(data, ensure_ascii=False)


def prepare_env(client, db_session, monkeypatch, *, comp: int = 1, hist: int = 1, user: str = "alice"):
    """注册→档案→类型→素材→插 adopted topic；注入 script_run_service 同步执行。

    返回 (headers, gw, topic, ref_ids, comp_ids)。ref_ids=同化素材（历史）ids。
    """
    from tests.conftest import FakeGateway, register_user
    from tests.topic_helpers import prepare_env as base_prepare_env

    headers, _topic_gw, _type_id, comp_ids, hist_ids = base_prepare_env(
        client, db_session, monkeypatch, comp=comp, hist=hist, user=user
    )
    from app.models import Profile, User

    user_row = db_session.query(User).filter_by(username=user).one()
    profile = db_session.query(Profile).filter_by(user_id=user_row.id).one()
    topic = make_topic(db_session, profile.id)
    gw = FakeGateway()
    gw_holder["gw"] = gw
    inject_sync(db_session, monkeypatch)
    return headers, gw, topic, hist_ids, comp_ids


def inject_sync(db_session, monkeypatch):
    factory = sessionmaker(bind=db_session.get_bind(), autoflush=False, expire_on_commit=False)
    monkeypatch.setattr(script_run_service, "_session_factory", factory)
    monkeypatch.setattr(script_run_service, "_gateway_factory", lambda: gw_holder["gw"])
    monkeypatch.setattr(script_run_service, "_submit", lambda fn: fn())
    monkeypatch.setattr(script_run_service, "time", type("_NoSleep", (), {"sleep": staticmethod(lambda s: None)}))


def make_topic(db_session, profile_id: int, claim: str = "大多数人学 AI 工具的方法从根上就是错的") -> Topic:
    """直接插一条库内 adopted topic（依赖 dummy run 满足 FK）。"""
    dummy = Run(profile_id=profile_id, kind="topic", input_snapshot={}, status="success")
    db_session.add(dummy)
    db_session.flush()
    topic = Topic(
        profile_id=profile_id,
        run_id=dummy.id,
        type_id=None,
        seq=1,
        claim=claim,
        titles=[{"type": "冲突", "text": "你收藏的教程正在拖垮你"}],
        angle={"others": "别人讲清单", "mine": "我讲方法"},
        pain_refs=[{"no": 1, "text": "收藏吃灰"}],
        ref_snapshots=[],
        scores={"pain": 4, "diff": 4, "talk": 3, "hook": 4, "reasons": {}, "total": 3.8},
        risks=[],
        status="adopted",
    )
    db_session.add(topic)
    db_session.commit()
    return topic


def script_pipeline(
    gw,
    *,
    struct_b: str = STRUCT_B,
    title_a: str = "标题甲",
    title_b: str = "标题乙",
    colloquial: str | None = None,
    colloquial_b: str | None = None,
):
    """user 模式 happy path 五连脚本。"""
    gw.responses = [
        structure_choices_json([struct_b]),
        colloquial or colloquial_json(),
        colloquial_b or colloquial or colloquial_json(),
        package_json(title_a),
        package_json(title_b),
    ]


def start_script_run(client, headers, topic_id, ref_ids, comp_ids=None, *, duration=120,
                     mode="user", structure_type: str | None = STRUCT_A, claim=None, force=False,
                     extra=None, expect=202) -> dict:
    body = {
        "topic_id": topic_id,
        "duration_sec": duration,
        "structure_mode": mode,
        "refs_assimilation": list(ref_ids),
        "refs_contrast": list(comp_ids or []),
        "extra_brief": extra or "",
        "force_model_claim": force,
    }
    if structure_type and mode == "user":
        body["structure_type"] = structure_type
    if claim:
        body["claim"] = claim
    resp = client.post("/api/script-runs", headers=headers, json=body)
    assert resp.status_code == expect, resp.text
    return resp.json()


def make_generated_article(db_session, profile_id: int, title: str = "历史生成稿") -> Article:
    """直接插一条已采纳生成稿（含 v1 版本行，供同化参考/复用率基准测试）。"""
    from app.models import ArticleVersion

    art = Article(
        profile_id=profile_id,
        origin="generated",
        title=title,
        content="已采纳稿正文。" * 20,
        word_count=140,
        est_duration_sec=32,
        status="adopted",
    )
    db_session.add(art)
    db_session.flush()
    ver = ArticleVersion(
        article_id=art.id,
        version_no=1,
        content=art.content,
        paragraphs=[],
        word_count=art.word_count,
        est_duration_sec=art.est_duration_sec,
        indicator={},
        structure_type="痛点反转型",
        timing_ok=1,
        created_by="system",
    )
    db_session.add(ver)
    db_session.flush()
    art.current_version_id = ver.id
    db_session.commit()
    return art
