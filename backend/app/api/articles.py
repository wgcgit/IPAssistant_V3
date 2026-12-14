"""文章路由（P04–P07 数据面）：历史/竞品 CRUD + 归档 + 手动重拆解。

「来源不可改」的实现：PUT 用 ArticleUpdateIn（不含 origin 字段），但模型对未知
字段是 extra=ignore——所以路由先原始 body 判一次 origin 是否为显式异值。
"""
from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from pydantic import ValidationError
from sqlalchemy.orm import Session as OrmSession

from app.core.deps import require_password_changed
from app.db.session import get_db
from app.models import Article, ArticleVersion, Profile, PromptCard, Run, Snapshot, User
from app.schemas.article import (
    ArticleCreateIn,
    ArticleListItem,
    ArticleListOut,
    ArticleOut,
    ArticleRefsOut,
    ArticleUpdateIn,
    DeconstructPostOut,
    RevisionIn,
    RevisionOut,
    SnapshotOut,
)
from app.services import article_service, deconstruct_service

router = APIRouter(prefix="/api/articles", tags=["articles"])


def _profile_id(db: OrmSession, user: User) -> int:
    profile = db.query(Profile).filter_by(user_id=user.id).first()
    if profile is None:
        raise HTTPException(status_code=404, detail="档案不存在")
    return profile.id


def _usage_items(db: OrmSession, article_id: int) -> list[dict]:
    """快照反查被引用列表（规格 §6：M3 起真数据；跳转目标 P20 未做 → 纯展示）。"""
    rows = (
        db.query(Snapshot, Run)
        .join(Run, Snapshot.run_id == Run.id)
        .filter(Snapshot.article_id == article_id)
        .order_by(Snapshot.id.desc())
        .all()
    )
    kind_label = {"topic": "选题", "script": "写稿"}
    return [
        {
            "run_id": run.id,
            "kind": run.kind,
            "label": f"被 Run#R{run.id} 的{kind_label.get(run.kind, '')}引用",
            "captured_at": snap.captured_at.isoformat(timespec="seconds"),
        }
        for snap, run in rows
    ]


def _version_block(db: OrmSession, art: Article) -> dict | None:
    """origin=generated 的当前版本全量块（M4 规格拍板⑯：含 hits 与提词卡）。"""
    if art.origin != "generated" or not art.current_version_id:
        return None
    v = db.get(ArticleVersion, art.current_version_id)
    if v is None:
        return None
    card = db.query(PromptCard).filter(PromptCard.article_version_id == v.id).first()
    return {
        "version_no": v.version_no,
        "content": v.content,
        "paragraphs": v.paragraphs or [],
        "indicator": v.indicator or {},
        "structure_type": v.structure_type,
        "structure_reason": v.structure_reason,
        "timing_ok": bool(v.timing_ok),
        "prompt_card": [row for row in (card.segments or []) if isinstance(row, dict)] if card else [],
    }


def _to_out(art: Article, db: OrmSession) -> ArticleOut:
    usage = _usage_items(db, art.id)
    return ArticleOut(
        id=art.id,
        origin=art.origin,
        type_id=art.type_id,
        type_name=art.type.name if art.type else None,
        title=art.title,
        content=art.content,
        source_url=art.source_url,
        account_name=art.account_name,
        metrics=art.metrics or {},
        published_date=art.published_date,
        word_count=art.word_count,
        est_duration_sec=art.est_duration_sec,
        deconstruct=art.deconstruct,
        deconstruct_status=art.deconstruct_status,
        deconstruct_queued=bool(art.deconstruct_queued),
        deconstruct_error=art.deconstruct_error,
        status=art.status,
        published_at=art.published_at.isoformat(timespec="seconds") if art.published_at else None,
        usage={"items": usage},
        version=_version_block(db, art),
        script_no=art.script_no,
        created_at=art.created_at.isoformat(timespec="seconds"),
        updated_at=art.updated_at.isoformat(timespec="seconds"),
    )


def _to_list_item(art: Article, db: OrmSession) -> ArticleListItem:
    deconstruct = art.deconstruct or {}
    missing: list[str] = deconstruct.get("missing", []) if art.origin == "competitor" else []
    usage_count = db.query(Snapshot).filter(Snapshot.article_id == art.id).count()
    item = ArticleListItem(
        id=art.id,
        origin=art.origin,
        type_id=art.type_id,
        type_name=art.type.name if art.type else None,
        title=art.title,
        published_date=art.published_date,
        word_count=art.word_count,
        est_duration_sec=art.est_duration_sec,
        usage_count=usage_count,
        status=art.status,
        account_name=art.account_name,
        source_url=art.source_url,
        metrics=art.metrics or {},
        deconstruct_missing=missing,
        low_confidence=bool(missing),
    )
    if art.origin == "generated":
        item.display_no = f"S-{(art.script_no or 0):03d}"
        item.topic_id = art.topic_id
        if art.current_version_id:
            v = db.get(ArticleVersion, art.current_version_id)
            if v is not None:
                item.version_no = v.version_no
    return item


