"""给 admin / zhanghang 两个账号的档案追加一批平台违禁词（小红书合规口径）。

为什么分两层（重要）：
- `banned_words` 不只是给模型看的提示词，它同时是**硬门禁**：
  `casefold 子串匹配，命中即 blocked、该篇不落库`（topic_scoring.compliance_blocked /
  script_run_service._node_compliance）。
- 实测 32 篇现有语料：把"最""第一"当裸词存进去 ⇒ **"最" 命中 29 篇（最近/最后/最开始…）、
  "第一" 命中 16 篇（第一次…）⇒ 30/32 篇会被拦死**，流水线直接瘫 ✗✗。
⇒ 所以：
  ① 类别行（带示例）→ 给模型看规则，让它**泛化**避开同类表达；门禁不会误伤（整串匹配不到）；
  ② 明确违规的**多字词** → 进硬门禁（实测这 24 个在现有语料 0 命中，干净 ✓）；
  ③ "最""第一" 这类过泛字 → 只存**限定短语**（"最好/最佳/全网最"、"全网第一/行业第一"…）。

幂等：已存在的词不重复追加。
"""
import io
import json
import os
import urllib.request

from app.core.security import hash_token
from app.db.session import SessionLocal
from app.models import User
from app.models.session import Session as SessionModel
from app.services.auth_service import issue_session

USERS = ["admin", "zhanghang"]
B = os.environ.get("IPA_API_BASE", "http://127.0.0.1:8001")

CATEGORY_LINES = [
    "极限绝对化词：最/第一/顶级/全网唯一",
    "功效承诺词：根治/三天见效/祛斑/减肥",
    "站外导流词：微信/vx/加微/二维码",  # ≤20 字（列表项上限 20，私聊在硬门禁词里）
    "虚假权威词：国家级/特供/专家推荐",
    "封建迷信词：招财/旺运/转运/辟邪",
]

HARD_GATE_WORDS = [
    # 极限绝对化（明确违规形态，不含裸的"最/第一"）
    "顶级", "全网唯一", "100%有效", "零风险", "永久",
    # 功效承诺 / 医疗用语
    "根治", "三天见效", "祛斑", "减肥", "治疗", "消炎",
    # 站外导流
    "微信", "vx", "加微", "私聊", "二维码", "去某宝",
    # 虚假权威
    "国家级", "特供", "专家推荐", "驰名商标",
    # 封建迷信
    "招财", "旺运", "转运", "辟邪",
]

LIMITED_PHRASES = [
    # "最" 的绝对化形态（裸"最"会误伤"最近/最后/最开始"）
    "最好", "最佳", "最有效", "最强", "最便宜", "最安全", "全网最",
    # "第一" 的绝对化形态（裸"第一"会误伤"第一次"）
    "全网第一", "行业第一", "全国第一", "世界第一",
]

NEW_WORDS = CATEGORY_LINES + HARD_GATE_WORDS + LIMITED_PHRASES
IN_FIELDS = [
    "track", "audience", "positioning", "boundary", "language_habits",
    "banned_words", "values_bottomline", "sensitive_topics",
    "speed_wpm", "max_sentence_len", "series_hooks",
]


def call(path, method="GET", body=None, tok=None):
    req = urllib.request.Request(
        B + path,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + tok} if tok else {})},
        method=method,
    )
    try:
        return json.loads(urllib.request.urlopen(req).read())
    except urllib.error.HTTPError as e:
        raise RuntimeError("%s %s -> %s %s" % (method, path, e.code, e.read().decode()[:400]))


def run_one(username, tok):
    cur = call("/api/profile", tok=tok)
    old = list(cur.get("banned_words") or [])
    merged = list(old)
    added = []
    for w in NEW_WORDS:
        if w not in merged:
            merged.append(w)
            added.append(w)

    payload = {k: cur.get(k) for k in IN_FIELDS}
    payload["banned_words"] = merged
    out = call("/api/profile", "PUT", payload, tok=tok)

    print("=== %s ===" % username)
    print("  原有违禁词 %d 个 → 现在 %d 个（新增 %d）" % (len(old), len(out.get("banned_words") or []), len(added)))
    print("  新增:", "、".join(added[:8]), "…" if len(added) > 8 else "")
    # 回读复核
    got = call("/api/profile", tok=tok)
    got_words = got.get("banned_words") or []
    missing = [w for w in NEW_WORDS if w not in got_words]
    print("  回读校验: 新增词全部在库 =", not missing, ("| 缺: %s" % missing if missing else ""))
    print("  其余字段未动: track=%s | speed=%s | 单句=%s | 敏感=%s"
          % (got.get("track"), got.get("speed_wpm"), got.get("max_sentence_len"), got.get("sensitive_topics")))


for username in USERS:
    db = SessionLocal()
    u = db.query(User).filter_by(username=username).first()
    tok = issue_session(db, u)
    db.commit()
    db.close()
    try:
        run_one(username, tok)
    finally:
        # 清掉本次临时会话
        db2 = SessionLocal()
        n = db2.query(SessionModel).filter_by(token_hash=hash_token(tok)).delete()
        db2.commit()
        db2.close()
        print("  临时会话已清理:", n)

try:
    io.open("C:/Users/86134/AppData/Local/Temp/banned_words_added.json", "w", encoding="utf-8").write(
        json.dumps(NEW_WORDS, ensure_ascii=False, indent=2))
except OSError:
    pass  # Linux 上没有 Windows 临时目录，跳过
print("\n词表共 %d 条，已落两账号" % len(NEW_WORDS))
