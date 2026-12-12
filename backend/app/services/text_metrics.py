"""字数与时长口径（规格 §3.3，对齐 PRD §3.5 全局口径）。

字数 = 按字符计、不含标点与空格、不分中英文、全局固定；
M4 写稿 timing 节点必须复用本函数，禁止另写实现。
"""
import math
import unicodedata


def count_words(content: str) -> int:
    """正文有效字数：剔除空白符与 Unicode 标点类（category 以 P 开头）后计数。"""
    n = 0
    for ch in content or "":
        if ch.isspace():
            continue
        if unicodedata.category(ch).startswith("P"):
            continue
        n += 1
    return n


def est_duration_sec(word_count: int, speed_wpm: int) -> int:
    """估算时长（秒）= 字数 / 语速(字每分) × 60，四舍五入（round-half-up，非银行家舍入）。"""
    if speed_wpm <= 0:
        return 0
    return math.floor(word_count / speed_wpm * 60 + 0.5)
