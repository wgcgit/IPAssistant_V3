"""杂项数据面：对标账号联想（P12）与待采集清单（P06 按钮解禁）。"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import distinct, func
from sqlalchemy.orm import Session as OrmSession

from app.core.config import settings
from app.core.deps import require_password_changed
from app.db.session import get_db
from app.models import Article, ArticleType, Profile, Run, User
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
