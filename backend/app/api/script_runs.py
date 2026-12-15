"""写稿 Run 路由（P15 启动 / P16 claim 二选一 / P17 本轮稿件）+ 稿件采纳与驳回。

- claim-choice 仅在等待期有效（result.claim_candidates 存在且未 chosen）→ 否则 409。
- 采纳/驳回只对 origin=generated 且 status=draft 的稿件开放（非 draft 409）。
"""
import copy
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session as OrmSession

from app.core.deps import require_password_changed
from app.db.session import get_db
from app.models import Article, ArticleVersion, PromptCard, Profile, Rejection, Run, Topic, User
from app.schemas.script import (
    ClaimChoiceIn,
    PromptCardRow,
    RunArticlesOut,
    ScriptArticleItem,
    ScriptRunStartIn,
    ScriptRunStartOut,
)
from app.services.script_run_service import start_script_run

router = APIRouter(tags=["script"])


def _own_run(db: OrmSession, user: User, run_id: int) -> Run:
    run = (
        db.query(Run)
        .join(Profile, Run.profile_id == Profile.id)
        .filter(Run.id == run_id, Profile.user_id == user.id)
        .first()
    )
    if run is None:
        raise HTTPException(status_code=404, detail="运行不存在")
    return run


def _own_article(db: OrmSession, user: User, article_id: int) -> Article:
    art = (
        db.query(Article)
        .join(Profile, Article.profile_id == Profile.id)
        .filter(Article.id == article_id, Profile.user_id == user.id)
        .first()
    )
    if art is None:
        raise HTTPException(status_code=404, detail="文章不存在")
    return art


@router.post("/api/script-runs", response_model=ScriptRunStartOut, status_code=202)
def start_run(
    body: ScriptRunStartIn,
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> ScriptRunStartOut:
    run = start_script_run(
        db,
        user,
        {
            "topic_id": body.topic_id,
            "duration_sec": body.duration_sec,
            "structure_mode": body.structure_mode,
            "structure_type": body.structure_type,
            "refs_assimilation": body.refs_assimilation,
            "refs_contrast": body.refs_contrast,
            "extra_brief": body.extra_brief,
            "claim": body.claim,
            "force_model_claim": body.force_model_claim,
        },
    )
    return ScriptRunStartOut(id=run.id, status=run.status)


@router.post("/api/runs/{run_id}/claim-choice")
def claim_choice(
    run_id: int,
    body: ClaimChoiceIn,
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> dict:
    run = _own_run(db, user, run_id)
    result = run.result or {}
    candidates = result.get("claim_candidates")
    if not candidates or result.get("claim_chosen") or run.status != "running":
        raise HTTPException(status_code=409, detail="该运行不在主张二选一等待期")
    chosen = body.claim.strip()
    if chosen not in candidates:
        raise HTTPException(status_code=422, detail="只能选择模型给出的候选主张之一")
    # ⚠️ **深拷贝** ✓ —— 快照语义 ✓（见 run_common.bump_run_result 的说明 ✓）
    run.result = {**copy.deepcopy(result), "claim_chosen": chosen}
    db.commit()
    return {"id": run.id, "claim_chosen": chosen}


@router.get("/api/runs/{run_id}/articles", response_model=RunArticlesOut)
def run_articles(
    run_id: int,
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> RunArticlesOut:
    run = _own_run(db, user, run_id)
    result = run.result or {}
    ids = [v for v in (result.get("articles") or {}).values() if v]
    rows = db.query(Article).filter(Article.id.in_(ids)).all() if ids else []
    items = [_script_item(db, art) for art in rows]
    return RunArticlesOut(claim=result.get("claim"), items=items)


class AdoptOut(BaseModel):
    id: int
    status: str


class RejectBody(BaseModel):
    reason: str = Field(min_length=1, max_length=500)


@router.post("/api/articles/{article_id}/adopt", response_model=AdoptOut)
def adopt_article(
    article_id: int,
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> AdoptOut:
    art = _own_article(db, user, article_id)
    if art.origin != "generated" or art.status != "draft":
        raise HTTPException(status_code=409, detail="仅本轮生成的待裁决稿件可采纳")
    art.status = "adopted"
    if art.topic_id:
        topic = db.get(Topic, art.topic_id)
        if topic is not None:
            # 计数只由 adopt 端点维护（拍板⑨，与 M3 admitted 同口径）
            topic.generated_count = (topic.generated_count or 0) + 1
            topic.last_generated_at = datetime.now()
            topic.status = "generated"
    db.commit()
    return AdoptOut(id=art.id, status=art.status)


@router.post("/api/articles/{article_id}/reject")
def reject_article(
    article_id: int,
    body: RejectBody,
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> dict:
    art = _own_article(db, user, article_id)
    if art.origin != "generated" or art.status != "draft":
        raise HTTPException(status_code=409, detail="仅本轮生成的待裁决稿件可驳回")
    reason = body.reason.strip()
    if len(reason) < 10:
        # 路由层校验：保证 422 detail 是干净中文串（与 M3 reject 同口径）
        raise HTTPException(status_code=422, detail="驳回理由至少 10 字")
    db.add(
        Rejection(
            profile_id=art.profile_id,
            target_kind="script",
            target_id=art.id,
            target_summary=art.title[:200],
            reason=reason,
            run_id=None,  # article 无 run 列；负样本注入只按 profile+kind 取，无需 run_id
        )
    )
    db.delete(art)  # version/prompt_card 随 FK CASCADE 删除
    db.commit()
    return {"rejected": True}


def _script_item(db: OrmSession, art: Article) -> ScriptArticleItem:
    version: ArticleVersion | None = (
        db.get(ArticleVersion, art.current_version_id) if art.current_version_id else None
    )
    card_rows: list[PromptCardRow] = []
    indicator: dict = {}
    paragraphs: list = []
    version_no = 1
    structure_type = ""
    structure_reason = None
    timing_ok = True
    if version is not None:
        indicator = version.indicator or {}
        paragraphs = version.paragraphs or []
        version_no = version.version_no
        structure_type = version.structure_type
        structure_reason = version.structure_reason
        timing_ok = bool(version.timing_ok)
        card = (
            db.query(PromptCard).filter(PromptCard.article_version_id == version.id).first()
        )
        if card is not None:
            card_rows = [
                PromptCardRow(**row)
                for row in (card.segments or [])
                if isinstance(row, dict)
            ]
    return ScriptArticleItem(
        id=art.id,
        display_no=f"S-{(art.script_no or 0):03d}",
        version_no=version_no,
        title=art.title,
        structure_type=structure_type,
        structure_reason=structure_reason,
        paragraphs=paragraphs,
        indicator=indicator,
        timing_ok=timing_ok,
        prompt_card=card_rows,
        status=art.status,
        word_count=art.word_count or 0,
        est_duration_sec=art.est_duration_sec or 0,
    )
