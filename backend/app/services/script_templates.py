"""写稿域内置常量：八结构 × 六段配比模板（规格拍板③）。

段标签固定六个（PRD §4.5.3/P17：钩子/共鸣/主张/论证/金句/行动），
ratio = 该段目标时长占比（合计 1.0）；「无匹配模板」→ DEFAULT_SEGMENTS 均分 + low_confidence。
"""

SEGMENT_LABELS = ["钩子", "共鸣", "主张", "论证", "金句", "行动"]

DEFAULT_SEGMENTS = [{"label": label, "ratio": round(1.0 / 6, 4)} for label in SEGMENT_LABELS]

# 各结构的六段配比（拍板③：内置常量模板库；段标签固定，结构只影响节奏与信息密度）
STRUCTURE_SEGMENTS: dict[str, list[dict]] = {
    "痛点反转型": [
        {"label": "钩子", "ratio": 0.20},
        {"label": "共鸣", "ratio": 0.20},
        {"label": "主张", "ratio": 0.10},
        {"label": "论证", "ratio": 0.30},
        {"label": "金句", "ratio": 0.10},
        {"label": "行动", "ratio": 0.10},
    ],
    "亲历复盘型": [
        {"label": "钩子", "ratio": 0.15},
        {"label": "共鸣", "ratio": 0.25},
        {"label": "主张", "ratio": 0.10},
        {"label": "论证", "ratio": 0.30},
        {"label": "金句", "ratio": 0.10},
        {"label": "行动", "ratio": 0.10},
    ],
    "清单盘点型": [
        {"label": "钩子", "ratio": 0.15},
        {"label": "共鸣", "ratio": 0.10},
        {"label": "主张", "ratio": 0.10},
        {"label": "论证", "ratio": 0.45},
        {"label": "金句", "ratio": 0.10},
        {"label": "行动", "ratio": 0.10},
    ],
    "对比打脸型": [
        {"label": "钩子", "ratio": 0.20},
        {"label": "共鸣", "ratio": 0.15},
        {"label": "主张", "ratio": 0.10},
        {"label": "论证", "ratio": 0.35},
        {"label": "金句", "ratio": 0.10},
        {"label": "行动", "ratio": 0.10},
    ],
    "反常识论证型": [
        {"label": "钩子", "ratio": 0.25},
        {"label": "共鸣", "ratio": 0.10},
        {"label": "主张", "ratio": 0.15},
        {"label": "论证", "ratio": 0.30},
        {"label": "金句", "ratio": 0.10},
        {"label": "行动", "ratio": 0.10},
    ],
    "教程步骤型": [
        {"label": "钩子", "ratio": 0.10},
        {"label": "共鸣", "ratio": 0.10},
        {"label": "主张", "ratio": 0.10},
        {"label": "论证", "ratio": 0.50},
        {"label": "金句", "ratio": 0.10},
        {"label": "行动", "ratio": 0.10},
    ],
    "故事案例型": [
        {"label": "钩子", "ratio": 0.20},
        {"label": "共鸣", "ratio": 0.30},
        {"label": "主张", "ratio": 0.10},
        {"label": "论证", "ratio": 0.20},
        {"label": "金句", "ratio": 0.10},
        {"label": "行动", "ratio": 0.10},
    ],
    "问答对话型": [
        {"label": "钩子", "ratio": 0.15},
        {"label": "共鸣", "ratio": 0.15},
        {"label": "主张", "ratio": 0.15},
        {"label": "论证", "ratio": 0.35},
        {"label": "金句", "ratio": 0.10},
        {"label": "行动", "ratio": 0.10},
    ],
}


def segments_for(structure_type: str | None) -> tuple[list[dict], bool]:
    """返回 (六段[{label, ratio}], is_default)。

    结构不在枚举内（含 None）→ 默认均分配比 + is_default=True（编排器据此标 low_confidence）。
    """
    segs = STRUCTURE_SEGMENTS.get(structure_type or "")
    if segs is None:
        return [dict(s) for s in DEFAULT_SEGMENTS], True
    return [dict(s) for s in segs], False


def skeleton_card_rows(paragraphs: list[dict], est: int) -> list[dict]:
    """无模型文案时的提词卡骨架（拍板⑦兜底、拍板③空卡继承兜底）。

    package 的提词卡模型调用失败或旧版卡为空时，保证每个版本仍有一张可用的六行卡：
    seg=段标签、first_prompt=段首 14 字、seconds 按各段字数占比 × est（语速恒定）、
    cumulative 累计；breath/emphasis 留空（这两个是模型产物，不造假）。
    """
    from app.services.text_metrics import count_words

    texts = [str(p.get("text") or "") for p in paragraphs]
    total = sum(count_words(t) for t in texts) or 1
    rows: list[dict] = []
    cumulative = 0
    for p, t in zip(paragraphs, texts):
        seconds = max(1, round(est * (count_words(t) / total)))
        cumulative += seconds
        rows.append(
            {
                "seg": str(p.get("label") or ""),
                "first_prompt": t.strip()[:14],
                "seconds": seconds,
                "cumulative": cumulative,
                "breath": "",
                "emphasis": "",
            }
        )
    return rows
