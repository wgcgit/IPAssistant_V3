"""写稿 Run 编排器（规格 §2/§4）：6 节点串行、A/B 双稿、claim 等待恢复、终态联动 topic。

- 与 topic_run_service 同构：ThreadPoolExecutor(2) + 可注入点；双层重试归属一致。
- node_log 每节点一行（seq 1–6），A/B 双份摘要并排进 output_ref（拍板②）。
- claim 四优先级（拍板⑮）：默认继承 topic.claim 0 次调用；④ opt-in 才问模型，
  两候选 → blocked + Event 分片等待（可取消/可唤醒/可超时）→ 从 structure 续跑。
- 一切指标系统本地算（D4）：模型返回的数值字段一律丢弃。
"""
import json
import logging
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from typing import Callable

from fastapi import HTTPException
from sqlalchemy.orm import Session as OrmSession

from app.core.config import settings
from app.db.session import SessionLocal
from app.llm.gateway import Gateway, LlmError, OpenAICompatGateway, extract_json_object
from app.models import (
    Article,
    ArticleVersion,
    NodeLog,
    Profile,
    PromptCard,
    Rejection,
    Run,
    Snapshot,
    Topic,
    User,
)
from app.services import run_common
from app.services.script_metrics import (
    deviation,
    est_duration_sec,
    formal_word_hits,
    reuse_rate,
    sentence_overrun_rate,
)
from app.services.script_templates import SEGMENT_LABELS, segments_for, skeleton_card_rows
from app.services.text_metrics import count_words

logger = logging.getLogger(__name__)

NODE_NAMES = ["claim", "structure", "colloquial", "timing", "compliance", "package"]
ESSAY_KEYS = ("a", "b")

_executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="script-run")
_session_factory: Callable[[], OrmSession] = SessionLocal
_gateway_factory: Callable[[], Gateway] = OpenAICompatGateway
_submit: Callable[[Callable[[], None]], None] = lambda fn: _executor.submit(fn)


def bind_session_factory(factory: Callable[[], OrmSession]) -> None:
    global _session_factory
    _session_factory = factory


class NodeFail(Exception):
    """不可重试的业务失败（改写仍不过/等待超时/用户取消等）。"""

    def __init__(self, message: str, code: str) -> None:
        super().__init__(message)
        self.code = code


class RetryableNodeError(Exception):
    """可重试的瞬态失败（LLM 空返回/JSON 解析失败/gateway 最终失败/结构撞车）。"""

    def __init__(self, message: str, *, terminal_code: str | None = None) -> None:
        super().__init__(message)
        self.terminal_code = terminal_code


def start_script_run(db: OrmSession, user: User, body: dict) -> Run:
    """校验 → 建 run（queued）+ 6 条 pending node_log + 快照定格 + topic→generating。"""
    profile = db.query(Profile).filter_by(user_id=user.id).one()
    topic = (
        db.query(Topic)
        .filter(
            Topic.id == body["topic_id"],
            Topic.profile_id == profile.id,
            Topic.status.in_(("adopted", "generating", "generated")),
        )
        .first()
    )
    if topic is None:
        raise HTTPException(status_code=422, detail="选题不在备选库中（候选/被拦卡不可写稿）")

    duration = body["duration_sec"]
    if not (settings.script_duration_min <= duration <= settings.script_duration_max):
        raise HTTPException(
            status_code=422,
            detail=f"目标时长须在 {settings.script_duration_min}–{settings.script_duration_max} 秒",
        )
    mode = body["structure_mode"]
    if mode not in ("user", "random"):
        raise HTTPException(status_code=422, detail="structure_mode 只能是 user 或 random")
    structure_type = body.get("structure_type")
    if mode == "user":
        if structure_type not in settings.script_structure_types:
            raise HTTPException(status_code=422, detail="structure_type 不在八结构枚举内")
    else:
        structure_type = None

    ref_ids = list(dict.fromkeys(body.get("refs_assimilation") or []))
    comp_ids = list(dict.fromkeys(body.get("refs_contrast") or []))
    all_ids = ref_ids + comp_ids
    owned = run_common.validate_materials(db, profile, all_ids)

    # claim 取源（拍板⑮）：用户改写 ① > 继承 topic.claim ②；④ opt-in 才问模型
    force_model_claim = bool(body.get("force_model_claim"))
    claim = (body.get("claim") or topic.claim or "").strip() or None

    extra_brief = str(body.get("extra_brief") or "").strip()
    if len(extra_brief) > 100:
        raise HTTPException(status_code=422, detail="补充口径最多 100 字")

    run = Run(
        profile_id=profile.id,
        kind="script",
        input_snapshot={
            "profile_version": profile.profile_version,
            "topic_id": topic.id,
            "claim": None if force_model_claim else claim,
            "force_model_claim": force_model_claim,
            "duration_sec": duration,
            "structure_mode": mode,
            "structure_type": structure_type,
            "refs_assimilation": ref_ids,
            "refs_contrast": comp_ids,
            "extra_brief": extra_brief,
        },
        status="queued",
        result={},
    )
    db.add(run)
    db.flush()
    for seq, name in enumerate(NODE_NAMES, start=1):
        db.add(NodeLog(run_id=run.id, seq=seq, node_name=name, status="pending"))
    run_common.create_snapshots(db, run, all_ids, owned)
    if not all_ids:  # 拍板⑫：素材双空 → 低置信但照跑（prompt 只挂档案）
        run.low_confidence = 1
    topic.status = "generating"  # 拍板⑨：启动即进入生成中
    db.commit()
    run_id = run.id
    _submit(lambda: execute_script_run(run_id))
    return run


