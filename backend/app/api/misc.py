"""杂项数据面：对标账号联想（P12）与待采集清单（P06 按钮解禁）。"""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import distinct, func
from sqlalchemy.orm import Session as OrmSession

from app.core.config import settings
from app.core.deps import require_password_changed
from app.db.session import get_db
from app.models import Article, ArticleType, Profile, Run, Topic, User
from app.schemas.run import CollectionWishlistOut

router = APIRouter(prefix="/api", tags=["misc"])


@router.get("/accounts")
def list_accounts(
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> dict:
    profile = db.query(Profile).filter_by(user_id=user.id).first()
    if profile is None:
        raise HTTPException(status_code=404, detail="档案不存在")
    rows = (
        db.query(distinct(Article.account_name))
        .filter(
            Article.profile_id == profile.id,
            Article.origin == "competitor",
            Article.account_name != "",
        )
        .order_by(Article.account_name)
        .all()
    )
    return {"items": [r[0] for r in rows]}


@router.get("/collection-wishlist", response_model=CollectionWishlistOut)
def collection_wishlist(
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> CollectionWishlistOut:
    """拼装规则（规格 §5 评审收口）：shortfall=竞品缺口；关键词=赛道+类型名+最近一次方向；
    缺失字段=竞品逐篇统计缺互动数据/缺发布时间的篇数。"""
    profile = db.query(Profile).filter_by(user_id=user.id).first()
    if profile is None:
        raise HTTPException(status_code=404, detail="档案不存在")

    comp_count = (
        db.query(func.count(Article.id))
        .filter(Article.profile_id == profile.id, Article.origin == "competitor")
        .scalar()
    )
    shortfall = max(0, settings.competitor_low_confidence_below - int(comp_count or 0))

    keywords: list[str] = []
    if str(profile.track or "").strip():
        keywords.append(profile.track.strip())
    type_names = (
        db.query(ArticleType.name)
        .filter(ArticleType.profile_id == profile.id, ArticleType.status == "active")
        .all()
    )
    keywords.extend(name for (name,) in type_names if name)
    last_run = (
        db.query(Run)
        .filter(Run.profile_id == profile.id, Run.kind == "topic")
        .order_by(Run.id.desc())
        .first()
    )
    if last_run is not None:
        direction = str((last_run.input_snapshot or {}).get("direction") or "").strip()
        if direction:
            keywords.append(direction)

    missing_metrics = 0
    missing_publish_date = 0
    competitors = (
        db.query(Article)
        .filter(Article.profile_id == profile.id, Article.origin == "competitor")
        .all()
    )
    for art in competitors:
        metrics = art.metrics or {}
        if not any(metrics.get(k) for k in ("likes", "collects", "comments")):
            missing_metrics += 1
        if art.published_date is None:
            missing_publish_date += 1

    return CollectionWishlistOut(
        shortfall=shortfall,
        suggested_keywords=keywords,
        suggested_accounts=[
            row[0]
            for row in (
                db.query(distinct(Article.account_name))
                .filter(
                    Article.profile_id == profile.id,
                    Article.origin == "competitor",
                    Article.account_name != "",
                )
                .order_by(Article.account_name)
                .all()
            )
        ],
        missing_fields={
            "missing_metrics": missing_metrics,
            "missing_publish_date": missing_publish_date,
        },
    )


class SummaryOut(BaseModel):
    """P00 工作台首页聚合（规格 §6.1）：三待办卡 + 语料体检 + 摘要条，一次拉全。"""

    account: str
    track: str
    speed_wpm: int
    profile_updated_at: str | None
    pending_topic_cards: int
    pending_topic_run_id: int | None
    pending_drafts: int
    pending_draft_run_id: int | None
    low_confidence_runs: int
    corpus: dict


@router.get("/summary", response_model=SummaryOut)
def summary(
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> SummaryOut:
    """四类计数（topic/article/run/article_types）一律按 profile_id 过滤（规格拍板②④）。"""
    profile = db.query(Profile).filter_by(user_id=user.id).first()
    if profile is None:
        raise HTTPException(status_code=404, detail="档案不存在")
    pid = profile.id

    def _count(model, *filters) -> int:
        return int(db.query(func.count(model.id)).filter(model.profile_id == pid, *filters).scalar() or 0)

    # 待办三卡（拍板②）：candidate 卡 / draft 稿 / 低置信终态 run
    pending_topic_cards = _count(Topic, Topic.status == "candidate")
    pending_drafts = _count(Article, Article.origin == "generated", Article.status == "draft")
    low_confidence_runs = _count(Run, Run.low_confidence == 1, Run.status.in_(("success", "partial")))

    # 定位 id（拍板③）：有待选题/待采纳稿的最新 run；无则 None
    topic_run_id = (
        db.query(Topic.run_id)
        .filter(Topic.profile_id == pid, Topic.status == "candidate")
        .order_by(Topic.run_id.desc())
        .first()
    )
    draft_run_id = (
        db.query(Article.run_id)
        .filter(
            Article.profile_id == pid,
            Article.origin == "generated",
            Article.status == "draft",
            Article.run_id.isnot(None),
        )
        .order_by(Article.run_id.desc())
        .first()
    )

    corpus = {
        "competitor": _count(Article, Article.origin == "competitor", Article.status == "active"),
        "history": _count(Article, Article.origin == "history"),
        "types": int(
            db.query(func.count(ArticleType.id))
            .filter(ArticleType.profile_id == pid, ArticleType.status == "active")
            .scalar()
            or 0
        ),
        "unpublished_backup": _count(Article, Article.origin == "generated", Article.status == "adopted"),
    }

    return SummaryOut(
        account=user.username,
        track=profile.track or "",
        speed_wpm=profile.speed_wpm,
        profile_updated_at=profile.updated_at.isoformat(timespec="seconds"),
        pending_topic_cards=pending_topic_cards,
        pending_topic_run_id=topic_run_id[0] if topic_run_id else None,
        pending_drafts=pending_drafts,
        pending_draft_run_id=draft_run_id[0] if draft_run_id else None,
        low_confidence_runs=low_confidence_runs,
        corpus=corpus,
    )
