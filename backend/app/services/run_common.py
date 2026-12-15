"""Run 层共享件（M4 规格拍板）：素材归属校验 + 快照定格。

topic / script 两个编排器共用同一套快照口径——文案/字数/指标/类型名四列定格，
节点正文只读快照（展示性元数据可 JOIN 原文）。
"""
import copy

from fastapi import HTTPException
from sqlalchemy.orm import Session as OrmSession

from app.models import Article, ArticleType, Profile, Run, Snapshot


def validate_materials(db: OrmSession, profile: Profile, article_ids: list[int]) -> dict[int, Article]:
    """素材归属校验（跨档案 → 422），返回 id→Article 映射（保留传入顺序由调用方处理）。"""
    wanted = list(dict.fromkeys(article_ids))
    owned: dict[int, Article] = {}
    if wanted:
        rows = db.query(Article).filter(Article.profile_id == profile.id, Article.id.in_(wanted)).all()
        owned = {a.id: a for a in rows}
    if len(owned) != len(set(wanted)):
        raise HTTPException(status_code=422, detail="存在不属于当前档案的素材")
    return owned


def create_snapshots(db: OrmSession, run: Run, article_ids: list[int], owned: dict[int, Article]) -> None:
    """对所选素材逐篇定格快照（§3.3：content/word_count/metrics/type_name 四列定格；
    之后节点正文只读快照）。调用方负责随后的 commit。"""
    for aid in dict.fromkeys(article_ids):
        art = owned[aid]
        t = db.get(ArticleType, art.type_id) if art.type_id else None
        db.add(
            Snapshot(
                run_id=run.id,
                article_id=art.id,
                content_copy=art.content,
                article_url=art.source_url or "",
                word_count=art.word_count,
                metrics=art.metrics or {},
                type_name=t.name if t else "",
            )
        )


def bump_run_result(db: OrmSession, run_id: int, patch: dict) -> None:
    """`run.result` 增量提交（节点每完成一步调用一次；P13 流式输出的数据源）。

    ⚠️ **必须深拷贝** ✓ —— 落库的值要是「那一刻的**快照**」✓，
    不能与调用方**后续还要改的对象**共享引用 ✓ ✗。

    **为什么**（2026-12-15 真机揪出 ✓）：不拷贝的话，`patch` 里的 dict 会被
    **就地改掉**（合规节点逐篇累积就是这样写的 ✓）→ 已落库的 `run.result`
    与新算出的值 `==` **相等**（内外层共用同一个被改过的 dict ✓）→
    **SQLAlchemy 的等值比较认为「没变」→ 不发 UPDATE** ✗ →
    **增量静默丢失** ✗（真机就丢过「第二篇稿的合规指标」✓ ✗）。
    """
    run = db.get(Run, run_id)
    run.result = {**copy.deepcopy(run.result or {}), **copy.deepcopy(patch)}
    db.commit()
