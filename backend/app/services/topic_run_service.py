"""选题 Run 编排器（规格 §2/§4）：8 节点串行、双层重试、取消、自愈、result 增量。

- 传输层重试归 gateway（≤2 网络类）；节点语义重试归本模块（≤3，retry_count 只记本层）。
- 节点边界检查 cancel_requested；取消/失败的后续节点一律 skipped。
- 快照在 start_topic_run 同步定格（content_copy/word_count/metrics/type_name），节点正文只读快照。
- lifespan 启动自愈：running → failed(service_restart)。
- result 增量提交：每节点完成即更新 run.result 对应键（P13 流式输出数据源）。
"""
import json
import logging
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from typing import Callable

from fastapi import HTTPException
from sqlalchemy.orm import Session as OrmSession, load_only

from app.core.config import settings
from app.db.session import SessionLocal
from app.llm.gateway import Gateway, LlmError, OpenAICompatGateway, extract_json_object
from app.models import (
    Article,
    ArticleType,
    NodeLog,
    Profile,
    Rejection,
    Run,
    Snapshot,
    Topic,
    User,
)
from app.schemas.profile import MixedField
from app.services import run_common
from app.services.topic_scoring import (
    compliance_blocked,
    compute_total,
    meets_admission,
    sanitize_ref_snapshots,
    validate_card_structure,
)

logger = logging.getLogger(__name__)

NODE_NAMES = [
    "read_profile",
    "deconstruct_audience",
    "collect",
    "deconstruct_viral",
    "cluster_demand",
    "generate",
    "score",
    "gate1",
]

_executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="topic-run")
_session_factory: Callable[[], OrmSession] = SessionLocal
_gateway_factory: Callable[[], Gateway] = OpenAICompatGateway
_submit: Callable[[Callable[[], None]], None] = lambda fn: _executor.submit(fn)


def bind_session_factory(factory: Callable[[], OrmSession]) -> None:
    """lifespan 注入真会话工厂；测试换内存工厂（M2 模式）。"""
    global _session_factory
    _session_factory = factory


class NodeFail(Exception):
    """不可重试的业务失败（0 竞品/0 簇/档案缺必填/结构 3 遍不过/数量不足）。"""

    def __init__(self, message: str, code: str) -> None:
        super().__init__(message)
        self.code = code


class RetryableNodeError(Exception):
    """可重试的瞬态失败（LLM 空返回/JSON 解析失败/gateway 最终失败）。

    terminal_code：重试耗尽后落库的业务错误码（默认 node_failed:<节点名>）。
    """

    def __init__(self, message: str, *, terminal_code: str | None = None) -> None:
        super().__init__(message)
        self.terminal_code = terminal_code


def reset_running_on_startup(db: OrmSession) -> int:
    """启动自愈：queued/running run → failed(service_restart)，running 节点标 failed、pending 标 skipped。

    script run 卡在生成中的 topic 一并回启动前状态（拍板⑨ 同款规则），避免永远停在 generating。
    """
    runs = db.query(Run).filter(Run.status.in_(("queued", "running"))).all()
    for run in runs:
        run.status = "failed"
        run.error_code = "service_restart"
        run.finished_at = datetime.now()
        for log in db.query(NodeLog).filter(NodeLog.run_id == run.id, NodeLog.status == "running").all():
            log.status = "failed"
            log.error = "服务重启中断"
            log.finished_at = datetime.now()
        for log in db.query(NodeLog).filter(NodeLog.run_id == run.id, NodeLog.status == "pending").all():
            log.status = "skipped"
        if run.kind == "script":
            topic_id = (run.input_snapshot or {}).get("topic_id")
            topic = db.get(Topic, topic_id) if topic_id else None
            if topic is not None and topic.status == "generating":
                topic.status = "generated" if (topic.generated_count or 0) > 0 else "adopted"
    if runs:
        db.commit()
    return len(runs)


