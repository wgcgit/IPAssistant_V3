"""把主理人给的账号定位简报写进 admin 的账号档案（PUT /api/profile，走正式 API ✓）。

字段映射（简报 → profiles 表）：
  赛道/领域        → track
  目标人群        → audience
  账号定位/差异化 → positioning
  内容边界        → boundary      {text, tags}
  语言习惯与口头禅 → language_habits {text, tags}
  禁用词          → banned_words  [str]
  价值观底线      → values_bottomline
  敏感话题        → sensitive_topics [str]
  实测语速        → speed_wpm     （250-300 取中值 275）
  单句上限        → max_sentence_len（30）
  文稿类型        → article_types（另一个接口，已建 3 个 ✓）
"""
import json
import urllib.request

from app.db.session import SessionLocal
from app.models import User
from app.services.auth_service import issue_session

BRIEF = {
    "track": "身心健康、心理学、认知提升",
    "audience": "20-40 岁女性，压力大，焦虑迷茫、亚健康",
    "positioning": "活人感，真实博主就选题谈自己以及问题的普遍现象",
    "boundary": {"text": "不介意聊广告，不谈未经证实传闻", "tags": []},
    "language_habits": {
        "text": "习惯用和人聊天时的日常语气及用词，不会过于书面语，言语放在日常聊天中不会生硬",
        "tags": [],
    },
    "banned_words": ["参考小红书违规用词"],
    "values_bottomline": "爱国",
    "sensitive_topics": ["政治", "种族"],
    "speed_wpm": 275,
    "max_sentence_len": 30,
    "series_hooks": "",
}

db = SessionLocal()
u = db.query(User).filter_by(username="admin").first()
tok = issue_session(db, u)
db.commit()
db.close()

import os
B = os.environ.get("IPA_API_BASE", "http://127.0.0.1:8001")


def call(path, method="GET", body=None):
    req = urllib.request.Request(
        B + path,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + tok},
        method=method,
    )
    return json.loads(urllib.request.urlopen(req).read())


out = call("/api/profile", "PUT", BRIEF)
print("=== PUT /api/profile 返回 ===")
print(json.dumps(out, ensure_ascii=False, indent=2)[:1200])

print("\n=== GET /api/profile 复核 ===")
got = call("/api/profile")
for k in ["track", "audience", "positioning", "values_bottomline", "speed_wpm", "max_sentence_len"]:
    print("  %-18s = %s" % (k, got.get(k)))
print("  boundary          =", got.get("boundary"))
print("  language_habits   =", got.get("language_habits"))
print("  banned_words      =", got.get("banned_words"))
print("  sensitive_topics  =", got.get("sensitive_topics"))

print("\n=== admin 的类型标签 ===")
print("  ", [(t["id"], t["name"], t["status"]) for t in call("/api/article-types")])
