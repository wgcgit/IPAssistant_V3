"""把 exp/ 下的 10 篇素材入库到 zhanghang 账号（5 篇历史 + 5 篇竞品）。

- 标题由主理人验收时授权我逐篇总结（见下方 PLAN）；类型标签一律对标现有标签库，不新建。
- 竞品篇的 source_url 用本地素材真实 file URI、account_name 用「对标·<主题>博主」占位
  （素材本身没有原帖链接与账号名，UI 里可改）。
运行：uv run python .stitch/work/import_exp.py （需后端在 8000 上跑着）
"""
import io
import json
import os
import sys
import time
import urllib.error
import urllib.request

API = "http://127.0.0.1:8000"
EXP = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "exp")

# 标题（逐篇总结）+ 类型标签 id：1=科学认知 2=健康提升 3=身心健康
PLAN = [
    ("旧搞1.txt", "history", "低谷期的大脑骗局：绝望是假象，四个方法把自己拉出来", 1, ""),
    ("旧搞2.txt", "history", "越想暴富越焦虑：显化法则的底层逻辑是布施", 1, ""),
    ("旧搞3.txt", "history", "治好 50% 精神内耗：《了凡四训》的改命底层逻辑", 1, ""),
    ("旧搞4.txt", "history", "人生卡住时怎么办：施图茨的生命力金字塔与「珍珠串」", 3, ""),
    ("旧搞5.txt", "history", "一招让焦虑愤怒消失：观察者效应与「看见即解脱」", 3, ""),
    ("竞品1.txt", "competitor", "斯坦福奥德赛计划：写三种五年人生，终结迷茫", 1, "对标·人生规划博主"),
    ("竞品2.txt", "competitor", "告别全盘吸收：用批判性思维锻造独立观点", 1, "对标·批判性思维博主"),
    ("竞品3.txt", "competitor", "意识才是本源：无限意识的化身与观察者视角", 1, "对标·意识科学博主"),
    ("竞品4.txt", "competitor", "失去心力是升级：放下世俗追逐，找回自由与纯粹快乐", 3, "对标·心灵疗愈博主"),
    ("竞品5.txt", "competitor", "描述即拥有：用关键词把愿望从无形拉进现实", 1, "对标·显化法则博主"),
]


def mint_token() -> str:
    """给 zhanghang 签一个会话（不改她的密码）——走服务层正式签发路径。"""
    sys.path.insert(0, os.path.abspath(os.path.join(EXP, "..", "backend")))
    from app.db.session import SessionLocal
    from app.models import User
    from app.services.auth_service import issue_session

    db = SessionLocal()
    try:
        user = db.query(User).filter_by(username="zhanghang").one()
        token = issue_session(db, user)
        db.commit()
        return token
    finally:
        db.close()


def call(method: str, path: str, token: str, payload=None):
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        API + path,
        data=data,
        method=method,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {token}",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode("utf-8"))


def main() -> int:
    token = mint_token()
    print(f"会话已签发（zhanghang）")
    # 幂等：已存在同标题（同来源）就跳过（重跑不产生重复）
    existing = set()
    for origin in ("history", "competitor"):
        status, body = call("GET", f"/api/articles?origin={origin}&page_size=100", token)
        if status == 200:
            for it in body.get("items", []):
                existing.add((origin, it.get("title")))

    created = []
    for fname, origin, title, type_id, account_name in PLAN:
        if (origin, title) in existing:
            print(f"SKIP {fname} 已存在（{origin} / {title}）")
            continue
        path = os.path.join(EXP, fname)
        content = io.open(path, encoding="utf-8", errors="replace").read().replace("\xa0", " ").strip()
        payload = {
            "origin": origin,
            "title": title,
            "content": content,
            "type_id": type_id,
        }
        if origin == "competitor":
            payload["source_url"] = "file:///" + path.replace("\\", "/")
            payload["account_name"] = account_name
        status, body = call("POST", "/api/articles", token, payload)
        if status not in (200, 201):
            print(f"FAIL {fname} → {status} {body}")
            return 1
        created.append((fname, origin, title, type_id, body["id"]))
        print(f"OK   {fname} → id={body['id']} 拆解状态={body.get('deconstruct_status')}  {title}")

    print("\n等拆解（LLM）完成…")
    pending = {row[4] for row in created}
    deadline = time.time() + 900
    states = {}
    while pending and time.time() < deadline:
        time.sleep(10)
        for aid in list(pending):
            status, body = call("GET", f"/api/articles/{aid}", token)
            if status == 200:
                st = body.get("deconstruct_status")
                states[aid] = st
                if st in ("done", "failed"):
                    pending.discard(aid)
                    print(f"  id={aid} 拆解={st}")
    print("\n汇总：")
    for fname, origin, title, type_id, aid in created:
        print(f"  id={aid:>3} {origin:<9} type={type_id} 拆解={states.get(aid, '?')}  {title}")
    if pending:
        print(f"仍有 {len(pending)} 篇未完成拆解：{sorted(pending)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
