"""档案路由：GET / PUT（守卫：会话 + 已改密）。

PUT 为全量语义（规格评审修正），必填口径=PRD §4.2 区块 A 全部 7 项；
内容有变才递增 profile_version（内部留痕，不出现在响应——验收 §7-19）。
"""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session as OrmSession

from app.core.deps import require_password_changed
from app.db.session import get_db
from app.models import Profile, User
from app.schemas.profile import ProfileIn, ProfileOut

router = APIRouter(prefix="/api/profile", tags=["profile"])

_MIXED_EMPTY = {"text": "", "tags": []}


def _orm_to_out(profile: Profile) -> ProfileOut:
    return ProfileOut(
        track=profile.track,
        audience=profile.audience,
        positioning=profile.positioning,
        boundary=profile.boundary or _MIXED_EMPTY,
        language_habits=profile.language_habits or _MIXED_EMPTY,
        banned_words=profile.banned_words or [],
        values_bottomline=profile.values_bottomline,
        sensitive_topics=profile.sensitive_topics or [],
        speed_wpm=profile.speed_wpm,
        max_sentence_len=profile.max_sentence_len,
        series_hooks=profile.series_hooks,
    )


@router.get("", response_model=ProfileOut)
def get_profile(
    user: User = Depends(require_password_changed),
    db: OrmSession = Depends(get_db),
) -> ProfileOut:
    profile = db.query(Profile).filter_by(user_id=user.id).first()
    if profile is None:  # 理论不可达（注册即建档案）；防御性兜底
        profile = Profile(user_id=user.id, audience="", positioning="", boundary=_MIXED_EMPTY,
                          language_habits=_MIXED_EMPTY, banned_words=[], sensitive_topics=[])
        db.add(profile)
        db.commit()
    return _orm_to_out(profile)


@router.put("", response_model=ProfileOut)
def put_profile(
    body: ProfileIn,
    user: User = Depends(require_password_changed),
    db: OrmSession = Depends(get_db),
) -> ProfileOut:
    profile = db.query(Profile).filter_by(user_id=user.id).first()
    if profile is None:
        profile = Profile(user_id=user.id, **{})
        db.add(profile)

    new_values = dict(
        track=body.track.strip(),
        audience=body.audience,
        positioning=body.positioning,
        boundary=body.boundary.model_dump(),
        language_habits=body.language_habits.model_dump(),
        banned_words=body.banned_words,
        values_bottomline=body.values_bottomline,
        sensitive_topics=body.sensitive_topics,
        speed_wpm=body.speed_wpm,
        max_sentence_len=body.max_sentence_len,
        series_hooks=body.series_hooks,
    )
    changed = any(
        getattr(profile, field) != value for field, value in new_values.items()
    )
    for field, value in new_values.items():
        setattr(profile, field, value)
    if changed:
        profile.profile_version += 1  # 仅内部留痕
    db.commit()
    return _orm_to_out(profile)
