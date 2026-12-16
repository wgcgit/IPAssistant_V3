"""复核 admin 名下的档案 / 类型 / 文章，并清掉临时会话。"""
import json
import urllib.request

from app.core.security import hash_token
from app.db.session import SessionLocal
from app.models import User
from app.models.session import Session as SessionModel
from app.services.auth_service import issue_session

db = SessionLocal()
u = db.query(User).filter_by(username="admin").first()
tok = issue_session(db, u)
db.commit()
db.close()

import os
B = os.environ.get("IPA_API_BASE", "http://127.0.0.1:8001")


def call(path):
    req = urllib.request.Request(B + path, headers={"Authorization": "Bearer " + tok})
    return json.loads(urllib.request.urlopen(req).read())


print("=== admin 的类型标签 ===")
print("  ", [(t["id"], t["name"], t["status"]) for t in call("/api/types")])

print("=== admin 名下的语料库 ===")
for origin in ["history", "competitor", "generated"]:
    d = call("/api/articles?origin=%s&page_size=50" % origin)
    items = d.get("items", [])
    print("  origin=%-11s -> %2d 篇" % (origin, len(items)))
    for i in items:
        print("      -", (i.get("title") or "")[:24], "| 类型:", i.get("type_name") or i.get("type_tag"),
              "|", i.get("word_count"), "字 | 拆解:", i.get("deconstruct_status"))

print("=== 档案里的类型关联（文稿类型）===")
p = call("/api/profile")
print("   track =", p.get("track"), "| speed =", p.get("speed_wpm"), "| 单句上限 =", p.get("max_sentence_len"))

# 清掉本次临时会话
db2 = SessionLocal()
n = db2.query(SessionModel).filter_by(token_hash=hash_token(tok)).delete()
db2.commit()
rows = [(r.id, r.user_id, str(r.created_at)) for r in db2.query(SessionModel).all()]
print("=== 清理临时会话 %d 个 | 剩余会话: %s ===" % (n, rows))
db2.close()