def start_topic_run(db: OrmSession, user: User, body: dict) -> Run:
    """校验 → 建 run（queued）+ 8 条 pending node_log + 快照定格 → 提交线程池。"""
    profile = db.query(Profile).filter_by(user_id=user.id).one()
    type_row = (
        db.query(ArticleType)
        .filter(
            ArticleType.id == body["type_id"],
            ArticleType.profile_id == profile.id,
            ArticleType.status == "active",
        )
        .first()
    )
    if type_row is None:
        raise HTTPException(status_code=422, detail="类型标签不存在或已停用")

    comp_ids = list(dict.fromkeys(body["competitor_ids"]))
    account = str(body.get("account") or "").strip()
    account_comp_ids: list[int] = []
    if account:
        # 对标账号（联想）→ 该账号下的活跃竞品文章自动并入本轮投喂素材
        rows = (
            db.query(Article.id)
            .filter(
                Article.profile_id == profile.id,
                Article.origin == "competitor",
                Article.status != "archived",
                Article.account_name == account,
            )
            .order_by(Article.id)
            .all()
        )
        account_comp_ids = [int(r[0]) for r in rows]
        if not account_comp_ids:
            raise HTTPException(
                status_code=422,
                detail=f"账号「{account}」下没有可用于投喂的竞品文章（可能都已归档）",
            )
        comp_ids = list(dict.fromkeys([*comp_ids, *account_comp_ids]))
    all_ids = comp_ids
    owned = run_common.validate_materials(db, profile, all_ids)

    run = Run(
        profile_id=profile.id,
        kind="topic",
        input_snapshot={
            "profile_version": profile.profile_version,
            "competitor_ids": comp_ids,
            "account_competitor_ids": account_comp_ids,
            "avoid_published": bool(body.get("avoid_published", True)),
            "type_id": body["type_id"],
            "account": body.get("account"),
            "direction": body.get("direction"),
            "card_count": body["card_count"],
        },
        status="queued",
        result={},
    )
    db.add(run)
    db.flush()
    for seq, name in enumerate(NODE_NAMES, start=1):
        db.add(NodeLog(run_id=run.id, seq=seq, node_name=name, status="pending"))
    # 快照定格（§3.3，共享件）：此后节点正文只读快照
    run_common.create_snapshots(db, run, all_ids, owned)
    db.commit()
    run_id = run.id
    _submit(lambda: execute_run(run_id))
    return run


def execute_run(run_id: int) -> None:
    """线程体：串行跑 8 节点。节点失败/重试耗尽 → 后续 skipped、run failed。"""
    db = _session_factory()
    try:
        run = db.get(Run, run_id)
        if run is None or run.status != "queued":
            return
        run.status = "running"
        run.started_at = datetime.now()
        db.commit()

        ctx: dict = {"run_id": run_id}
        for seq, name in enumerate(NODE_NAMES, start=1):
            if _cancel_triggered(db, run_id):
                _skip_remaining(db, run_id, from_seq=seq)
                _finish_run(db, run_id, status="failed", error_code="cancelled_by_user")
                return
            impl = _IMPLS[name]
            ctx[name] = _execute_node(db, run_id, seq, name, impl, ctx)
    except NodeFail as exc:
        _fail_run(db, run_id, exc.code, exc.args[0] if exc.args else str(exc))
    except RetryableNodeError as exc:  # 兜底：理论上 _execute_node 内已转 NodeFail
        _fail_run(db, run_id, "node_failed", str(exc))
    except Exception:  # noqa: BLE001 —— 线程体兜底：任何异常转 failed
        logger.exception("run %s 执行异常", run_id)
        try:
            _fail_run(db, run_id, "node_failed", "执行异常，请重试")
        except Exception:  # noqa: BLE001
            pass
    finally:
        try:
            db.close()
        except Exception:  # noqa: BLE001
            pass


def _cancel_triggered(db: OrmSession, run_id: int) -> bool:
    run = db.get(Run, run_id)
    if run is not None:
        db.refresh(run)  # 取消标志由 API 会话写入，需绕过本会话缓存
        return bool(run.cancel_requested)
    return False


def _skip_remaining(db: OrmSession, run_id: int, from_seq: int) -> None:
    for log in (
        db.query(NodeLog)
        .filter(NodeLog.run_id == run_id, NodeLog.seq >= from_seq, NodeLog.status == "pending")
        .all()
    ):
        log.status = "skipped"
    db.commit()