def execute_script_run(run_id: int) -> None:
    """线程体：串行跑 6 节点；终态由 package 节点内落（success/partial/blocked）。"""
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
                _revert_topic(db, run_id)
                return
            impl = _IMPLS[name]
            ctx[name] = _execute_node(db, run_id, seq, name, impl, ctx)
    except NodeFail as exc:
        _fail_run(db, run_id, exc.code, exc.args[0] if exc.args else str(exc))
        _revert_topic(db, run_id)
    except RetryableNodeError as exc:  # 兜底：理论上 _execute_node 内已转 NodeFail
        _fail_run(db, run_id, "node_failed", str(exc))
        _revert_topic(db, run_id)
    except Exception:  # noqa: BLE001 —— 线程体兜底
        logger.exception("script run %s 执行异常", run_id)
        try:
            _fail_run(db, run_id, "node_failed", "执行异常，请重试")
            _revert_topic(db, run_id)
        except Exception:  # noqa: BLE001
            pass
    finally:
        try:
            db.close()
        except Exception:  # noqa: BLE001
            pass


def _revert_topic(db: OrmSession, run_id: int) -> None:
    """失败回退：topic 回启动前状态（拍板⑨：generated_count>0 → generated，否则 adopted）。"""
    run = db.get(Run, run_id)
    if run is None or run.kind != "script":
        return
    topic = db.get(Topic, run.input_snapshot.get("topic_id"))
    if topic is not None and topic.status == "generating":
        topic.status = "generated" if (topic.generated_count or 0) > 0 else "adopted"
        db.commit()


def _cancel_triggered(db: OrmSession, run_id: int) -> bool:
    run = db.get(Run, run_id)
    if run is not None:
        db.refresh(run)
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
    _skip_remaining(db, run_id, from_seq=1)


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


def _summarize(output: dict) -> dict:
    summary = {}
    for key, val in output.items():
        if isinstance(val, list):
            summary[key] = val[:20]
        else:
            summary[key] = val
    return summary


def _llm_json(db: OrmSession, run_id: int, gateway: Gateway, messages: list[dict], expect_key: str) -> dict:
    """LLM 调用 + JSON 解析（解析失败喂回重试一次）；失败抛 RetryableNodeError。"""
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
    """result 增量提交（每节点完成后调用）。

    实现放在 `run_common.bump_run_result` ✓ —— **深拷贝快照**是硬要求 ✓
    （不拷贝会踩 SQLAlchemy 等值比较的坑 → 增量静默丢失 ✓ ✗
    —— 真机就丢过「第二篇稿的合规指标」✓ ✗）。
    """
    run_common.bump_run_result(db, run_id, patch)


# ---------------- 节点实现 ----------------


def _node_claim(db: OrmSession, run_id: int, ctx: dict) -> dict:
    """claim 四优先级（拍板⑮）：①② 直接采纳；④ opt-in 问模型，两候选 → 等待裁决。"""
    run = db.get(Run, run_id)
    snap = run.input_snapshot or {}
    preset = str(snap.get("claim") or "").strip()
    if preset and not snap.get("force_model_claim"):
        _bump_result(db, run_id, {"claim": preset})
        return {"claim": preset, "source": "inherited"}

    gateway = _gateway_factory()
    topic = db.get(Topic, snap.get("topic_id"))
    data = _llm_json(
        db,
        run_id,
        gateway,
        [
            {
                "role": "system",
                "content": (
                    "你是选题主张策划。基于选题与账号口径，重新立一句可被反驳的主张。"
                    "只允许输出一个主张；如果你认为存在两个同样好的并列主张，也不要都给，挑一个更强的。"
                    '只输出 JSON：{"claim": "一句可被反驳的话"}，≤200 字。'
                ),
            },
            {
                "role": "user",
                "content": (
                    f"选题原主张：{topic.claim if topic else ''}\n"
                    f"标题方向：{json.dumps(topic.titles, ensure_ascii=False) if topic else '[]'}\n"
                    f"补充口径：{snap.get('extra_brief') or '无'}"
                ),
            },
        ],
        expect_key="claim",
    )
    claim = str(data["claim"] or "").strip()[:200]
    if not claim:
        raise RetryableNodeError("主张为空")
    candidates = data.get("candidates")
    if isinstance(candidates, list) and len([c for c in candidates if str(c).strip()]) >= 2:
        # 模型硬给了并列主张（PRD §4.7）→ blocked + 等待人工二选一
        cands = [str(c).strip()[:200] for c in candidates if str(c).strip()][:2]
        return _wait_for_claim_choice(db, run_id, ctx, cands)
    _bump_result(db, run_id, {"claim": claim})
    return {"claim": claim, "source": "model"}