@router.get("")
def list_articles(
    origin: str = Query(...),
    type_id: int | None = Query(default=None),
    account: str | None = Query(default=None),
    q: str | None = Query(default=None),
    sort: str = Query(default="date"),
    include_archived: int = Query(default=0),
    status_filter: str = Query(default=""),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    user: User = Depends(require_password_changed),
    db: OrmSession = Depends(get_db),
) -> ArticleListOut:
    if origin not in ("history", "competitor", "generated"):
        raise HTTPException(status_code=422, detail="origin 只能是 history、competitor 或 generated")
    if sort not in ("date", "words"):
        raise HTTPException(status_code=422, detail="sort 只能是 date 或 words")
    if status_filter and status_filter not in ("all", "active", "archived"):
        raise HTTPException(status_code=422, detail="status_filter 只能是 all、active 或 archived")
    items, total = article_service.list_articles(
        db,
        user,
        origin=origin,
        type_id=type_id,
        account=account,
        q=q,
        sort=sort,
        include_archived=bool(include_archived),
        status_filter=status_filter,
        page=page,
        page_size=page_size,
    )
    return ArticleListOut(
        items=[_to_list_item(a, db) for a in items],
        total=total,
        page=page,
        page_size=page_size,
    )


@router.post("", response_model=ArticleOut, status_code=201)
def create_article(
    body: ArticleCreateIn,
    user: User = Depends(require_password_changed),
    db: OrmSession = Depends(get_db),
) -> ArticleOut:
    return _to_out(article_service.create_article(db, user, body), db)


@router.get("/{article_id}", response_model=ArticleOut)
def get_article(
    article_id: int,
    user: User = Depends(require_password_changed),
    db: OrmSession = Depends(get_db),
) -> ArticleOut:
    return _to_out(article_service.article_detail(db, user, article_id), db)


@router.put("/{article_id}", response_model=ArticleOut)
def put_article(
    article_id: int,
    body_raw: Any = Body(...),
    user: User = Depends(require_password_changed),
    db: OrmSession = Depends(get_db),
) -> ArticleOut:
    # 来源不可改：显式传 origin 且异值 → 422（extra=ignore 会吞字段，先看原文）
    if isinstance(body_raw, dict):
        sent_origin = body_raw.get("origin")
        existing = article_service.article_detail(db, user, article_id)
        if sent_origin is not None and sent_origin != existing.origin:
            raise HTTPException(status_code=422, detail="文章来源不可修改")
    try:
        body = ArticleUpdateIn.model_validate(body_raw)
    except ValidationError as exc:
        # 手动解析时把 pydantic 错误转成统一的 422 中文 detail
        first = exc.errors()[0]
        raise HTTPException(status_code=422, detail=str(first.get("msg", "参数不合法")))
    return _to_out(article_service.update_article(db, user, article_id, body), db)


@router.delete("/{article_id}")
def delete_article(
    article_id: int,
    user: User = Depends(require_password_changed),
    db: OrmSession = Depends(get_db),
) -> dict:
    article_service.delete_article(db, user, article_id)
    return {"ok": True}


@router.patch("/{article_id}", response_model=ArticleOut)
def patch_article_status(
    article_id: int,
    body: dict,
    user: User = Depends(require_password_changed),
    db: OrmSession = Depends(get_db),
) -> ArticleOut:
    # 先做归属 404（不泄露存在性），再校验字段
    art = article_service.article_detail(db, user, article_id)
    status = body.get("status")
    if not isinstance(status, str):
        raise HTTPException(status_code=422, detail="缺少 status 字段")
    return _to_out(article_service.patch_status(db, user, article_id, status), db)


@router.post("/{article_id}/deconstruct", response_model=DeconstructPostOut, status_code=202)
def reanalyze(
    article_id: int,
    user: User = Depends(require_password_changed),
    db: OrmSession = Depends(get_db),
) -> DeconstructPostOut:
    art = article_service.article_detail(db, user, article_id)  # 顺带 404 校验
    result = deconstruct_service.schedule(art.id)
    if result == "already_queued":
        raise HTTPException(status_code=409, detail="已在队列中，请稍候")
    return DeconstructPostOut(status="running", queued=result == "queued")


# ---------------- M5 备选库与发布回流 ----------------


@router.post("/{article_id}/revisions", response_model=RevisionOut)
def revise_article(
    article_id: int,
    body: RevisionIn,
    user: User = Depends(require_password_changed),
    db: OrmSession = Depends(get_db),
) -> RevisionOut:
    version = article_service.revise_article(db, user, article_id, body.title, body.content)
    return RevisionOut(
        version_no=version.version_no,
        word_count=version.word_count,
        est_duration_sec=version.est_duration_sec,
        indicator=version.indicator or {},
    )


@router.post("/{article_id}/publish")
def publish_article(
    article_id: int,
    user: User = Depends(require_password_changed),
    db: OrmSession = Depends(get_db),
) -> dict:
    art = article_service.publish_article(db, user, article_id)
    return {"id": art.id, "status": art.status}


@router.get("/{article_id}/refs", response_model=ArticleRefsOut)
def article_refs(
    article_id: int,
    user: User = Depends(require_password_changed),
    db: OrmSession = Depends(get_db),
) -> ArticleRefsOut:
    return ArticleRefsOut(items=article_service.article_refs(db, user, article_id))