def _finish_run(db: OrmSession, run_id: int, status: str, error_code: str | None = None) -> None:
    run = db.get(Run, run_id)
    if run is not None:
        run.status = status
        run.error_code = error_code
        run.finished_at = datetime.now()
        db.commit()


def _fail_run(db: OrmSession, run_id: int, code: str, message: str) -> None:
    run = db.get(Run, run_id)
    if run is None or run.status in ("success", "partial", "failed", "blocked"):
        return
    run.status = "failed"
    run.error_code = code
    run.result = {**(run.result or {}), "error": message}
    run.finished_at = datetime.now()
    db.commit()
    _skip_remaining(db, run_id, from_seq=1)  # 未跑完的 pending 全部 skipped


def _execute_node(db: OrmSession, run_id: int, seq: int, name: str, impl: Callable, ctx: dict) -> dict:
    log = db.query(NodeLog).filter(NodeLog.run_id == run_id, NodeLog.seq == seq).one()
    prev = db.query(NodeLog).filter(NodeLog.run_id == run_id, NodeLog.seq == seq - 1).first()
    log.status = "running"
    log.input_ref = prev.output_ref if prev is not None and prev.seq > 1 else None
    log.started_at = datetime.now()
    db.commit()

    attempts = 0
    last_err: Exception | None = None
    while attempts <= settings.node_max_retries:
        try:
            output = impl(db, run_id, ctx)
            log.status = "success"
            log.output_ref = _summarize(output)
            log.finished_at = datetime.now()
            db.commit()
            return output
        except RetryableNodeError as exc:
            attempts += 1
            last_err = exc
            log.retry_count = min(attempts, settings.node_max_retries)
            db.commit()
            if attempts > settings.node_max_retries:
                break
            time.sleep(min(2 ** (attempts - 1), 4))
        except NodeFail as exc:
            log.status = "failed"
            log.error = (exc.args[0] if exc.args else str(exc))[:300]
            log.finished_at = datetime.now()
            db.commit()
            _skip_remaining(db, run_id, from_seq=seq + 1)
            raise
    log.status = "failed"
    log.error = (str(last_err) or "重试耗尽")[:300]
    log.finished_at = datetime.now()
    db.commit()
    _skip_remaining(db, run_id, from_seq=seq + 1)
    code = getattr(last_err, "terminal_code", None) or f"node_failed:{name}"
    raise NodeFail(str(last_err) or "节点重试耗尽", code)


def _fail_node(code: str, message: str) -> NodeFail:
    return NodeFail(message, code)


def _summarize(output: dict) -> dict:
    """节点输出摘要（output_ref：列表截前 20 条防膨胀）。"""
    summary = {}
    for key, val in output.items():
        if isinstance(val, list):
            summary[key] = val[:20]
        else:
            summary[key] = val
    return summary


def _llm_json(db: OrmSession, run_id: int, gateway: Gateway, messages: list[dict], expect_key: str) -> dict:
    """LLM 调用 + JSON 解析（解析失败喂回重试一次）；失败抛 RetryableNodeError。

    token_usage 字符估算（Σ prompt+completion ÷4，规格 §3.1：P20 前不承诺精确）。
    """
    try:
        text = gateway.chat(messages)
    except LlmError as exc:
        raise RetryableNodeError(f"模型调用失败：{exc}") from exc
    usage_chars = sum(len(str(m.get("content", ""))) for m in messages) + len(text)
    run = db.get(Run, run_id)
    run.token_usage = (run.token_usage or 0) + usage_chars // 4
    db.commit()
    try:
        data = extract_json_object(text)
    except ValueError as exc:
        retry_msgs = [
            *messages,
            {"role": "assistant", "content": text},
            {
                "role": "user",
                "content": f"你上面的输出不是合法 JSON（解析错误：{exc}）。"
                "请修正后重新输出，只输出一个合法 JSON 对象，不要任何其它文字。",
            },
        ]
        try:
            text = gateway.chat(retry_msgs, temperature=0.1)
            data = extract_json_object(text)
        except (LlmError, ValueError) as exc2:
            raise RetryableNodeError(f"JSON 解析失败：{exc2}") from exc2
    if not isinstance(data, dict) or expect_key not in data:
        raise RetryableNodeError(f"模型输出缺少 {expect_key} 字段")
    return data