def _wait_for_claim_choice(db: OrmSession, run_id: int, ctx: dict, candidates: list[str]) -> dict:
    """blocked + Event 式分片等待（拍板①）；取消/选择/超时三出口。"""
    log = db.query(NodeLog).filter(NodeLog.run_id == run_id, NodeLog.seq == 1).one()
    log.status = "blocked"
    db.commit()
    _bump_result(db, run_id, {"claim_candidates": candidates})
    waited = 0.0
    while waited < settings.claim_wait_seconds:
        db.expire_all()  # API 会话写入 claim_chosen/cancel 需回库重读
        run = db.get(Run, run_id)
        if run is not None and run.cancel_requested:
            raise NodeFail("用户取消了本轮运行", "cancelled_by_user")
        chosen = str((run.result or {}).get("claim_chosen") or "").strip() if run else ""
        if chosen:
            _bump_result(db, run_id, {"claim": chosen})
            return {"claim": chosen, "source": "user_choice"}
        time.sleep(2.0)
        waited += 2.0
    raise NodeFail("等待主张二选一超时，可回输入页重开", "claim_ambiguous_timeout")


def _profile_and_refs(db: OrmSession, run: Run) -> tuple[Profile, list[dict], list[dict], list[str]]:
    profile = db.query(Profile).filter_by(id=run.profile_id).one()
    snap = run.input_snapshot or {}
    assim, contrast = [], []
    for key, store in (("refs_assimilation", assim), ("refs_contrast", contrast)):
        for aid in snap.get(key) or []:
            snap_row = (
                db.query(Snapshot).filter(Snapshot.run_id == run.id, Snapshot.article_id == aid).first()
            )
            art = db.get(Article, aid) if snap_row is not None else None
            if art is None or snap_row is None:
                continue
            dec = art.deconstruct or {}
            layers = dec.get("layers", {}) if isinstance(dec.get("layers"), dict) else {}
            sentences = _sentences_of(snap_row.content_copy)
            store.append(
                {
                    "snapshot_id": snap_row.id,
                    "title": art.title,
                    "first_sentences": sentences[:2],  # 拍板⑬：风格 few-shot
                    "claim": layers.get("claim"),
                    "layers": layers,
                }
            )
    # 论点黑名单：历史/备选六格 claim 并集（拍板⑬）
    blacklist = [item["claim"] for item in assim if item.get("claim")]
    return profile, assim, contrast, blacklist


def _sentences_of(text: str) -> list[str]:
    from app.services.script_metrics import split_sentences

    return split_sentences(text or "")


def _node_structure(db: OrmSession, run_id: int, ctx: dict) -> dict:
    run = db.get(Run, run_id)
    snap = run.input_snapshot or {}
    duration = snap["duration_sec"]
    structures: dict[str, dict] = {}

    if snap.get("structure_mode") == "user":
        a_type = snap["structure_type"]
        a_segs, a_default = segments_for(a_type)
        structures["a"] = {
            "type": a_type,
            "reason": None,  # 用户指定无理由（拍板⑦结构说明口径）
            "segments": _with_seconds(a_segs, duration),
            "is_default": a_default,
        }
        b = _ask_structure(db, run_id, ctx, exclude=[a_type], need=1, snap=snap)[0]
        b_type = b["type"]
        b_segs, b_default = segments_for(b_type)
        structures["b"] = {
            "type": b_type,
            "reason": b["reason"],
            "segments": _with_seconds(b_segs, duration),
            "is_default": b_default,
        }
    else:
        both = _ask_structure(db, run_id, ctx, exclude=[], need=2, snap=snap)
        items = list(both) [:2]
        for key, item in zip(ESSAY_KEYS, items):
            segs, is_default = segments_for(item["type"])
            structures[key] = {
                "type": item["type"],
                "reason": item["reason"],
                "segments": _with_seconds(segs, duration),
                "is_default": is_default,
            }
    if any(s["is_default"] for s in structures.values()):
        run = db.get(Run, run_id)
        run.low_confidence = 1
        db.commit()
    ctx["structures"] = structures
    _bump_result(db, run_id, {"structures": structures})
    return {"structures": structures}


def _with_seconds(segs: list[dict], duration: int) -> list[dict]:
    out = []
    for s in segs:
        item = dict(s)
        item["seconds"] = max(1, round(item["ratio"] * duration))
        out.append(item)
    return out


