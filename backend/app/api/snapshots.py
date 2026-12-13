"""快照路由（P18 快照页数据面）：只读单条详情，本档案隔离。"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session as OrmSession

from app.core.deps import require_password_changed
from app.db.session import get_db
from app.models import Article, User
from app.schemas.article import SnapshotOut
from app.services import article_service

router = APIRouter(prefix="/api/snapshots", tags=["snapshots"])


@router.get("/{snapshot_id}", response_model=SnapshotOut)
def get_snapshot(
    snapshot_id: int,
    user: User = Depends(require_password_changed),
    db: OrmSession = Depends(get_db),
) -> SnapshotOut:
    snap = article_service.snapshot_detail(db, user, snapshot_id)  # 非本档案 404
    src = db.get(Article, snap.article_id)
    return SnapshotOut(
        id=snap.id,
        article_id=snap.article_id,
        title=src.title if src is not None else "（素材已删）",
        content_copy=snap.content_copy or "",
        word_count=snap.word_count or 0,
        source_url=(src.source_url if src is not None else "") or "",
        run_id=snap.run_id,
        created_at=snap.captured_at.isoformat(timespec="seconds"),
    )
