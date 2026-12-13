"""写稿指标模块单测（规格 D4 + §3.5 口径；阈值走 config）。"""
from app.core.config import settings
from app.services.script_metrics import (
    deviation,
    est_duration_sec,
    formal_word_hits,
    reuse_rate,
    sentence_overrun_rate,
    split_sentences,
)
from app.services.script_templates import DEFAULT_SEGMENTS, STRUCTURE_SEGMENTS, segments_for


def test_split_sentences():
    assert split_sentences("第一句。第二句！第三句？") == ["第一句", "第二句", "第三句"]
    assert split_sentences("问句？短句；还有。") == ["问句", "短句", "还有"]
    assert split_sentences("没有句读的文本") == ["没有句读的文本"]
    assert split_sentences("") == []
    assert split_sentences("。。。！") == []


def test_sentence_overrun_rate():
    text = "短句。" + "这" * 31 + "。" + "中等长度的一句正常话。" + "又" * 35 + "。"
    # 4 句，2 句超 30 → 0.5
    assert sentence_overrun_rate(text, max_len=30) == 0.5
    assert sentence_overrun_rate("都是短句。没问题。", max_len=30) == 0.0
    assert sentence_overrun_rate("", max_len=30) == 0.0


def test_formal_word_hits_dedupe():
    text = "首先讲第一点，其次讲第二点，再次强调一下首先这个词又出现了。"
    # 命中：首先、其次（再次不在词表）→ 去重 2
    assert formal_word_hits(text) == 2
    assert formal_word_hits("综上所述，与此同时，值得一提的是，结果不错。") == 3
    assert formal_word_hits("全是口语。没毛病。") == 0


def test_reuse_rate():
    prior = ["昨天的第一句话。昨天的第二句话。完全不同的收尾。"]
    mine = "昨天的第一句话。我自己的新句子。昨天的第二句话。再来一句新的。"
    # 4 句中 2 句重复 → 0.5
    assert reuse_rate(mine, prior) == 0.5
    assert reuse_rate("全新的句子。没有重复。", prior) == 0.0
    assert reuse_rate("任意内容。", []) == 0.0  # 无历史
    # normalize 后重复（标点差异不算新句）
    mine2 = "昨天的第一句话！"
    assert reuse_rate(mine2, prior) == 1.0


def test_duration_and_deviation():
    # 260 字/分 → 260 字 = 60 秒
    assert est_duration_sec("字" * 260, 260) == 60
    assert est_duration_sec("字" * 130, 260) == 30
    assert deviation(127, 120) > settings.timing_ok_band  # ≈5.8% 偏离压过 ±5% 线
    assert deviation(122, 120) < settings.timing_ok_band  # ≈1.7% 在区间内
    assert abs(deviation(120, 120)) == 0.0
    assert deviation(0, 0) == 0.0


def test_templates_and_default_fallback():
    assert len(STRUCTURE_SEGMENTS) == 8
    for name, segs in STRUCTURE_SEGMENTS.items():
        assert [s["label"] for s in segs] == ["钩子", "共鸣", "主张", "论证", "金句", "行动"]
        assert abs(sum(s["ratio"] for s in segs) - 1.0) < 0.01
    segs, is_default = segments_for("痛点反转型")
    assert not is_default and segs[0]["ratio"] == 0.20
    segs2, is_default2 = segments_for("不存在的结构")
    assert is_default2 and len(segs2) == 6
    assert abs(sum(s["ratio"] for s in segs2) - 1.0) < 0.01
    assert all(s["label"] in DEFAULT_SEGMENTS[i]["label"] for i, s in enumerate(segs2))