def _ask_structure(
    db: OrmSession, run_id: int, ctx: dict, *, exclude: list[str], need: int, snap: dict
) -> list[dict]:
    """模型选结构+理由（随机模式选 2 个且不同；user 模式给 B 从剩余 7 选 1）。"""
    gateway = _gateway_factory()
    enum = settings.script_structure_types
    if need == 2:
        prompt_req = (
            "为同一主张的两篇稿各选一个 structure_type，两者必须不同（从枚举中选），并各给一句选择理由"
            "（依据主张、类型与时长）。"
        )
        expect = "choices"
    else:
        prompt_req = (
            f"稿 A 已固定为「{exclude[0]}」。请为稿 B 从剩余结构中选择一个与稿 A 不同的 structure_type，"
            "并给一句选择理由（依据主张、类型与时长）。"
        )
        expect = "choices"
    data = _llm_json(
        db,
        run_id,
        gateway,
        [
            {
                "role": "system",
                "content": (
                    "你是口播结构策划。structure_type 枚举（只能从中选）："
                    f"{'、'.join(enum)}。{prompt_req}"
                    f'只输出 JSON：{{"choices": [{{"type": "…", "reason": "…"}}]}}，恰好 {need} 项'
                    + ("，且两项 type 不同。" if need == 2 else "。")
                ),
            },
            {
                "role": "user",
                "content": (
                    f"主张：{ctx['claim']['claim']}\n目标时长：{snap.get('duration_sec')} 秒\n"
                    f"补充口径：{snap.get('extra_brief') or '无'}"
                ),
            },
        ],
        expect_key="choices",
    )
    raw = data["choices"] if isinstance(data["choices"], list) else []
    picked: list[dict] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        t = str(item.get("type") or "").strip()
        reason = str(item.get("reason") or "").strip()[:300]
        if t in enum:
            picked.append({"type": t, "reason": reason or None})
    if len(picked) < need:
        raise RetryableNodeError(f"结构选择不足（需要 {need} 个合法枚举值）")
    if need == 2 and picked[0]["type"] == picked[1]["type"]:
        raise RetryableNodeError("两篇结构必须不同", terminal_code="node_failed:structure")
    if need == 1 and picked[0]["type"] in exclude:
        raise RetryableNodeError("稿 B 结构与稿 A 相同，必须不同")
    return picked


def _negative_samples_script(db: OrmSession, run: Run) -> list[str]:
    rows = (
        db.query(Rejection)
        .filter(Rejection.profile_id == run.profile_id, Rejection.target_kind == "script")
        .order_by(Rejection.created_at.desc(), Rejection.id.desc())
        .limit(settings.negative_samples_max)
        .all()
    )
    return [f"已驳回稿件：{r.target_summary}｜理由：{r.reason}" for r in rows]


def _gen_colloquial(
    db: OrmSession,
    run_id: int,
    gateway: Gateway,
    essay: str,
    claim: str,
    structure: dict,
    profile_data: tuple,
    snap: dict,
    extra_feedback: str = "",
) -> list[dict]:
    """单篇口语稿生成（colloquial 节点与 timing 重写共用）；返回六段 [{label, text}]。"""
    profile, assim, contrast, blacklist = profile_data
    speed = profile.speed_wpm
    target_words = round(snap["duration_sec"] / 60 * speed)
    lo = round(target_words * (1 - settings.timing_ok_band))
    hi = round(target_words * (1 + settings.timing_ok_band))
    seg_desc = [
        {"label": s["label"], "要点": f"约 {s['seconds']} 秒（占比 {s['ratio']}）"} for s in structure["segments"]
    ]
    messages = [
        {
            "role": "system",
            "content": (
                "你是口播稿写手。按六段结构（钩子/共鸣/主张/论证/金句/行动）写一篇口语化口播稿。硬性要求：\n"
                "1. 恰好六段，顺序与段标签严格为：" + "、".join(SEGMENT_LABELS) + "；\n"
                "2. 每段一口播段落，总字数贴近目标区间；\n"
                "3. 语言贴合语言习惯与同化参照（说得像作者本人）；不重复论点黑名单；\n"
                "4. 竞品骨架只借鉴节奏与信息密度，不抄角度、不抄风格（语气优先）；\n"
                "5. 不出现书面词（首先/其次/综上所述等）。\n"
                '只输出 JSON：{"paragraphs": [{"label": "钩子", "text": "…"}, …]} 恰 6 项。'
            ),
        },
        {
            "role": "user",
            "content": (
                f"主张：{claim}\n"
                f"结构（{structure['type']}）：{json.dumps(seg_desc, ensure_ascii=False)}\n"
                f"语言习惯：{json.dumps(profile.language_habits or {}, ensure_ascii=False)}\n"
                f"同化参照（各篇前两句，模仿其语感）：{json.dumps([a['first_sentences'] for a in assim], ensure_ascii=False)}\n"
                f"论点黑名单（绝不重复这些主张）：{json.dumps(blacklist, ensure_ascii=False)}\n"
                f"竞品骨架（只借节奏）：{json.dumps([c['layers'] for c in contrast], ensure_ascii=False)}\n"
                f"负样本（必须避开）：{json.dumps(_negative_samples_script(db, db.get(Run, run_id)), ensure_ascii=False)}\n"
                f"目标时长：{snap['duration_sec']} 秒（语速 {speed} 字/分，目标字数 {lo}–{hi}）\n"
                f"补充口径：{snap.get('extra_brief') or '无'}\n"
                + (f"上一稿问题：{extra_feedback}。请重写。" if extra_feedback else "")
            ),
        },
    ]
    data = _llm_json(db, run_id, gateway, messages, expect_key="paragraphs")
    raw = data["paragraphs"] if isinstance(data["paragraphs"], list) else []
    paragraphs: list[dict] = []
    for item in raw[: len(SEGMENT_LABELS)]:
        if not isinstance(item, dict):
            continue
        label = str(item.get("label") or "").strip()
        text = str(item.get("text") or "").strip()
        if label in SEGMENT_LABELS and text:
            paragraphs.append({"label": label, "text": text})
    if len(paragraphs) != len(SEGMENT_LABELS) or [p["label"] for p in paragraphs] != SEGMENT_LABELS:
        raise RetryableNodeError(f"段落结构残缺（{len(paragraphs)}/6 或标签错序）")
    return paragraphs


