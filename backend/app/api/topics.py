"""备选选题库路由（P14 单卡裁决 / P08 库列表 / P09 详情）。

驳回 = 物理删 topic 行 + rejection 归档（规格 §3.4/拍板②）；非 candidate 一律 409
（评审收口：防物理删已采纳/被拦的库内选题）。
"""
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session as OrmSession

from app.core.deps import require_password_changed
from app.db.session import get_db
from app.models import Profile, Rejection, Run, Topic, User
from app.schemas.topic import TopicDetailOut, TopicListItem, TopicListOut

router = APIRouter(prefix="/api/topics", tags=["topics"])

_LIBRARY_STATUSES = ("adopted", "generating", "generated")


class RejectIn(BaseModel):
    reason: str = Field(min_length=1, max_length=500)


def _own_topic(db: OrmSession, user: User, topic_id: int) -> Topic:
    topic = (
        db.query(Topic)
        .join(Profile, Topic.profile_id == Profile.id)
        .filter(Topic.id == topic_id, Profile.user_id == user.id)
        .first()
    )
    if topic is None:
        raise HTTPException(status_code=404, detail="选题不存在")
    return topic


def _bump_admitted(db: OrmSession, topic: Topic, n: int = 1) -> None:
    run = db.get(Run, topic.run_id)
    if run is not None:
        result = dict(run.result or {})
        result["admitted"] = int(result.get("admitted", 0)) + n
        run.result = result


