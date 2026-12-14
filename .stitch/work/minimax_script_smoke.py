"""真机冒烟②：MiniMax-M4 跑写稿 Run（6 节点：claim→structure→colloquial→timing→compliance→package）。
先采纳选题 run=1 的第一张卡，再起写稿。key 不打印。"""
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

from app.db.session import SessionLocal
from app.models import User, Topic
from app.services.auth_service import issue_session
db = SessionLocal()
u = db.query(User).filter_by(username="zhanghang").one()
token = issue_session(db, u); db.commit()
topic = db.query(Topic).filter_by(run_id=1).order_by(Topic.id).first()
tid = topic.id
db.close()

st, res = call("POST", "/api/runs/1/adopt-all", token, {})
print(f"采纳选题卡 → {st} {str(res)[:120]}", flush=True)
st, arts = call("GET", "/api/runs/1/articles", token)
print(f"run 选题文章 → {st} {str(arts)[:120]}")

st, run = call("POST", "/api/script-runs", token, {
    "topic_id": tid, "duration_sec": 180, "structure_mode": "random",
    "structure_type": None, "refs_assimilation": [1], "refs_contrast": [6],
    "extra_brief": "语气平实，少用术语", "claim": None, "force_model_claim": False,
})
print(f"写稿 Run 启动 → {st} {run}", flush=True)
rid = run.get("id") if isinstance(run, dict) else None
t0 = time.time()
for _ in range(180):
    time.sleep(6)
    st, r = call("GET", f"/api/runs/{rid}", token)
    s = r.get("status")
    if s in ("success", "failed", "partial", "blocked"):
        print(f"Run 结束：{s}（{time.time()-t0:.0f}s）")
        for n in r.get("nodes") or []:
            print(f"   {n.get('seq')}. {n.get('node_name'):<20} {n.get('status')} {(n.get('error') or '')[:60]}")
        res = r.get("result") or {}
        print("   result keys:", list(res.keys())[:12])
        print("   articles:", str(res.get("articles") or res.get("article_ids"))[:200])
        break
else:
    print("Run 超时")