def _node_colloquial(db: OrmSession, run_id: int, ctx: dict) -> dict:
    run = db.get(Run, run_id)
    gateway = _gateway_factory()
    profile_data = _profile_and_refs(db, run)
    drafts: dict[str, list[dict]] = {}
    for essay in ESSAY_KEYS:
        paragraphs: list[dict] | None = None
        last_err = ""
        for attempt in range(settings.colloquial_max_rewrites + 1):
            try:
                paragraphs = _gen_colloquial(
                    db, run_id, gateway, essay, ctx["claim"]["claim"], ctx["structures"][essay], profile_data,
                    run.input_snapshot or {},
                )
                break
            except RetryableNodeError as exc:
                last_err = str(exc)
                if attempt == settings.colloquial_max_rewrites:
                    raise NodeFail(f"{essay.upper()} 稿口语稿重试耗尽（{last_err}）", "node_failed:colloquial")
        drafts[essay] = paragraphs
    ctx["drafts"] = drafts
    _bump_result(db, run_id, {"drafts": {k: [p["text"] for p in v] for k, v in drafts.items()}})
    return {"essays": list(drafts.keys())}


def _node_timing(db: OrmSession, run_id: int, ctx: dict) -> dict:
    run = db.get(Run, run_id)
    gateway = _gateway_factory()
    profile_data = _profile_and_refs(db, run)
    snap = run.input_snapshot or {}
    profile = profile_data[0]
    target = snap["duration_sec"]
    timing: dict[str, dict] = {}
    for essay in ESSAY_KEYS:
        paragraphs = ctx["drafts"][essay]
        structure = ctx["structures"][essay]

        def estimate(paras: list[dict]) -> tuple[int, float]:
            text = "\n".join(p["text"] for p in paras)
            est = est_duration_sec(text, profile.speed_wpm)
            return est, deviation(est, target)

        est, dev = estimate(paragraphs)
        best_paras, best_est, best_dev = paragraphs, est, dev  # 保留最接近版本（规格 §4.7）
        rewrites = 0
        while abs(dev) > settings.timing_ok_band and rewrites < settings.timing_max_rewrites:
            rewrites += 1
            if abs(dev) > settings.timing_rewrite_deviation:
                # >25%：整段退回 colloquial 重写（带偏差反馈）
                try:
                    paragraphs = _gen_colloquial(
                        db, run_id, gateway, essay, ctx["claim"]["claim"], structure, profile_data, snap,
                        extra_feedback=f"时长偏离 {dev:+.0%}，需大幅{'压缩' if dev > 0 else '扩充'}到目标区间",
                    )
                except RetryableNodeError as exc:
                    break  # 重写失败：保留当前最接近版本
            else:
                # 5–25%：单次校准（扩/缩，非重写）
                try:
                    paragraphs = _calibrate(db, run_id, gateway, paragraphs, dev, target)
                except RetryableNodeError:
                    break
            est, dev = estimate(paragraphs)
            if abs(dev) < abs(best_dev):
                best_paras, best_est, best_dev = paragraphs, est, dev
        if abs(dev) > abs(best_dev):  # 最后一次不是最接近 → 回退最接近版
            paragraphs, est, dev = best_paras, best_est, best_dev
        ctx["drafts"][essay] = paragraphs
        timing[essay] = {
            "est_duration": est,
            "deviation": round(dev, 4),
            "ok": abs(dev) <= settings.timing_ok_band,
            "rewrites": rewrites,
        }
    _bump_result(db, run_id, {"timing": timing})
    return timing  # 平铺返回：execute_script_run 会存 ctx["timing"]，下游按 essay 取


