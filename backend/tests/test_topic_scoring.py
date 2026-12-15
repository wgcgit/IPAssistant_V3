"""选题评分模块单测（规格 §4 D1/D3 与结构清单 1–7 条逐项）。"""
from app.services.topic_scoring import (
    compliance_blocked,
    compute_total,
    is_topic_name,
    meets_admission,
    validate_card_structure,
)

PAIN_NOS = [1, 2, 3, 4, 5]


def _card(**overrides) -> dict:
    card = {
        "claim": "大多数人学 AI 工具的方法从根上就是错的，越学越焦虑",
        "titles": [
            {"type": "冲突", "text": "你收藏的 100 个教程，正在拖垮你"},
            {"type": "利益", "text": "一个方法，把 3 小时周报压到 20 分钟"},
            {"type": "好奇", "text": "为什么留下的工具越来越少，产出反而越稳"},
        ],
        "angle": {"others": "别人都在讲工具功能清单", "mine": "我只讲筛选方法与场景绑定"},
        "pain_refs": [{"no": 1, "text": "收藏了很多教程用不起来"}],
        "scores": {
            "pain": 4,
            "diff": 4,
            "talk": 3,
            "hook": 4,
            "reasons": {"pain": "高频", "diff": "角度新", "talk": "有案例", "hook": "强冲突"},
        },
        "risks": [{"source": "model", "text": "模型说的：数据未经核实，注意口径"}],
    }
    card.update(overrides)
    return card


def _index2(card: dict) -> str | None:
    return validate_card_structure(card, PAIN_NOS, 2)


def test_valid_card_passes():
    assert _index2(_card()) is None


def test_topic_name_rejected():
    for claim in ("聊聊 AI 工具的选择", "谈谈我的效率心得", "AI 工具的选择", "介绍一下五分钟落地法"):
        assert _index2(_card(claim=claim)) is not None, claim
    assert is_topic_name("聊聊工具") and not is_topic_name("你收藏的教程正在拖垮你")


def test_predicate_markers_make_claim_rebuttable():
    assert _index2(_card(claim="越焦虑的人越该学 AI")) is None
    assert _index2(_card(claim="不要迷信收藏夹")) is None


def test_titles_rules():
    assert _index2(_card(titles=_card()["titles"][:2])) is not None  # 不足 3 条
    dup = [{"type": "冲突", "text": "a"}, {"type": "冲突", "text": "b"}, {"type": "好奇", "text": "c"}]
    assert _index2(_card(titles=dup)) is not None  # 钩子类型不互异
    overlong = [{"type": "冲突", "text": "字" * 31}, *_card()["titles"][1:]]
    assert _index2(_card(titles=overlong)) is not None  # 超 30 字


def test_angle_and_pain_refs_rules():
    assert _index2(_card(angle={"others": "", "mine": "x"})) is not None
    assert _index2(_card(pain_refs=[])) is not None
    assert _index2(_card(pain_refs=[{"no": 9, "text": "越界编号"}])) is not None


def test_scores_rules():
    scores = _card()["scores"] | {"pain": 6}
    assert _index2(_card(scores=scores)) is not None
    scores2 = _card()["scores"] | {"pain": 4.5}
    assert _index2(_card(scores=scores2)) is not None  # 非整数
    scores3 = _card()["scores"] | {"reasons": {"pain": "", "diff": "x", "talk": "x", "hook": "x"}}
    assert _index2(_card(scores=scores3)) is not None  # 依据缺失


def test_risks_prefix_rule():
    bad = [{"source": "model", "text": "数据未经核实"}]
    assert _index2(_card(risks=bad)) is not None


def test_compute_total_round_half_up():
    # 4*0.3+4*0.3+3*0.2+4*0.2 = 3.8
    assert compute_total({"pain": 4, "diff": 4, "talk": 3, "hook": 4}) == 3.8
    # 5*.3+4*.3+1*.2+5*.2 = 3.9
    assert compute_total({"pain": 5, "diff": 4, "talk": 1, "hook": 5}) == 3.9
    assert compute_total({"pain": 5, "diff": 5, "talk": 5, "hook": 5}) == 5.0
    assert compute_total({"pain": 4, "diff": 3, "talk": 4, "hook": 3}) == 3.5  # 3.5 边界保位


def test_compliance_casefold_and_sources():
    hit, reason = compliance_blocked(_card(claim="绝对最好用的 AI 工具"), banned_words=["绝对"], sensitive_topics=[])
    assert hit and reason == "系统判的：命中禁用词「绝对」"
    hit2, reason2 = compliance_blocked(_card(titles=[{"type": "好奇", "text": "FINANCE 内幕"}, *_card()["titles"][1:]]), banned_words=[], sensitive_topics=["finance"])
    assert hit2 and "finance" in reason2  # casefold 命中
    ok, reason3 = compliance_blocked(_card(), banned_words=["绝对"], sensitive_topics=["医疗"])
    assert not ok and reason3 is None


def test_admission_thresholds():
    assert meets_admission(3.6, 3)
    assert not meets_admission(3.5, 4)
    assert not meets_admission(4.0, 2)


def test_sanitize_ref_snapshots_keeps_only_real_layers():
    """① 引用清洗：只留「快照存在 + 该快照确有此层」，去重、每卡最多 2 条。"""
    from app.services.topic_scoring import sanitize_ref_snapshots

    skeletons = [
        {"snapshot_id": 3, "title": "竞品A", "layers": {"hook": "钩子层", "structure": "结构层"}, "missing": ["evidence"]},
        {"snapshot_id": 7, "title": "竞品B", "layers": {"conversion": "转化层"}, "missing": ["hook", "structure", "evidence"]},
    ]
    # 合法 + 重复 + 幻觉快照 + 不存在的层 + 超过 2 条上限
    raw = [
        {"snapshot_id": 3, "borrowed_layer": "hook"},
        {"snapshot_id": 3, "borrowed_layer": "hook"},
        {"snapshot_id": 999, "borrowed_layer": "hook"},
        {"snapshot_id": 3, "borrowed_layer": "evidence"},   # 该骨架没有 evidence 层
        {"snapshot_id": 7, "borrowed_layer": "conversion"},
        {"snapshot_id": 3, "borrowed_layer": "structure"},
    ]
    out = sanitize_ref_snapshots(raw, skeletons)
    assert out == [
        {"snapshot_id": 3, "borrowed_layer": "hook"},
        {"snapshot_id": 7, "borrowed_layer": "conversion"},
    ]
    # 非列表 / 空 → 空
    assert sanitize_ref_snapshots(None, skeletons) == []
    assert sanitize_ref_snapshots([{"snapshot_id": "x"}], skeletons) == []
    assert sanitize_ref_snapshots([], skeletons) == []