@router.post("/{topic_id}/adopt")
def adopt_topic(
    topic_id: int,
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> dict:
    topic = _own_topic(db, user, topic_id)
    if topic.status != "candidate":
        raise HTTPException(status_code=409, detail="该选题不在待裁决状态")
    topic.status = "adopted"
    _bump_admitted(db, topic)
    db.commit()
    return {"id": topic.id, "status": topic.status}


@router.post("/{topic_id}/reject")
def reject_topic(
    topic_id: int,
    body: RejectIn,
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> dict:
    topic = _own_topic(db, user, topic_id)
    if topic.status != "candidate":
        raise HTTPException(status_code=409, detail="仅待裁决的选题可以驳回")
    reason = body.reason.strip()
    if len(reason) < 10:
        # 路由层校验（而非 pydantic）：保证 422 detail 是干净的中文串（规格 §5）
        raise HTTPException(status_code=422, detail="驳回理由至少 10 字")
    rejection = Rejection(
        profile_id=topic.profile_id,
        target_kind="topic",
        target_id=topic.id,
        target_summary=topic.claim[:200],
        reason=reason,
        run_id=topic.run_id,
    )
    db.add(rejection)
    db.delete(topic)
    db.commit()
    return {"rejected": True}


@router.get("", response_model=TopicListOut)
def list_topics(
    type_id: int | None = None,
    status: str = Query("all"),
    generated: int | None = Query(None, ge=0, le=1),
    status_filter: str = Query("active"),
    q: str = Query(""),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> TopicListOut:
    profile = db.query(Profile).filter_by(user_id=user.id).first()
    if profile is None:
        raise HTTPException(status_code=404, detail="档案不存在")
    query = db.query(Topic).filter(
        Topic.profile_id == profile.id, Topic.status.in_(_LIBRARY_STATUSES)
    )
    if status != "all":
        if status not in _LIBRARY_STATUSES:
            raise HTTPException(status_code=422, detail="status 取值非法")
        query = query.filter(Topic.status == status)
    # 归档状态筛选：active(默认，藏起已归档)/archived/all —— 与竞品文章库同口径
    if status_filter not in ("all", "active", "archived"):
        raise HTTPException(status_code=422, detail="status_filter 只能是 all、active 或 archived")
    if status_filter == "archived":
        query = query.filter(Topic.archived == 1)
    elif status_filter == "active":
        query = query.filter(Topic.archived == 0)
    # 「未生成/已生成」按**采纳稿数**（generated_count）筛，不能拿生命周期 status 顶替：
    # status=generated 只说明「写稿跑过」，未必有稿被采纳（count 仍是 0）——
    # 拿 status 筛会把「已生成 0 篇」的选题从「未生成」里筛掉（页面与列口径打架）。
    if generated == 0:
        query = query.filter(Topic.generated_count == 0)
    elif generated == 1:
        query = query.filter(Topic.generated_count > 0)
    if type_id is not None:
        query = query.filter(Topic.type_id == type_id)
    if q.strip():
        query = query.filter(Topic.claim.like(f"%{q.strip()}%"))
    total = query.count()
    rows = query.order_by(Topic.id.desc()).offset((page - 1) * page_size).limit(page_size).all()
    items = [_list_item(t) for t in rows]
    return TopicListOut(items=items, total=total, page=page, page_size=page_size)


@router.post("/{topic_id}/archive")
def archive_topic(
    topic_id: int,
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> dict:
    """归档（软删除）：从默认列表收起来，可在「已归档」里恢复；不影响已产出的稿件。"""
    topic = _own_topic(db, user, topic_id)
    if topic.status not in _LIBRARY_STATUSES:
        raise HTTPException(status_code=404, detail="该选题不在备选库中")
    if topic.status == "generating":
        raise HTTPException(status_code=409, detail="该选题正在写稿中，不能归档")
    if not topic.archived:
        topic.archived = 1
        topic.archived_at = datetime.now()
        db.commit()
    return {"id": topic.id, "archived": True}


@router.post("/{topic_id}/restore")
def restore_topic(
    topic_id: int,
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> dict:
    topic = _own_topic(db, user, topic_id)
    if topic.status not in _LIBRARY_STATUSES:
        raise HTTPException(status_code=404, detail="该选题不在备选库中")
    if topic.archived:
        topic.archived = 0
        topic.archived_at = None
        db.commit()
    return {"id": topic.id, "archived": False}


@router.get("/{topic_id}", response_model=TopicDetailOut)
def get_topic(
    topic_id: int,
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> TopicDetailOut:
    topic = _own_topic(db, user, topic_id)
    if topic.status not in _LIBRARY_STATUSES:
        raise HTTPException(status_code=404, detail="该选题不在备选库中")
    type_name = topic.type.name if topic.type else None
    # M5 拍板⑬：已生成稿件列表真数据（adopted/published；draft 是裁决现场态不出）
    from app.models import Article, ArticleVersion

    gen_rows = (
        db.query(Article)
        .filter(
            Article.topic_id == topic.id,
            Article.origin == "generated",
            Article.status.in_(("adopted", "published")),
        )
        .order_by(Article.script_no.asc(), Article.id.asc())
        .all()
    )
    gen_articles = []
    for art in gen_rows:
        ver = db.get(ArticleVersion, art.current_version_id) if art.current_version_id else None
        gen_articles.append(
            {
                "id": art.id,
                "display_no": f"S-{(art.script_no or 0):03d}",
                "version_no": ver.version_no if ver is not None else 1,
                "word_count": art.word_count or 0,
                "est_duration_sec": art.est_duration_sec or 0,
                "status": art.status,
                "updated_at": art.updated_at.isoformat(timespec="seconds"),
            }
        )
    return TopicDetailOut(
        id=topic.id,
        display_no=f"T-{topic.id:03d}",
        run_id=topic.run_id,
        type_id=topic.type_id,
        type_name=type_name,
        seq=topic.seq,
        claim=topic.claim,
        titles=topic.titles or [],
        angle=topic.angle or {},
        pain_refs=topic.pain_refs or [],
        ref_snapshots=topic.ref_snapshots or [],
        scores=topic.scores or {},
        risks=topic.risks or [],
        status=topic.status,
        generated_count=topic.generated_count or 0,
        last_generated_at=topic.last_generated_at.isoformat(timespec="seconds") if topic.last_generated_at else None,
        generated_articles=gen_articles,
        archived=bool(topic.archived),
        created_at=topic.created_at.isoformat(timespec="seconds"),
    )


def _list_item(t: Topic) -> TopicListItem:
    return TopicListItem(
        id=t.id,
        display_no=f"T-{t.id:03d}",
        claim=t.claim,
        type_id=t.type_id,
        type_name=t.type.name if t.type else None,
        scores=t.scores or {},
        generated_count=t.generated_count or 0,
        last_generated_at=t.last_generated_at.isoformat(timespec="seconds") if t.last_generated_at else None,
        status=t.status,
        archived=bool(t.archived),
    )
