"""类型标签路由（P03 数据面）。"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session as OrmSession

from app.core.deps import require_password_changed
from app.db.session import get_db
from app.models import Article, ArticleType, Profile, User
from app.schemas.article_type import TypeIn, TypeOut, TypePatchIn

router = APIRouter(prefix="/api/types", tags=["article-types"])


def _profile_id(db: OrmSession, user: User) -> int:
    profile = db.query(Profile).filter_by(user_id=user.id).first()
    if profile is None:
        raise HTTPException(status_code=404, detail="档案不存在")
    return profile.id


def _own_type(db: OrmSession, profile_id: int, type_id: int) -> ArticleType:
    t = (
        db.query(ArticleType)
        .filter(ArticleType.id == type_id, ArticleType.profile_id == profile_id)
        .first()
    )
    if t is None:
        raise HTTPException(status_code=404, detail="类型标签不存在")
    return t


def _usage_count(db: OrmSession, profile_id: int, type_id: int) -> int:
    # 含已归档竞品——归档不改引用关系（规格 §5 usage_count 口径）
    return (
        db.query(Article)
        .filter(Article.profile_id == profile_id, Article.type_id == type_id)
        .count()
    )


def _to_out(db: OrmSession, t: ArticleType, profile_id: int) -> TypeOut:
    return TypeOut(
        id=t.id,
        name=t.name,
        remark=t.remark,
        status=t.status,
        usage_count=_usage_count(db, profile_id, t.id),
    )


@router.get("", response_model=list[TypeOut])
def list_types(
    status: str | None = None,
    user: User = Depends(require_password_changed),
    db: OrmSession = Depends(get_db),
) -> list[TypeOut]:
    profile_id = _profile_id(db, user)
    query = db.query(ArticleType).filter(ArticleType.profile_id == profile_id)
    if status is not None:
        if status not in ("active", "inactive"):
            raise HTTPException(status_code=422, detail="status 只能是 active 或 inactive")
        query = query.filter(ArticleType.status == status)
    rows = query.order_by(ArticleType.id).all()
    return [_to_out(db, t, profile_id) for t in rows]


@router.post("", response_model=TypeOut, status_code=201)
def create_type(
    body: TypeIn,
    user: User = Depends(require_password_changed),
    db: OrmSession = Depends(get_db),
) -> TypeOut:
    profile_id = _profile_id(db, user)
    dup = (
        db.query(ArticleType)
        .filter(ArticleType.profile_id == profile_id, ArticleType.name == body.name)
        .first()
    )
    if dup is not None:
        raise HTTPException(status_code=409, detail="同名类型标签已存在")
    t = ArticleType(profile_id=profile_id, name=body.name, remark=body.remark)
    db.add(t)
    db.commit()
    return _to_out(db, t, profile_id)


@router.patch("/{type_id}", response_model=TypeOut)
def patch_type(
    type_id: int,
    body: TypePatchIn,
    user: User = Depends(require_password_changed),
    db: OrmSession = Depends(get_db),
) -> TypeOut:
    profile_id = _profile_id(db, user)
    t = _own_type(db, profile_id, type_id)
    if body.name is not None and body.name != t.name:
        dup = (
            db.query(ArticleType)
            .filter(ArticleType.profile_id == profile_id, ArticleType.name == body.name)
            .first()
        )
        if dup is not None:
            raise HTTPException(status_code=409, detail="同名类型标签已存在")
        t.name = body.name
    if body.remark is not None:
        t.remark = body.remark
    if body.status is not None:
        t.status = body.status
    db.commit()
    return _to_out(db, t, profile_id)


@router.delete("/{type_id}")
def delete_type(
    type_id: int,
    user: User = Depends(require_password_changed),
    db: OrmSession = Depends(get_db),
) -> dict:
    profile_id = _profile_id(db, user)
    t = _own_type(db, profile_id, type_id)
    used = _usage_count(db, profile_id, type_id)
    if used > 0:
        raise HTTPException(
            status_code=400, detail=f"该类型已被 {used} 篇文章使用，请先解绑或停用"
        )
    # 冗余保险：FK 是 SET NULL，但服务层显式置空，SQLite 关闭 FK 时行为也一致
    db.query(Article).filter(
        Article.profile_id == profile_id, Article.type_id == type_id
    ).update({"type_id": None})
    db.delete(t)
    db.commit()
    return {"ok": True}