def _calibrate(
    db: OrmSession, run_id: int, gateway: Gateway, paragraphs: list[dict], dev: float, target: int
) -> list[dict]:
    """timing 校准：把初稿交模型按偏差扩/缩（拍板⑥：非重写，保持语句主体）。"""
    data = _llm_json(
        db,
        run_id,
        gateway,
        [
            {
                "role": "system",
                "content": (
                    "你是口播稿校准员。对给定六段口播稿做时长校准："
                    f"当前{'超' if dev > 0 else '短'}约 {abs(dev):.0%}，"
                    "通过删减冗句或补充例句把全稿调到目标时长附近；"
                    "保持语句主体与口语风格，不得改变六段结构与段标签。"
                    '只输出 JSON：{"paragraphs": [{"label": "…", "text": "…"}]} 恰 6 项。'
                ),
            },
            {
                "role": "user",
                "content": (
                    f"目标时长：{target} 秒\n"
                    f"初稿：{json.dumps(paragraphs, ensure_ascii=False)}"
                ),
            },
        ],
        expect_key="paragraphs",
    )
    raw = data["paragraphs"] if isinstance(data["paragraphs"], list) else []
    out: list[dict] = []
    for item in raw[: len(SEGMENT_LABELS)]:
        if isinstance(item, dict) and str(item.get("label") or "").strip() in SEGMENT_LABELS and str(item.get("text") or "").strip():
            out.append({"label": str(item["label"]).strip(), "text": str(item["text"]).strip()})
    if len(out) != len(SEGMENT_LABELS):
        raise RetryableNodeError("校准稿段落残缺")
    return out


def _prior_contents(db: OrmSession, profile_id: int) -> list[str]:
    """最近 reuse_compare_recent 篇已采纳稿正文（复用率比对基准）。"""
    rows = (
        db.query(ArticleVersion)
        .join(Article, ArticleVersion.article_id == Article.id)
        .filter(
            Article.profile_id == profile_id,
            Article.status.in_(("adopted", "published")),
            Article.current_version_id == ArticleVersion.id,
        )
        .order_by(ArticleVersion.id.desc())
        .limit(settings.reuse_compare_recent)
        .all()
    )
    return [v.content for v in rows]


def _node_compliance(db: OrmSession, run_id: int, ctx: dict) -> dict:
    run = db.get(Run, run_id)
    gateway = _gateway_factory()
    profile = db.query(Profile).filter_by(id=run.profile_id).one()
    snap = run.input_snapshot or {}
    prior = _prior_contents(db, run.profile_id)
    banned = [w for w in (profile.banned_words or []) if str(w).strip()]
    sensitive = [t for t in (profile.sensitive_topics or []) if str(t).strip()]
    compliance: dict[str, dict] = {}
    ctx.setdefault("blocked", {})

    for essay in ESSAY_KEYS:
        paragraphs = ctx["drafts"][essay]
        hits: list[dict] = []
        full_text = "\n".join(p["text"] for p in paragraphs)
        casefold_text = full_text.casefold() + " " + str(ctx["claim"]["claim"]).casefold()

        # 门①：个人合规（拍板④，M3 同口径）→ 高危 blocked，该篇不落库
        for word in banned:
            token = str(word).strip().casefold()
            if token and token in casefold_text:
                hits.append({"source": "system", "text": f"系统判的：命中禁用词「{word}」"})
        for topic_ in sensitive:
            token = str(topic_).strip().casefold()
            if token and token in casefold_text:
                hits.append({"source": "system", "text": f"系统判的：命中敏感话题「{topic_}」"})
        if hits:
            ctx["blocked"][essay] = True
            compliance[essay] = {"hits": hits, "blocked": True, "rewritten": False}
            ctx["drafts"][essay] = paragraphs  # 不落库但保留上下文（P16 橙条展示）
            _bump_result(db, run_id, {"compliance": compliance})
            continue

        # 门②：语言硬规则（本地算）→ 命中让模型改写一次，判改写后那份
        overrun = sentence_overrun_rate(full_text, profile.max_sentence_len)
        formal = formal_word_hits(full_text)
        reuse = reuse_rate(full_text, prior)
        need_rewrite = (
            overrun > settings.sentence_overrun_max
            or formal >= settings.formal_words_max_hits
            or reuse > settings.reuse_rate_max
        )
        rewritten = False
        if need_rewrite:
            feedback = (
                f"单句超标率 {overrun:.0%}（>{settings.sentence_overrun_max:.0%}）；"
                f"书面词命中 {formal} 处（≥{settings.formal_words_max_hits}）；"
                f"模板句复用率 {reuse:.0%}（>{settings.reuse_rate_max:.0%}）。"
                "请针对性改写：拆短超长句、替换书面词、重写与已有稿重复的句子；保持六段结构与主张不变。"
            )
            paragraphs = _rewrite_for_compliance(db, run_id, gateway, paragraphs, feedback)
            rewritten = True
            full_text = "\n".join(p["text"] for p in paragraphs)
            hits.append({"source": "model", "text": f"模型说的：语言硬指标未达标，已按反馈改写（{feedback[:80]}）"})
            overrun = sentence_overrun_rate(full_text, profile.max_sentence_len)
            formal = formal_word_hits(full_text)
            reuse = reuse_rate(full_text, prior)
            if (
                overrun > settings.sentence_overrun_max
                or formal >= settings.formal_words_max_hits
                or reuse > settings.reuse_rate_max
            ):
                raise NodeFail(
                    f"{essay.upper()} 稿语言硬指标改写后仍不达标（超标率 {overrun:.0%}/书面词 {formal}/复用率 {reuse:.0%}）",
                    f"compliance_fail_{essay}",
                )
        ctx["drafts"][essay] = paragraphs
        metrics = {
            "overrun": round(overrun, 4),
            "formal": formal,
            "reuse": round(reuse, 4),
        }
        compliance[essay] = {"hits": hits, "blocked": False, "rewritten": rewritten, "metrics": metrics}
        ctx.setdefault("compliance_metrics", {})[essay] = metrics
        _bump_result(db, run_id, {"compliance": compliance})
    return compliance  # 平铺返回：execute_script_run 会存 ctx["compliance"]，下游按 essay 取


