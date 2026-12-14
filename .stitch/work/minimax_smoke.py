"""真机冒烟：切 MiniMax 后跑通两条真链路（①拆解 ②选题 Run 八节点）。
key 只从 backend/.env 读，不打印。"""
import json, os, sys, time, urllib.request, urllib.error
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "backend"))

API = "http://127.0.0.1:8000"

def call(method, path, token=None, payload=None, timeout=600):
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8") if payload is not None else None
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(API + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode("utf-8"))

# 会话（不改密码）
from app.db.session import SessionLocal
from app.models import User
from app.services.auth_service import issue_session
db = SessionLocal()
u = db.query(User).filter_by(username="zhanghang").one()
token = issue_session(db, u); db.commit(); db.close()

from app.core.config import settings
print(f"配置：{settings.llm_model} @ {settings.llm_base_url} timeout={settings.llm_timeout_seconds}s max_tokens={settings.llm_max_tokens}")

# ① 重拆解一篇文章（真 LLM）
st, art = call("GET", "/api/articles/6", token)
print(f"① 文章 id=6 拆解前：{art['deconstruct_status']} model={art.get('deconstruct',{}).get('model') if art.get('deconstruct') else None}")
st, body = call("POST", f"/api/articles/6/deconstruct", token, timeout=60)
print(f"   重拆解请求 → {st} {body}")
t0 = time.time()
for _ in range(90):
    time.sleep(4)
    st, art = call("GET", "/api/articles/6", token)
    ds = art["deconstruct_status"]
    if ds in ("done", "failed"):
        print(f"   拆解完成：{ds}（{time.time()-t0:.0f}s）model={art.get('deconstruct',{}).get('model') if art.get('deconstruct') else None}")
        print(f"   layers={json.dumps((art.get('deconstruct') or {}).get('layers'), ensure_ascii=False)[:220]}")
        break
else:
    print("   拆解超时")

# ② 选题 Run（真 LLM 八节点）
st, types = call("GET", "/api/types?status=active", token)
tid = types["items"][0]["id"] if isinstance(types, dict) else types[0]["id"]
st, run = call("POST", "/api/runs", token, {
    "competitor_ids": [6, 7, 8], "avoid_published": True, "type_id": tid,
    "account": "", "direction": "焦虑与自我觉察", "card_count": 8,
})
print(f"② 选题 Run 启动 → {st} run_id={run.get('id') if isinstance(run, dict) else run}")
rid = run["id"] if isinstance(run, dict) else None
t0 = time.time()
for _ in range(200):
    time.sleep(6)
    st, r = call("GET", f"/api/runs/{rid}", token)
    s = r.get("status")
    nodes = r.get("nodes") or []
    if s in ("success", "failed", "partial"):
        print(f"   Run 结束：{s}（{time.time()-t0:.0f}s）")
        for n in nodes:
            print(f"     {n.get('seq')}. {n.get('node_name'):<22} {n.get('status')} {(n.get('error') or '')[:60]}")
        res = r.get("result") or {}
        cards = res.get("cards") or []
        print(f"   选题卡 {len(cards)} 张")
        for c in cards[:3]:
            print(f"     · {str(c.get('title'))[:30]} | {str(c.get('hook'))[:40]} | 总分={c.get('total')}")
        break
else:
    print("   Run 超时")
