"""文章服务：CRUD/列表/归档 + 字数时长口径（text_metrics）+ 拆解调度挂钩。"""
from datetime import datetime

from fastapi import HTTPException
from sqlalchemy.orm import Session as OrmSession, joinedload

from app.models import Article, ArticleType, Profile, User
from app.schemas.article import ArticleCreateIn, ArticleUpdateIn
from app.services import deconstruct_service
from app.services.text_metrics import count_words, est_duration_sec


def _own_article(db: OrmSession, user: User, article_id: int) -> Article:
    """按当前用户档案隔离取文章；跨档案/不存在一律 404（不泄露存在性）。"""
    profile_id = _profile_id(db, user)
    art = (
        db.query(Article)
        .options(joinedload(Article.type))
        .filter(Article.id == article_id, Article.profile_id == profile_id)
        .first()
    )
    if art is None:
        raise HTTPException(status_code=404, detail="文章不存在")
    return art


def _profile_id(db: OrmSession, user: User) -> int:
    profile = db.query(Profile).filter_by(user_id=user.id).first()
    if profile is None:  # 理论不可达（M1 注册即建档案）
        raise HTTPException(status_code=404, detail="档案不存在")
    return profile.id


def _apply_metrics(art: Article, db: OrmSession) -> None:
    """服务端算字数与时长（不信前端）；语速取当前档案。"""
    profile = db.query(Profile).filter_by(id=art.profile_id).first()
    speed = profile.speed_wpm if profile else 260
    art.word_count = count_words(art.content)
    art.est_duration_sec = est_duration_sec(art.word_count, speed)


def create_article(db: OrmSession, user: User, body: ArticleCreateIn) -> Article:
    profile_id = _profile_id(db, user)
    if body.type_id is not None:
        _ensure_own_type(db, profile_id, body.type_id)
    art = Article(
        profile_id=profile_id,
        origin=body.origin,
        type_id=body.type_id,
        title=body.title,
        content=body.content,
        source_url=body.source_url.strip(),
        account_name=body.account_name.strip(),
        metrics=body.metrics,
        published_date=body.published_date,
        status="published" if body.origin == "history" else "active",
    )
    db.add(art)
    db.flush()
    _apply_metrics(art, db)
    db.commit()
    deconstruct_service.schedule(art.id)  # 创建后自动拆解（规格 §4.2）
    db.refresh(art)  # 拆解状态可能已被 worker 更新（同步测试=done；生产=running）
    return art


def update_article(db: OrmSession, user: User, article_id: int, body: ArticleUpdateIn) -> Article:
    art = _own_article(db, user, article_id)
    if body.type_id is not None:
        _ensure_own_type(db, art.profile_id, body.type_id)
    art.type_id = body.type_id
    art.title = body.title
    art.content = body.content
    art.source_url = body.source_url.strip()
    art.account_name = body.account_name.strip()
    art.metrics = body.metrics
    art.published_date = body.published_date
    _apply_metrics(art, db)
    db.commit()
    deconstruct_service.schedule(art.id)  # 保存副作用：重拆解（running 时合并）
    db.refresh(art)
    return art


def delete_article(db: OrmSession, user: User, article_id: int) -> None:
    art = _own_article(db, user, article_id)
    # 被快照引用的文章禁物理删（快照不可变的溯源链；SQLite 不强制 RESTRICT，服务层兜底）
    from app.models import Snapshot

    ref_count = db.query(Snapshot).filter(Snapshot.article_id == article_id).count()
    if ref_count > 0:
        raise HTTPException(
            status_code=400,
            detail=f"该文章已被 {ref_count} 次运行引用为快照，为保证溯源不可删除；可先编辑或（竞品）归档",
        )
    db.delete(art)
    db.commit()


def patch_status(db: OrmSession, user: User, article_id: int, status: str) -> Article:
    art = _own_article(db, user, article_id)
    if art.origin != "competitor":
        raise HTTPException(status_code=422, detail="仅竞品文章支持归档/恢复")
    if status not in ("active", "archived"):
        raise HTTPException(status_code=422, detail="状态只能是 active 或 archived")
    art.status = status
    db.commit()
    return art


def list_articles(
    db: OrmSession,
    user: User,
    origin: str,
    type_id: int | None = None,
    account: str | None = None,
    q: str | None = None,
    sort: str = "date",
    include_archived: bool = False,
    page: int = 1,
    page_size: int = 20,
):
    profile_id = _profile_id(db, user)
    query = (
        db.query(Article)
        .options(joinedload(Article.type))
        .filter(Article.profile_id == profile_id, Article.origin == origin)
    )
    if type_id is not None:
        query = query.filter(Article.type_id == type_id)
    if account:
        query = query.filter(Article.account_name == account)
    if q:
        query = query.filter(Article.title.like(f"%{q}%"))
    if origin in ("competitor", "generated") and not include_archived:
        # 竞品/备选稿：归档默认不出现在列表（备选稿列表 M4 P15 起用，M5 备选库细化）
        query = query.filter(Article.status != "archived")

    if sort == "words":
        query = query.order_by(Article.word_count.desc(), Article.id.desc())
    else:
        # 默认发布日期倒序；NULL 日期排最后（规格 §3.4）
        query = query.order_by(
            Article.published_date.is_(None).asc(),
            Article.published_date.desc(),
            Article.id.desc(),
        )

    total = query.count()
    items = query.offset((page - 1) * page_size).limit(page_size).all()
    return items, total


def article_detail(db: OrmSession, user: User, article_id: int) -> Article:
    return _own_article(db, user, article_id)


def _ensure_own_type(db: OrmSession, profile_id: int, type_id: int) -> None:
    ok = (
        db.query(ArticleType)
        .filter(ArticleType.id == type_id, ArticleType.profile_id == profile_id)
        .first()
    )
    if ok is None:
        raise HTTPException(status_code=422, detail="类型标签不存在")


def touch_published_at(db: OrmSession, article_id: int) -> None:  # M5 回流用占位
    art = db.get(Article, article_id)
    if art is not None:
        art.published_at = datetime.now()
        db.commit()
