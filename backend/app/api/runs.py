"""选题 Run 路由（P12 启动 / P13 轮询与取消 / P14 裁决数据面）。"""
import copy

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session as OrmSession

from app.core.config import settings
from app.core.deps import require_password_changed
from app.db.session import get_db
from app.models import NodeLog, Profile, Run, Topic, User
from app.schemas.run import (
    AdoptAllOut,
    NodeLogItem,
    RunDetailOut,
    RunListItem,
    RunListOut,
    RunStartIn,
    RunStartOut,
    RunTopicsOut,
    TopicCardOut,
)
from app.services.topic_run_service import NODE_NAMES, start_topic_run

router = APIRouter(prefix="/api/runs", tags=["runs"])

_TERMINAL = ("success", "partial", "blocked", "failed")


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


def _fmt(dt) -> str | None:
    return dt.isoformat(timespec="seconds") if dt else None


@router.post("", response_model=RunStartOut, status_code=202)
def start_run(
    body: RunStartIn,
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> RunStartOut:
    if not (settings.topic_cards_min <= body.card_count <= settings.topic_cards_max):
        raise HTTPException(
            status_code=422,
            detail=f"卡数须在 {settings.topic_cards_min}–{settings.topic_cards_max} 之间",
        )
    run = start_topic_run(
        db,
        user,
        {
            "competitor_ids": body.competitor_ids,
            "avoid_published": body.avoid_published,
            "type_id": body.type_id,
            "account": body.account,
            "direction": body.direction,
            "card_count": body.card_count,
        },
    )
    return RunStartOut(id=run.id, status=run.status)


@router.get("", response_model=RunListOut)
def list_runs(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> RunListOut:
    profile = db.query(Profile).filter_by(user_id=user.id).first()
    if profile is None:
        raise HTTPException(status_code=404, detail="档案不存在")
    q = db.query(Run).filter(Run.profile_id == profile.id).order_by(Run.id.desc())
    total = q.count()
    rows = q.offset((page - 1) * page_size).limit(page_size).all()
    # 按页批量取 node_log（拍板⑩：列表行节点方块 + progress 分母按 kind 区分 8/6）
    logs = (
        db.query(NodeLog)
        .filter(NodeLog.run_id.in_([r.id for r in rows]))
        .order_by(NodeLog.run_id, NodeLog.seq)
        .all()
        if rows
        else []
    )
    logs_by_run: dict[int, list[NodeLog]] = {}
    for log in logs:
        logs_by_run.setdefault(log.run_id, []).append(log)
    items = []
    for run in rows:
        run_logs = logs_by_run.get(run.id, [])
        done = sum(1 for log in run_logs if log.status in ("success", "failed", "blocked", "skipped"))
        total_nodes = 6 if run.kind == "script" else len(NODE_NAMES)
        items.append(
            RunListItem(
                id=run.id,
                kind=run.kind,
                status=run.status,
                low_confidence=bool(run.low_confidence),
                error_code=run.error_code,
                started_at=_fmt(run.started_at),
                finished_at=_fmt(run.finished_at),
                token_usage=run.token_usage or 0,
                progress={"done": done, "total": total_nodes},
                node_statuses=[log.status for log in run_logs],
            )
        )
    return RunListOut(items=items, total=total, page=page, page_size=page_size)


@router.get("/{run_id}", response_model=RunDetailOut)
def get_run(
    run_id: int,
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> RunDetailOut:
    run = _own_run(db, user, run_id)
    logs = db.query(NodeLog).filter(NodeLog.run_id == run_id).order_by(NodeLog.seq).all()
    nodes = []
    for log in logs:
        duration_ms = None
        if log.started_at and log.finished_at:
            duration_ms = int((log.finished_at - log.started_at).total_seconds() * 1000)
        nodes.append(
            NodeLogItem(
                seq=log.seq,
                node_name=log.node_name,
                status=log.status,
                retry_count=log.retry_count or 0,
                error=log.error,
                started_at=_fmt(log.started_at),
                finished_at=_fmt(log.finished_at),
                duration_ms=duration_ms,
            )
        )
    return RunDetailOut(
        id=run.id,
        kind=run.kind,
        status=run.status,
        low_confidence=bool(run.low_confidence),
        error_code=run.error_code,
        result=run.result or {},
        token_usage=run.token_usage or 0,
        started_at=_fmt(run.started_at),
        finished_at=_fmt(run.finished_at),
        nodes=nodes,
    )


@router.post("/{run_id}/cancel", status_code=202)
def cancel_run(
    run_id: int,
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> dict:
    run = _own_run(db, user, run_id)
    if run.status in _TERMINAL:
        raise HTTPException(status_code=409, detail="运行已结束，无法取消")
    run.cancel_requested = 1
    db.commit()
    return {"id": run.id, "status": run.status}


@router.post("/{run_id}/rerun", response_model=RunStartOut, status_code=202)
def rerun_run(
    run_id: int,
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> RunStartOut:
    """复用输入快照重跑（M5 拍板⑨）：老 run 的 input_snapshot 原样发新 run，校验全新跑一遍。"""
    run = _own_run(db, user, run_id)
    snap = run.input_snapshot or {}
    if run.kind == "topic":
        from app.services.topic_run_service import start_topic_run

        new_run = start_topic_run(
            db,
            user,
            {
                "competitor_ids": snap.get("competitor_ids") or [],
                "avoid_published": bool(snap.get("avoid_published", True)),
                "type_id": snap.get("type_id"),
                "account": snap.get("account") or "",
                "direction": snap.get("direction") or "",
                "card_count": snap.get("card_count") or 10,
            },
        )
        return RunStartOut(id=new_run.id, status=new_run.status)
    if run.kind == "script":
        from app.services.script_run_service import start_script_run

        new_run = start_script_run(
            db,
            user,
            {
                "topic_id": snap.get("topic_id"),
                "duration_sec": snap.get("duration_sec"),
                "structure_mode": snap.get("structure_mode"),
                "structure_type": snap.get("structure_type"),
                "refs_assimilation": snap.get("refs_assimilation") or [],
                "refs_contrast": snap.get("refs_contrast") or [],
                "extra_brief": snap.get("extra_brief") or "",
                "claim": snap.get("claim"),
                "force_model_claim": bool(snap.get("force_model_claim")),
            },
        )
        return RunStartOut(id=new_run.id, status=new_run.status)
    raise HTTPException(status_code=422, detail="未知运行类型，无法重跑")


@router.get("/{run_id}/topics", response_model=RunTopicsOut)
def run_topics(
    run_id: int,
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> RunTopicsOut:
    run = _own_run(db, user, run_id)
    rows = (
        db.query(Topic)
        .filter(Topic.run_id == run.id, Topic.status.in_(("candidate", "blocked")))
        .order_by(Topic.seq)
        .all()
    )
    items = [_topic_card(t) for t in rows]
    total_cards = (run.result or {}).get("total_cards", len(items))
    return RunTopicsOut(items=items, total_cards=int(total_cards))


@router.post("/{run_id}/adopt-all", response_model=AdoptAllOut)
def adopt_all(
    run_id: int,
    db: OrmSession = Depends(get_db),
    user: User = Depends(require_password_changed),
) -> AdoptAllOut:
    run = _own_run(db, user, run_id)
    candidates = (
        db.query(Topic)
        .filter(Topic.run_id == run.id, Topic.status == "candidate")
        .all()
    )
    if not candidates:
        raise HTTPException(status_code=409, detail="没有待采纳的选题卡")
    for t in candidates:
        t.status = "adopted"
    # ⚠️ **深拷贝** ✓ —— 落库的值要是快照 ✓，不能与 run.result 里的嵌套 dict 共享引用 ✓
    # （共享了会踩 SQLAlchemy 等值比较的坑 → 增量静默丢失 ✓ ✗）
    result = copy.deepcopy(run.result or {})
    result["admitted"] = int(result.get("admitted", 0)) + len(candidates)
    run.result = result
    db.commit()
    return AdoptAllOut(adopted=len(candidates))


def _topic_card(t: Topic) -> TopicCardOut:
    return TopicCardOut(
        id=t.id,
        display_no=f"T-{t.id:03d}",
        run_id=t.run_id,
        type_id=t.type_id,
        seq=t.seq,
        claim=t.claim,
        titles=t.titles or [],
        angle=t.angle or {},
        pain_refs=t.pain_refs or [],
        ref_snapshots=t.ref_snapshots or [],
        scores=t.scores or {},
        risks=t.risks or [],
        status=t.status,
        blocked_reason=t.blocked_reason,
    )