def _bump_result(db: OrmSession, run_id: int, patch: dict) -> None:
    """result 增量提交（每节点完成后调用；P13 流式输出数据源）。

    实现放在 `run_common.bump_run_result` ✓ —— **深拷贝快照**是硬要求 ✓
    （不拷贝会踩 SQLAlchemy 等值比较的坑 → 增量静默丢失 ✓ ✗）。
    """
    run_common.bump_run_result(db, run_id, patch)


# ---------------- 节点实现 ----------------


def _node_read_profile(db: OrmSession, run_id: int, ctx: dict) -> dict:
    run = db.get(Run, run_id)
    profile = db.query(Profile).filter_by(id=run.profile_id).one()
    boundary = MixedField.model_validate(profile.boundary or {"text": "", "tags": []})
    habits = MixedField.model_validate(profile.language_habits or {"text": "", "tags": []})
    missing = []
    if not str(profile.track or "").strip():
        missing.append("赛道/领域")
    if not str(profile.audience or "").strip():
        missing.append("目标人群")
    if not str(profile.positioning or "").strip():
        missing.append("账号定位与差异化")
    if not boundary.filled:
        missing.append("内容边界")
    if not habits.filled:
        missing.append("语言习惯")
    if missing:
        raise _fail_node("profile_incomplete", f"档案缺少必填项（{'、'.join(missing)}），请先补全账号档案")
    summary = {
        "track": profile.track,
        "audience": profile.audience,
        "positioning": profile.positioning,
        "boundary": profile.boundary,
        "language_habits": profile.language_habits,
        "banned_words": profile.banned_words or [],
        "sensitive_topics": profile.sensitive_topics or [],
        "values_bottomline": profile.values_bottomline,
        "speed_wpm": profile.speed_wpm,
    }
    ctx["profile_summary"] = summary
    return {"summary": summary}


def _type_name(db: OrmSession, run: Run) -> str:
    t = db.get(ArticleType, run.input_snapshot.get("type_id"))
    return t.name if t else ""


def _node_deconstruct_audience(db: OrmSession, run_id: int, ctx: dict) -> dict:
    run = db.get(Run, run_id)
    gateway = _gateway_factory()
    data = _llm_json(
        db,
        run_id,
        gateway,
        [
            {
                "role": "system",
                "content": (
                    "你是内容策略分析师。根据账号口径与赛道，输出目标人群的痛点清单。"
                    f'只输出 JSON：{{"pains": [{{"no": 1, "text": "…"}}]}}，'
                    f"共 {settings.pain_count_min}–{settings.pain_count_max} 条，每条 ≤50 字，具体可感、不泛泛而谈。"
                ),
            },
            {
                "role": "user",
                "content": (
                    f"账号口径：{json.dumps(ctx['profile_summary'], ensure_ascii=False)}\n"
                    f"类型：{_type_name(db, run)}\n"
                    f"选题方向：{run.input_snapshot.get('direction') or '未指定'}"
                ),
            },
        ],
        expect_key="pains",
    )
    raw = data["pains"] if isinstance(data["pains"], list) else []
    pains = []
    for p in raw[: settings.pain_count_max]:
        if isinstance(p, dict) and str(p.get("text", "")).strip():
            pains.append({"no": len(pains) + 1, "text": str(p["text"]).strip()[:80]})
    if not pains:
        raise RetryableNodeError("痛点清单为空")
    ctx["pains"] = pains
    return {"pains": pains}


