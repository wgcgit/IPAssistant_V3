"""选题评分模块（规格 §4 决策 D1/D3）：结构清单判定 + 总分重算 + 合规闸门。

- validate_card_structure：generate 重试环与 score 第 1 层共用，判项=规格 1–7 条。
- compute_total：系统重算总分，round-half-up 1 位小数，不收模型总分。
- compliance_blocked：档案禁词/敏感话题 casefold 字面匹配 → blocked + 系统判的原因。
"""
import math

from app.core.config import settings

# 谓语标记：含任一即视为「可被反驳的陈述」；全缺 + 开头是话题动词 → 话题名
_PREDICATE_MARKERS = (
    "为什么", "怎么", "如何", "该不该", "会不会", "是不是", "凭什么",
    "是", "能", "会", "该", "别", "不要", "越", "才", "正在", "就是", "都", "被", "把", "让", "在",
)
_TOPIC_STARTERS = ("聊聊", "谈谈", "介绍一下", "说说")


def is_topic_name(claim: str) -> bool:
    """PRD §4.4.3：主张必须是一句可被反驳的话，不接受话题名。"""
    text = (claim or "").strip()
    if not text:
        return True
    if any(text.startswith(starter) for starter in _TOPIC_STARTERS):
        return True
    return not any(marker in text for marker in _PREDICATE_MARKERS)


def validate_card_structure(card: dict, pain_nos: list[int], index: int) -> str | None:
    """结构清单（规格 1–7 条）。返回 None=合格；否则返回中文原因（整遍作废）。"""
    where = f"第 {index} 张卡"
    claim = card.get("claim")
    if not isinstance(claim, str) or not claim.strip():
        return f"{where}：主张为空"
    if len(claim.strip()) > 200:
        return f"{where}：主张超 200 字"
    if is_topic_name(claim):
        return f"{where}：主张是话题名，不是可被反驳的一句话"

    titles = card.get("titles")
    if not isinstance(titles, list) or len(titles) != 3:
        return f"{where}：标题方向必须恰 3 条"
    hook_types = {t.get("type") for t in titles if isinstance(t, dict)}
    if hook_types != {"冲突", "利益", "好奇"}:
        return f"{where}：三个标题方向的钩子类型必须互异（冲突/利益/好奇）"
    for t in titles:
        if not isinstance(t, dict) or not str(t.get("text", "")).strip():
            return f"{where}：标题方向存在空文本"
        if len(str(t["text"]).strip()) > settings.title_max_len:
            return f"{where}：标题方向超长（>30 字）"

    angle = card.get("angle")
    if not isinstance(angle, dict):
        return f"{where}：差异化角度缺失"
    if not str(angle.get("others", "")).strip() or not str(angle.get("mine", "")).strip():
        return f"{where}：差异化角度的「别人怎么讲/我怎么讲」必须都填"

    pain_refs = card.get("pain_refs")
    if not isinstance(pain_refs, list) or len(pain_refs) == 0:
        return f"{where}：痛点引用至少 1 条"
    allowed = set(pain_nos)
    for ref in pain_refs:
        if not isinstance(ref, dict):
            return f"{where}：痛点引用格式非法"
        if ref.get("no") not in allowed or not str(ref.get("text", "")).strip():
            return f"{where}：痛点引用的编号超出本轮痛点清单或原文为空"

    scores = card.get("scores")
    if not isinstance(scores, dict):
        return f"{where}：四维分缺失"
    for dim in ("pain", "diff", "talk", "hook"):
        val = scores.get(dim)
        if not isinstance(val, int) or isinstance(val, bool) or not (1 <= val <= 5):
            return f"{where}：四维分必须是 1–5 整数"
    reasons = scores.get("reasons")
    if not isinstance(reasons, dict) or any(
        not str(reasons.get(dim, "")).strip() for dim in ("pain", "diff", "talk", "hook")
    ):
        return f"{where}：四维打分依据必须逐维给出"

    risks = card.get("risks", [])
    if not isinstance(risks, list):
        return f"{where}：风险说明格式非法"
    for risk in risks:
        if not isinstance(risk, dict) or not str(risk.get("text", "")).startswith("模型说的："):
            return f"{where}：模型风险说明必须以「模型说的：」开头"

    return None


def compute_total(scores: dict) -> float:
    """总分 = Σ(维度×权重)，round-half-up 1 位小数（不收模型给的总分）。"""
    total = (
        scores["pain"] * settings.score_weights_pain
        + scores["diff"] * settings.score_weights_diff
        + scores["talk"] * settings.score_weights_talk
        + scores["hook"] * settings.score_weights_hook
    )
    return math.floor(total * 10 + 0.5) / 10


def compliance_blocked(card: dict, banned_words: list[str], sensitive_topics: list[str]) -> tuple[bool, str | None]:
    """合规闸门（逐张）：casefold 字面匹配。命中返回 (True, 系统判的原因)。"""
    angle = card.get("angle") or {}
    haystack = " ".join(
        [
            str(card.get("claim", "")),
            *[str(t.get("text", "")) for t in card.get("titles", []) if isinstance(t, dict)],
            str(angle.get("others", "")),
            str(angle.get("mine", "")),
        ]
    ).casefold()
    for word in banned_words:
        token = str(word).strip().casefold()
        if token and token in haystack:
            return True, f"系统判的：命中禁用词「{word}」"
    for topic in sensitive_topics:
        token = str(topic).strip().casefold()
        if token and token in haystack:
            return True, f"系统判的：命中敏感话题「{topic}」"
    return False, None


def meets_admission(total: float, diff_score: int) -> bool:
    """落库门槛：总分 ≥ 阈值 且 差异度 ≥ 阈值（config）。"""
    return total >= settings.topic_score_threshold and diff_score >= settings.topic_diff_threshold


def sanitize_ref_snapshots(raw, skeletons) -> list[dict]:
    """清洗选题卡引用的竞品骨架（生成节点专用）。

    模型可能给出不存在的 snapshot_id 或该骨架并没有的层名——一律丢弃，
    只保留「骨架真实存在 + 该骨架确有此层」的引用，每卡最多 2 条。
    """
    if not isinstance(raw, list):
        return []
    by_id: dict[int, dict] = {}
    for sk in skeletons or []:
        if not isinstance(sk, dict):
            continue
        sid = sk.get("snapshot_id")
        if sid is None:
            continue
        try:
            by_id[int(sid)] = sk
        except (TypeError, ValueError):
            continue
    out: list[dict] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        try:
            sid = int(item.get("snapshot_id"))
        except (TypeError, ValueError):
            continue
        sk = by_id.get(sid)
        if sk is None:
            continue
        layer = str(item.get("borrowed_layer") or "").strip()
        if layer not in (sk.get("layers") or {}):
            continue
        if any(o["snapshot_id"] == sid and o["borrowed_layer"] == layer for o in out):
            continue
        out.append({"snapshot_id": sid, "borrowed_layer": layer})
        if len(out) >= 2:
            break
    return out
