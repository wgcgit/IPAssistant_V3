"""写稿语言硬指标本地计算器（规格 D4：一切指标系统算，模型给的数值一律丢弃）。

- 句子切分：按 。！？；?! 分（逗号不作句界——口播换气以句为单位）。
- sentence_overrun_rate：超长句（有效字数 > 档案 max_sentence_len）占比。
- formal_word_hits：内置书面词表逐个计次（去重命中数，≥config 阈值退回）。
- reuse_rate：与最近已采纳稿逐句 normalize 后完全相同计重复（规格拍板⑤）。
- 时长/字数口径复用 text_metrics（同一套口径，PRD §3.5）。
"""
import re

from app.core.config import settings
from app.services.text_metrics import count_words

# 内置书面词表（PRD §3.5：首先/其次/综上所述/值得一提的是等；全局固定）
FORMAL_WORDS = (
    "首先", "其次", "再者", "此外", "综上所述", "总而言之", "值得一提的是",
    "与此同时", "相对而言", "由此可见", "换言之", "显而易见", "毋庸置疑",
    "另一方面", "在这种情况下", "据此", "进而", "抑或", "倘若", "譬如",
)

_SENTENCE_SPLIT = re.compile(r"[。！？；?!;]+")
_NORMALIZE = re.compile(r"[\s，、,．.：:「」『』\"'（）()【】\[\]—\-…·]+")


def split_sentences(text: str) -> list[str]:
    """按句终符切句；空句丢弃，保留句内文本（不含句终符）。"""
    parts = _SENTENCE_SPLIT.split(text or "")
    return [p for p in (s.strip() for s in parts) if p]


def sentence_overrun_rate(text: str, max_len: int) -> float:
    """超长句占比（有效字数按字数口径剔除标点空格）；上限来自档案 max_sentence_len。无句时 0.0。"""
    sentences = split_sentences(text)
    if not sentences:
        return 0.0
    over = sum(1 for s in sentences if count_words(s) > max_len)
    return over / len(sentences)


def formal_word_hits(text: str) -> int:
    """书面词去重命中数（出现即计 1，不看次数）。"""
    hits = 0
    for w in FORMAL_WORDS:
        if w in (text or ""):
            hits += 1
    return hits


def _norm_sentence(sentence: str) -> str:
    return _NORMALIZE.sub("", sentence or "").casefold()


def reuse_rate(text: str, prior_contents: list[str]) -> float:
    """模板句复用率 = 与既有已采纳稿重复的句子数 ÷ 本稿总句数（拍板⑤）。

    prior_contents 取最近 reuse_compare_recent 篇的版本正文；空历史 → 0.0。
    """
    sentences = split_sentences(text)
    if not sentences or not prior_contents:
        return 0.0
    recent = prior_contents[: settings.reuse_compare_recent]
    prior_sentences = {
        _norm_sentence(s)
        for content in recent
        for s in split_sentences(content)
        if _norm_sentence(s)
    }
    if not prior_sentences:
        return 0.0
    dup = sum(1 for s in sentences if _norm_sentence(s) in prior_sentences)
    return dup / len(sentences)


def est_duration_sec(text: str, speed_wpm: int) -> int:
    """预估口播时长（秒）= 有效字数 ÷ 语速 × 60，round-half-up（与 text_metrics 同口径）。"""
    import math

    words = count_words(text)
    return math.floor(words / speed_wpm * 60 + 0.5)


def deviation(actual_sec: int, target_sec: int) -> float:
    """相对目标时长的偏离（正=超、负=不足）。目标为 0 时返回 0.0。"""
    if target_sec <= 0:
        return 0.0
    return (actual_sec - target_sec) / target_sec
