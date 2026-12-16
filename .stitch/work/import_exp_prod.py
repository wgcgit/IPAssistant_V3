"""把 exp/ 下的 10 篇素材入库到线上（生产）库：5 篇历史 + 5 篇竞品。

与 .stitch/work/import_exp.py（本地开发库那版）同一套口径，只改三处：
  1. API 地址走环境变量 IPA_API_BASE，默认打生产后端 127.0.0.1:8001（本地那版是 8000）；
  2. 类型标签**按名字**取（不存在就先建），不写死 id —— 生产库的 id 与本地不同；
  3. 素材目录按脚本自身位置推仓库根的 exp/，不写死盘符。

幂等：同 (origin, title) 已存在就跳过，重跑不产生重复。
类型标签一律只对标现有标签库（科学认知 / 健康提升 / 身心健康），不新建别的标签。
竞品篇的 source_url 用本地素材真实 file URI、account_name 用「对标·<主题>博主」占位。

运行（服务器上）：
    cd /opt/ipassistant_v3/backend && \
    IPA_API_BASE=http://127.0.0.1:8001 .venv/bin/python ../.stitch/work/import_exp_prod.py
"""
import io
import json
import os
import sys
import time
import urllib.error
import urllib.request

API = os.environ.get("IPA_API_BASE", "http://127.0.0.1:8001").rstrip("/")
REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
EXP = os.environ.get("IPA_EXP_DIR", os.path.join(REPO, "exp"))
BACKEND = os.path.join(REPO, "backend")

# 类型标签按名字取（不存在就建这三个，不多建）
TYPE_NAMES = ["科学认知", "健康提升", "身心健康"]

# (素材文件, origin, 标题, 类型名, 对标账号名)
PLAN = [
    ("旧搞1.txt", "history", "低谷期的大脑骗局：绝望是假象，四个方法把自己拉出来", "科学认知", ""),
    ("旧搞2.txt", "history", "越想暴富越焦虑：显化法则的底层逻辑是布施", "科学认知", ""),
    ("旧搞3.txt", "history", "治好 50% 精神内耗：《了凡四训》的改命底层逻辑", "科学认知", ""),
    ("旧搞4.txt", "history", "人生卡住时怎么办：施图茨的生命力金字塔与「珍珠串」", "身心健康", ""),
    ("旧搞5.txt", "history", "一招让焦虑愤怒消失：观察者效应与「看见即解脱」", "身心健康", ""),
    ("竞品1.txt", "competitor", "斯坦福奥德赛计划：写三种五年人生，终结迷茫", "科学认知", "对标·人生规划博主"),
    ("竞品2.txt", "competitor", "告别全盘吸收：用批判性思维锻造独立观点", "科学认知", "对标·批判性思维博主"),
    ("竞品3.txt", "competitor", "意识才是本源：无限意识的化身与观察者视角", "科学认知", "对标·意识科学博主"),
    ("竞品4.txt", "competitor", "失去心力是升级：放下世俗追逐，找回自由与纯粹快乐", "身心健康", "对标·心灵疗愈博主"),
    ("竞品5.txt", "competitor", "描述即拥有：用关键词把愿望从无形拉进现实", "科学认知", "对标·显化法则博主"),
]

USERNAME = os.environ.get("IPA_IMPORT_USER", "zhanghang")


def mint_token() -> str:
    """给目标账号签一个会话（不改它的密码）——走服务层正式签发路径。"""
    sys.path.insert(0, BACKEND)
    from app.db.session import SessionLocal
    from app.models import User
    from app.services.auth_service import issue_session

    db = SessionLocal()
    try:
        user = db.query(User).filter_by(username=USERNAME).one()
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


def ensure_types(token: str) -> dict:
    """按名字取类型标签 id；缺的先建（幂等）。"""
    status, body = call("GET", "/api/types", token)
    if status != 200:
        raise SystemExit(f"读类型标签失败：{status} {body}")
    by_name = {t["name"]: t["id"] for t in body}
    for name in TYPE_NAMES:
        if name in by_name:
            continue
        st, created = call("POST", "/api/types", token, {"name": name, "remark": ""})
        if st != 201:
            raise SystemExit(f"建类型标签「{name}」失败：{st} {created}")
        by_name[name] = created["id"]
        print(f"  新建类型标签 {name} → id={created['id']}")
    return by_name


def logout(token: str) -> None:
    """跑完撤销自己签的会话，不在线上留活 token（失败也不影响导入结果）。"""
    try:
        call("POST", "/api/auth/logout", token)
    except Exception as exc:  # noqa: BLE001 —— 撤销失败只告警
        print(f"警告：撤销会话失败（可手工处理）：{exc}")


def main() -> int:
    print(f"目标 API：{API}")
    print(f"素材目录：{EXP}")
    token = mint_token()
    print(f"会话已签发（{USERNAME}）")

    type_ids = ensure_types(token)
    print("类型标签：", type_ids)

    existing = set()
    for origin in ("history", "competitor"):
        status, body = call("GET", f"/api/articles?origin={origin}&page_size=100", token)
        if status == 200:
            for it in body.get("items", []):
                existing.add((origin, it.get("title")))

    created = []
    for fname, origin, title, type_name, account_name in PLAN:
        if (origin, title) in existing:
            print(f"SKIP {fname} 已存在（{origin} / {title}）")
            continue
        path = os.path.join(EXP, fname)
        content = io.open(path, encoding="utf-8", errors="replace").read().replace("\xa0", " ").strip()
        payload = {
            "origin": origin,
            "title": title,
            "content": content,
            "type_id": type_ids[type_name],
        }
        if origin == "competitor":
            payload["source_url"] = "file:///" + path.replace("\\", "/")
            payload["account_name"] = account_name
        status, body = call("POST", "/api/articles", token, payload)
        if status not in (200, 201):
            print(f"FAIL {fname} → {status} {body}")
            return 1
        created.append((fname, origin, title, type_name, body["id"]))
        print(f"OK   {fname} → id={body['id']} 拆解状态={body.get('deconstruct_status')}  {title}")

    print("\n等拆解（LLM）完成…")
    pending = {row[4] for row in created}
    deadline = time.time() + 1800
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
    for fname, origin, title, type_name, aid in created:
        print(f"  id={aid:>3} {origin:<9} 类型={type_name:<6} 拆解={states.get(aid, '?')}  {title}")
    if pending:
        print(f"仍有 {len(pending)} 篇未完成拆解：{sorted(pending)}")
    logout(token)
    print("会话已撤销 ✓")
    return 0


if __name__ == "__main__":
    sys.exit(main())