def _rewrite_for_compliance(
    db: OrmSession, run_id: int, gateway: Gateway, paragraphs: list[dict], feedback: str
) -> list[dict]:
    data = _llm_json(
        db,
        run_id,
        gateway,
        [
            {
                "role": "system",
                "content": (
                    "你是口播稿修订员。按反馈修改六段口播稿：拆短超长句、替换书面词为口语、"
                    "重写与历史稿件重复的句子；保持六段结构、段标签顺序与主张不变。"
                    '只输出 JSON：{"paragraphs": [{"label": "…", "text": "…"}]} 恰 6 项。'
                ),
            },
            {
                "role": "user",
                "content": f"反馈：{feedback}\n原稿：{json.dumps(paragraphs, ensure_ascii=False)}",
            },
        ],
        expect_key="paragraphs",
    )
    raw = data["paragraphs"] if isinstance(data["paragraphs"], list) else []
    out: list[dict] = []
    for item in raw[: len(SEGMENT_LABELS)]:
        if isinstance(item, dict) and str(item.get("label") or "").strip() in SEGMENT_LABELS and str(item.get("text") or "").strip():
            out.append({"label": str(item["label"]).strip(), "text": str(item["text"]).strip()})
    if len(out) != len(SEGMENT_LABELS):
        raise RetryableNodeError("改写稿段落残缺")
    return out


def _node_package(db: OrmSession, run_id: int, ctx: dict) -> dict:
    """落库 article(draft)+version v1+prompt_card（单篇单事务）；终态在此落。"""
    run = db.get(Run, run_id)
    snap = run.input_snapshot or {}
    topic = db.get(Topic, snap.get("topic_id"))
    profile = db.query(Profile).filter_by(id=run.profile_id).one()
    gateway = _gateway_factory()

    blocked = ctx.get("blocked", {})
    articles: dict[str, int | None] = {}
    discarded_blocked = 0
    for essay in ESSAY_KEYS:
        if blocked.get(essay):
            discarded_blocked += 1
            articles[essay] = None
            continue
        art_id = _package_one(db, run_id, ctx, essay, topic, profile, gateway)
        articles[essay] = art_id
    db.commit()

    articles_all = {k: v for k, v in articles.items() if v is not None}
    blocked_count = sum(1 for v in articles.values() if v is None)
    if not articles_all:
        terminal = "blocked"
        _bump_result(db, run_id, {"articles": articles, "discarded_blocked": blocked_count,
                                  "error": "两篇均被合规拦截，已按规则不落库"})
    elif blocked_count:
        terminal = "partial"
        _bump_result(db, run_id, {"articles": articles, "discarded_blocked": blocked_count})
    else:
        terminal = "success"
        _bump_result(db, run_id, {"articles": articles})
    _finish_run(db, run_id, status=terminal)
    # topic 联动（拍板⑨）：有稿 → generated；全拦 → 回启动前状态
    if topic is not None:
        if terminal in ("success", "partial"):
            topic.status = "generated"
        else:
            topic.status = "generated" if (topic.generated_count or 0) > 0 else "adopted"
        db.commit()
    ctx["terminal"] = terminal
    return {"articles": articles, "terminal": terminal}