def _node_collect(db: OrmSession, run_id: int, ctx: dict) -> dict:
    run = db.get(Run, run_id)
    comp_ids = run.input_snapshot["competitor_ids"]
    rows = []
    if comp_ids:
        snaps = (
            db.query(Snapshot)
            .filter(Snapshot.run_id == run_id, Snapshot.article_id.in_(comp_ids))
            .all()
        )
        by_article = {s.article_id: s for s in snaps}
        rows = [by_article[aid] for aid in comp_ids if aid in by_article]
    if not rows:
        raise _fail_node("collect_empty", "还没有投喂候选笔记，先去语料库录入竞品文章")
    if len(rows) < settings.competitor_low_confidence_below:
        run.low_confidence = 1
        db.commit()
    collected = []
    for s in rows:
        collected.append(
            {
                "snapshot_id": s.id,
                "title": s.article.title,
                "account": s.article.account_name,
                "metrics": s.metrics or {},
                "word_count": s.word_count,
            }
        )
    ctx["collected"] = collected
    _bump_result(db, run_id, {"collected": collected})
    return {"collected": collected}


def _node_deconstruct_viral(db: OrmSession, run_id: int, ctx: dict) -> dict:
    gateway = _gateway_factory()
    skeletons = []
    for item in ctx["collected"]:
        snap = db.get(Snapshot, item["snapshot_id"])
        data = _llm_json(
            db,
            run_id,
            gateway,
            [
                {
                    "role": "system",
                    "content": (
                        "你是爆款拆解员。对给定的口播稿原文输出爆款四层骨架，"
                        '只输出 JSON：{"hook": "…", "structure": "…", "evidence": "…", "conversion": "…"}，'
                        "每层一句 ≤60 字；识别不到的层设为 null，不要编造。"
                    ),
                },
                {"role": "user", "content": f"标题：{item['title']}\n正文：\n{snap.content_copy}"},
            ],
            expect_key="hook",
        )
        layers = {k: str(data[k]).strip()[:200] for k in ("hook", "structure", "evidence", "conversion") if data.get(k)}
        missing = [k for k in ("hook", "structure", "evidence", "conversion") if k not in layers]
        skeletons.append({"snapshot_id": item["snapshot_id"], "title": item["title"], "layers": layers, "missing": missing})
        ctx["skeletons"] = skeletons
        _bump_result(db, run_id, {"skeletons": skeletons})
    if all(not sk["layers"] for sk in skeletons):
        raise _fail_node("node_failed:deconstruct_viral", "全部竞品骨架拆解失败")
    return {"skeletons": skeletons}


def _node_cluster_demand(db: OrmSession, run_id: int, ctx: dict) -> dict:
    gateway = _gateway_factory()
    data = _llm_json(
        db,
        run_id,
        gateway,
        [
            {
                "role": "system",
                "content": (
                    "你是需求聚类分析师。把痛点与爆款骨架交叉归纳成需求簇。"
                    f'只输出 JSON：{{"clusters": [{{"name": "簇名", "rationale": "判断依据", "pain_nos": [1]}}]}}，'
                    f"共 {settings.cluster_count_min}–{settings.cluster_count_max} 个簇，rationale ≤60 字，pain_nos 引用痛点编号。"
                ),
            },
            {
                "role": "user",
                "content": (
                    f"痛点清单：{json.dumps(ctx['pains'], ensure_ascii=False)}\n"
                    f"爆款骨架摘要：{json.dumps(ctx['skeletons'], ensure_ascii=False)}"
                ),
            },
        ],
        expect_key="clusters",
    )
    raw = data["clusters"] if isinstance(data["clusters"], list) else []
    clusters = [c for c in raw[: settings.cluster_count_max] if isinstance(c, dict) and str(c.get("name", "")).strip()]
    if not clusters:
        # 0 簇可重试（规格 §4：重试后仍空 → cluster_empty）
        raise RetryableNodeError("未能归纳出需求簇，素材可能不足以支撑选题", terminal_code="cluster_empty")
    pain_no_set = {p["no"] for p in ctx["pains"]}
    for c in clusters:
        c["pain_nos"] = [n for n in (c.get("pain_nos") or []) if n in pain_no_set]
    ctx["clusters"] = clusters
    _bump_result(db, run_id, {"clusters": clusters})
    return {"clusters": clusters}


