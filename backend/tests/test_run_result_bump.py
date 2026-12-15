"""回归：`_bump_result` 的**共享引用**坑（2026-12-15 真机揪出 ✓）。

## 现象

写稿 Run 的 `compliance` 节点逐篇处理两篇稿（A、B）。节点返回的输出里
**A、B 两份指标都在** ✓（`NodeLog.output_ref` ✓），但落库的 `run.result`
**只有 A** ✗ → B 篇的合规指标在页面上查不到 ✓ ✗。

## 根因

`_bump_result` 这样写：

```python
run.result = {**(run.result or {}), **patch}   # patch 里的 dict 是**活对象** ✓
db.commit()
```

处理 A 时，`run.result["compliance"]` 与局部变量 `compliance` **指向同一个 dict** ✓。
处理 B 时 `compliance["b"] = {...}` **就地改了这个已被序列化的对象** ✓ →
`run.result` 的**新值与旧值 `==` 相等**（因为内外层共用同一个被改过的 dict ✓）→
**SQLAlchemy 的等值比较认为「没变」→ 不发 UPDATE** ✗ → 库里留的还是 A 那次的快照 ✗。

**修法**：写入前**深拷贝**快照 —— 落库的值必须是「那一刻的拷贝」，
不能与后续要改的对象共享引用 ✓。
"""
from app.models import Profile, Run, User
from app.services import topic_run_service


def _make_run(db_session) -> Run:
    user = User(username="bump", password_hash="x")
    db_session.add(user)
    db_session.flush()
    profile = Profile(user_id=user.id)
    db_session.add(profile)
    db_session.flush()
    run = Run(profile_id=profile.id, kind="script", input_snapshot={}, status="running")
    db_session.add(run)
    db_session.commit()
    return run


def test_bump_result_keeps_later_nested_mutation(db_session):
    """**逐篇累积**的 dict：第二次 bump 后库里必须有 B ✓（这是真机丢过的那条 ✓）。"""
    run = _make_run(db_session)

    compliance: dict = {"a": {"metrics": {"overrun": 0.1}}}
    topic_run_service._bump_result(db_session, run.id, {"compliance": compliance})
    # 处理第二篇：就地往同一个 dict 里塞（生产代码就是这么写的 ✓）
    compliance["b"] = {"metrics": {"overrun": 0.2}}
    topic_run_service._bump_result(db_session, run.id, {"compliance": compliance})

    db_session.expire_all()
    saved = db_session.get(Run, run.id).result or {}
    assert set((saved.get("compliance") or {}).keys()) == {"a", "b"}, (
        f"库里只剩 {list((saved.get('compliance') or {}).keys())}，第二篇的指标丢了"
    )
    assert saved["compliance"]["b"]["metrics"]["overrun"] == 0.2


def test_bump_result_isolates_snapshot_from_later_mutation(db_session):
    """**落库的值是快照** ✓ —— 之后再改局部 dict，不该影响已落库的内容 ✓。"""
    run = _make_run(db_session)

    payload = {"a": {"metrics": {"overrun": 0.1}}}
    topic_run_service._bump_result(db_session, run.id, {"compliance": payload})
    payload["a"]["metrics"]["overrun"] = 0.99  # 事后改局部对象 ✓

    db_session.expire_all()
    saved = db_session.get(Run, run.id).result or {}
    assert saved["compliance"]["a"]["metrics"]["overrun"] == 0.1, "库里被事后改动了 → 快照没隔离"


def test_bump_result_merges_other_keys(db_session):
    """**合并语义不变** ✓ —— 老键不能被新 patch 吃掉 ✓。"""
    run = _make_run(db_session)

    topic_run_service._bump_result(db_session, run.id, {"claim": "主张", "structures": {"a": 1}})
    topic_run_service._bump_result(db_session, run.id, {"compliance": {"a": {"ok": True}}})

    db_session.expire_all()
    saved = db_session.get(Run, run.id).result or {}
    assert saved["claim"] == "主张"
    assert saved["structures"] == {"a": 1}
    assert saved["compliance"] == {"a": {"ok": True}}