def _package_one(
    db: OrmSession, run_id: int, ctx: dict, essay: str, topic: Topic | None, profile: Profile, gateway: Gateway
) -> int:
    paragraphs = ctx["drafts"][essay]
    structure = ctx["structures"][essay]
    timing = ctx["timing"][essay]
    metrics = ctx.get("compliance_metrics", {}).get(essay, {})
    content = "\n\n".join(p["text"] for p in paragraphs)
    word_count = count_words(content)
    est = est_duration_sec(content, profile.speed_wpm)

    # package 调模型：标题包装 + 提词卡六行（拍板⑦）；失败 → 标题回退主张、卡待重算
    title: str | None = None
    card_rows: list[dict] = []
    try:
        data = _llm_json(
            db,
            run_id,
            gateway,
            [
                {
                    "role": "system",
                    "content": (
                        "你是口播稿包装员。为定稿生成：① title（≤30 字，吸引点击、不夸大）；"
                        "② 提词卡六行表（每段一行：seg=段标签、first_prompt=该段首句提示（14 字内）、"
                        "seconds=该段预计秒数、cumulative=累计秒数、breath=换气点提示（▾ 所在句短语）、"
                        "emphasis=强调词（空格分隔，最多 3 个））。"
                        '只输出 JSON：{"title": "…", "prompt_card": [六行对象]}，'
                        f"seconds 请按各段占比（{json.dumps([s['seconds'] for s in structure['segments']])}）取整。"
                    ),
                },
                {
                    "role": "user",
                    "content": f"主张：{ctx['claim']['claim']}\n定稿：{content[:2000]}",
                },
            ],
            expect_key="title",
        )
        title = str(data.get("title") or "").strip()[:30] or None
        rows = data.get("prompt_card")
        if isinstance(rows, list):
            for row in rows[: len(SEGMENT_LABELS)]:
                if isinstance(row, dict) and str(row.get("seg") or "").strip() in SEGMENT_LABELS:
                    card_rows.append(
                        {
                            "seg": str(row["seg"]).strip(),
                            "first_prompt": str(row.get("first_prompt") or "").strip()[:40],
                            "seconds": int(row.get("seconds") or 0),
                            "cumulative": int(row.get("cumulative") or 0),
                            "breath": str(row.get("breath") or "").strip()[:40],
                            "emphasis": str(row.get("emphasis") or "").strip()[:60],
                        }
                    )
    except RetryableNodeError:
        title = None  # 拍板⑦：稿件照常落库
    if len(card_rows) != 6:
        # 拍板⑦兜底：卡调用失败/返回空/只回了部分有效段行（短卡）→ 骨架卡（seg=段标签、
        # 首句提示、秒数按字数占比），保证每个版本都有一张六行可用提词卡；模型文案字段不造假，留空。
        card_rows = skeleton_card_rows(paragraphs, est)

    if title is None:
        title = str(ctx["claim"]["claim"])[:30]

    indicator = {
        "sentence_overrun_rate": metrics.get("overrun", 0.0),
        "formal_word_hits": metrics.get("formal", 0),
        "reuse_rate": metrics.get("reuse", 0.0),
        "timing_ok": 1 if timing["ok"] else 0,
        "deviation": timing["deviation"],
        "hits": (ctx.get("compliance", {}).get(essay) or {}).get("hits", []),
    }

    # script_no 档案内自增（拍板⑭）：同事务 max+1
    max_no = (
        db.query(Article.script_no)
        .filter(Article.profile_id == profile.id, Article.origin == "generated", Article.script_no.isnot(None))
        .order_by(Article.script_no.desc())
        .first()
    )
    script_no = (max_no[0] if max_no else 0) + 1

    art = Article(
        profile_id=profile.id,
        origin="generated",
        type_id=topic.type_id if topic else None,
        title=title,
        content=content,
        source_url="",
        account_name="",
        metrics={},
        word_count=word_count,
        est_duration_sec=est,
        topic_id=topic.id if topic else None,
        run_id=run_id,  # M5：P11/P18 参考文章链路定位快照集
        script_no=script_no,
        status="draft",
    )
    db.add(art)
    db.flush()
    version = ArticleVersion(
        article_id=art.id,
        version_no=1,
        content=content,
        paragraphs=[
            {"label": p["label"], "text": p["text"], "seconds": s["seconds"]}
            for p, s in zip(paragraphs, structure["segments"])
        ],
        word_count=word_count,
        est_duration_sec=est,
        indicator=indicator,
        structure_type=structure["type"],
        structure_reason=structure.get("reason"),
        timing_ok=1 if timing["ok"] else 0,
        created_by="system",
    )
    db.add(version)
    db.flush()
    card = PromptCard(article_version_id=version.id, segments=card_rows)
    db.add(card)
    art.current_version_id = version.id
    db.commit()
    return art.id


_IMPLS: dict[str, Callable] = {
    "claim": _node_claim,
    "structure": _node_structure,
    "colloquial": _node_colloquial,
    "timing": _node_timing,
    "compliance": _node_compliance,
    "package": _node_package,
}