def _negative_samples(db: OrmSession, run: Run) -> list[str]:
    rows = (
        db.query(Rejection)
        .filter(Rejection.profile_id == run.profile_id, Rejection.target_kind == "topic")
        .order_by(Rejection.created_at.desc(), Rejection.id.desc())
        .limit(settings.negative_samples_max)
        .all()
    )
    return [f"已驳回主张：{r.target_summary}｜理由：{r.reason}" for r in rows]


def _node_generate(db: OrmSession, run_id: int, ctx: dict) -> dict:
    run = db.get(Run, run_id)
    gateway = _gateway_factory()
    card_count = run.input_snapshot["card_count"]
    negatives = _negative_samples(db, run)

    # 已发布避让（验收优化 2026-12-13）：开关开时自动收集「全部历史文章 + 已发布备选稿」
    # 的主题（历史取 M2 拆解 claim 层，备选稿取其来源选题主张），供 diff 维避让；关时不带。
    avoid_items: list[dict] = []
    if run.input_snapshot.get("avoid_published", True):
        published_rows = (
            db.query(Article)
            .options(load_only(Article.title, Article.origin, Article.topic_id, Article.deconstruct, Article.status))
            .filter(
                Article.profile_id == run.profile_id,
                (Article.origin == "history")
                | ((Article.origin == "generated") & (Article.status == "published")),
            )
            .order_by(Article.updated_at.desc())
            .limit(settings.avoid_published_max)
            .all()
        )
        topic_ids = [a.topic_id for a in published_rows if a.topic_id]
        claim_by_topic = {}
        if topic_ids:
            for t_id, c in db.query(Topic.id, Topic.claim).filter(Topic.id.in_(topic_ids)).all():
                claim_by_topic[t_id] = c
        for art in published_rows:
            if art.origin == "history":
                dec = art.deconstruct or {}
                prior_claim = dec.get("layers", {}).get("claim") if isinstance(dec.get("layers"), dict) else None
            else:
                prior_claim = claim_by_topic.get(art.topic_id)
            avoid_items.append({"title": art.title, "prior_claim": prior_claim})

    system = (
        "你是小红书口播选题策划。基于需求簇与账号口径，生成指定数量的选题卡。硬性要求：\n"
        "1. claim 是一句可被反驳的话（含谓语陈述），禁止「聊聊/谈谈/介绍一下」式话题名；\n"
        "2. titles 恰三条且必须是对象数组（不是字符串数组），每条形如 {\"type\": \"…\", \"text\": \"…\"}，"
        "type 字段必须精确等于「冲突」「利益」「好奇」三个字符串之一（三条各不相同，不加后缀），text 每条 ≤30 字；\n"
        "3. angle 含 others（别人怎么讲）与 mine（我怎么讲），必须体现与竞品及历史的不同；\n"
        "4. pain_refs 引用痛点编号与原文；\n"
        "5. scores 为四维自评 pain/diff/talk/hook（1–5 整数）+ reasons 逐维依据；diff 维对照历史已讲主张说明新意；\n"
        "6. risks 每条以「模型说的：」开头；\n"
        "7. ref_snapshots 列出本卡借鉴了哪些竞品骨架（0–2 条），每条形如 "
        '{"snapshot_id": 3, "borrowed_layer": "hook"}：snapshot_id 必须取自上方「竞品骨架」里的 snapshot_id，'
        "borrowed_layer 必须取该骨架 layers 里真实存在的层名（hook/structure/evidence/conversion 之一）；"
        "确实没借鉴任何骨架就写 []。\n"
        '只输出 JSON，结构严格照抄本模板：\n'
        '{"cards": [{"claim": "一句可反驳的话", "titles": [{"type": "冲突", "text": "…"}, '
        '{"type": "利益", "text": "…"}, {"type": "好奇", "text": "…"}], '
        '"angle": {"others": "别人怎么讲", "mine": "我怎么讲"}, '
        '"pain_refs": [{"no": 1, "text": "痛点原文"}], '
        '"ref_snapshots": [{"snapshot_id": 3, "borrowed_layer": "hook"}], '
        '"scores": {"pain": 4, "diff": 4, "talk": 3, "hook": 4, '
        '"reasons": {"pain": "依据", "diff": "依据", "talk": "依据", "hook": "依据"}}, '
        '"risks": [{"source": "model", "text": "模型说的：…"}]}]}'
    )
    account = str(run.input_snapshot.get("account") or "").strip()
    account_line = (
        f"本轮对标账号：{account}"
        "（该账号的竞品文章已自动投喂；选题卡必须体现与该账号内容不同的角度，不得照搬其主张）\n"
        if account
        else ""
    )
    messages = [
        {"role": "system", "content": system},
        {
            "role": "user",
            "content": (
                f"口径摘要：{json.dumps(ctx['profile_summary'], ensure_ascii=False)}\n"
                f"{account_line}"
                f"需求簇：{json.dumps(ctx['clusters'], ensure_ascii=False)}\n"
                f"竞品骨架（可引用 borrowed_layer）：{json.dumps(ctx['skeletons'], ensure_ascii=False)}\n"
                f"已发布内容主题（必须避让）：{json.dumps(avoid_items, ensure_ascii=False)}\n"
                f"负样本（必须避开这些主张与理由）：{json.dumps(negatives, ensure_ascii=False)}\n"
                f"本轮需输出 {card_count} 张卡"
            ),
        },
    ]

    pain_nos = [p["no"] for p in ctx["pains"]]
    rounds = 0
    final_cards: list[dict] = []
    last_error = ""
    while rounds < settings.generate_max_rounds:
        rounds += 1
        data = _llm_json(db, run_id, gateway, messages, expect_key="cards")
        cards = data["cards"] if isinstance(data["cards"], list) else []
        # 批量级清单第 7 条：超上限截断到前 N 张并计 warning，不整遍作废
        if len(cards) > settings.topic_cards_max:
            ctx["truncated"] = True
            cards = cards[: settings.topic_cards_max]
        invalid = None
        for idx, card in enumerate(cards, start=1):
            invalid = validate_card_structure(card, pain_nos, idx)
            if invalid is not None:
                break
        if invalid is None:
            # 逐卡清单 1–6 全过即收批；批量级第 7 条（数量）交给 D3 判定
            final_cards = cards
            break
        last_error = invalid or f"合格卡数不足（本轮 {len(cards)} 张）"
        _bump_result(db, run_id, {"drafts_progress": {"round": rounds, "produced": len(cards), "note": last_error}})
        messages = [
            *messages,
            {"role": "assistant", "content": json.dumps(data, ensure_ascii=False)},
            {
                "role": "user",
                "content": f"上一轮输出不合格：{last_error}。注意 titles 必须是三个对象构成的数组，"
                "每个对象形如 {\"type\": \"冲突\", \"text\": \"…\"}，type 精确取「冲突」「利益」「好奇」。"
                f"请修正后重新输出全部 {card_count} 张卡，只输出 JSON。",
            },
        ]
    ctx["retry_rounds"] = rounds
    if not final_cards:
        raise _fail_node(
            "structure_3rounds",
            f"{settings.generate_max_rounds} 轮生成均不合格（{last_error}），本轮一张都不落库；建议补充素材或完善档案",
        )
    # 竞品骨架引用清洗：只保留「骨架真实存在 + 该骨架确有此层」的引用（模型可能幻觉 snapshot_id/层名）
    for card in final_cards:
        card["ref_snapshots"] = sanitize_ref_snapshots(card.get("ref_snapshots"), ctx.get("skeletons") or [])

    # 批量级第 7 条 + D3：合格卡 N < 6 → too_few_cards，一张不落（含 blocked）
    if len(final_cards) < settings.topic_cards_fail_below:
        raise _fail_node("too_few_cards", f"合格卡仅 {len(final_cards)} 张（<{settings.topic_cards_fail_below}），整轮失败不落库")
    _bump_result(
        db,
        run_id,
        {"drafts_progress": {"round": rounds, "produced": len(final_cards)}, "retry_rounds": rounds},
    )
    ctx["final_cards"] = final_cards
    ctx["qualified_cards"] = len(final_cards)
    return {"produced": len(final_cards), "rounds": rounds}


def _node_score(db: OrmSession, run_id: int, ctx: dict) -> dict:
    """纯规则节点（评审二轮定死）：校验→闸门→重算→落库，单事务全落或全不落。

    result.admitted 不在此写（评审收口：只由 adopt/adopt-all 端点维护）。
    """
    run = db.get(Run, run_id)
    profile = db.query(Profile).filter_by(id=run.profile_id).one()
    banned = profile.banned_words or []
    sensitive = profile.sensitive_topics or []
    final_cards = ctx["final_cards"]

    # 第 1 层防御复跑（应恒过）
    pain_nos = [p["no"] for p in ctx["pains"]]
    for idx, card in enumerate(final_cards, start=1):
        invalid = validate_card_structure(card, pain_nos, idx)
        if invalid is not None:
            raise NodeFail(f"score 阶段结构校验失败（不应发生）：{invalid}", "node_failed:score")

    discarded = 0
    try:
        for idx, card in enumerate(final_cards, start=1):
            scores = card["scores"]
            total = compute_total(scores)  # 系统重算，不收模型总分
            hit, sys_reason = compliance_blocked(card, banned, sensitive)
            status = "blocked" if hit else ("candidate" if meets_admission(total, scores["diff"]) else None)
            if status is None:
                discarded += 1
                continue
            risks = [
                {"source": "model", "text": str(r["text"]).strip()}
                for r in card.get("risks", [])
                if isinstance(r, dict) and str(r.get("text", "")).strip()
            ]
            if hit:
                risks.append({"source": "system", "text": sys_reason})
            db.add(
                Topic(
                    profile_id=run.profile_id,
                    run_id=run_id,
                    type_id=run.input_snapshot.get("type_id"),
                    seq=idx,
                    claim=str(card["claim"]).strip()[:200],
                    titles=card["titles"],
                    angle=card["angle"],
                    pain_refs=card["pain_refs"],
                    ref_snapshots=card.get("ref_snapshots") or [],
                    scores={
                        "pain": scores["pain"],
                        "diff": scores["diff"],
                        "talk": scores["talk"],
                        "hook": scores["hook"],
                        "reasons": scores["reasons"],
                        "total": total,
                    },
                    risks=risks,
                    status=status,
                    blocked_reason=sys_reason if hit else None,
                )
            )
        db.commit()  # 单事务：全落或全不落
    except NodeFail:
        raise
    except Exception:
        db.rollback()
        raise NodeFail("落库失败", "node_failed:score")

    stored = (
        db.query(Topic)
        .filter(Topic.run_id == run_id, Topic.status.in_(("candidate", "blocked")))
        .all()
    )
    # D3：total_cards 可合法小于 6（低分丢弃是正常路径），终态只看合格卡 N
    total_stored = len(stored)
    blocked_ids = [t.id for t in stored if t.status == "blocked"]
    qualified = ctx["qualified_cards"]
    terminal = "success" if qualified >= settings.topic_cards_min else "partial"
    _bump_result(
        db,
        run_id,
        {
            "total_cards": total_stored,
            "qualified_cards": qualified,
            "blocked_ids": blocked_ids,
            "discarded_low_score": discarded,
        },
    )
    _finish_run(db, run_id, status=terminal)
    ctx["terminal"] = terminal
    return {
        "total_cards": total_stored,
        "blocked": len(blocked_ids),
        "discarded_low_score": discarded,
        "terminal": terminal,
    }


def _node_gate1(db: OrmSession, run_id: int, ctx: dict) -> dict:
    """停在关卡等裁决：卡已落库，本节点仅记 success（规格拍板①）。"""
    return {"gate": "awaiting_user", "terminal": ctx.get("terminal")}


_IMPLS: dict[str, Callable] = {
    "read_profile": _node_read_profile,
    "deconstruct_audience": _node_deconstruct_audience,
    "collect": _node_collect,
    "deconstruct_viral": _node_deconstruct_viral,
    "cluster_demand": _node_cluster_demand,
    "generate": _node_generate,
    "score": _node_score,
    "gate1": _node_gate1,
}
