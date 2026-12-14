"""拆解服务（规格 §4）：模型生成、只读、缺层 low_confidence；异步执行模型。

执行模型（评审修正后落死）：
- 模块级 ThreadPoolExecutor(2)；worker 经可注入 `_session_factory` 拿独立会话
  （默认 SessionLocal；测试 conftest 换工厂 + `_submit` 同步直调保证确定性）。
- 合并位 `deconstruct_queued`：running 期间再来一次（PUT 自动或手动 POST）→ 置 1；
  worker 收尾 finally 清零并补跑一次。
- 卡死自愈：lifespan 启动时把所有 running 行重置 failed（「服务重启中断」）——
  因此 409 永久锁死不存在；409 只在「已 queued 还再 POST」时出现。
"""
import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from typing import Callable

from sqlalchemy.orm import Session as OrmSession

from app.db.session import SessionLocal
from app.llm.gateway import Gateway, OpenAICompatGateway, extract_json_object
from app.models import Article
from app.services.text_metrics import count_words

logger = logging.getLogger(__name__)

MIN_WORDS = 50  # 有效字数下限，低于则直接 failed（规格 §4.1）

HISTORY_LAYERS: dict[str, str] = {
    "hook": "钩子",
    "resonance": "共鸣场景",
    "claim": "主张",
    "argument": "论证",
    "quote": "金句",
    "cta": "行动指令",
}
COMPETITOR_LAYERS: dict[str, str] = {
    "hook": "钩子",
    "structure": "结构",
    "evidence": "证据",
    "conversion": "转化",
}

# —— 可注入点（测试 conftest 覆盖；生产不动）——
_executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="deconstruct")
_session_factory: Callable[[], OrmSession] = SessionLocal
_gateway_factory: Callable[[], Gateway] = OpenAICompatGateway
_submit: Callable[[Callable[[], None]], None] = lambda fn: _executor.submit(fn)


def bind_session_factory(factory: Callable[[], OrmSession]) -> None:
    """生产路径冗余保险（默认已是 SessionLocal）；语义上等价于直接赋值。"""
    global _session_factory
    _session_factory = factory


def reset_running_on_startup(db: OrmSession) -> int:
    """启动自愈：running → failed（服务重启中断）。返回重置行数。"""
    rows = (
        db.query(Article)
        .filter(Article.deconstruct_status == "running")
        .all()
    )
    for art in rows:
        art.deconstruct_status = "failed"
        art.deconstruct_error = "服务重启中断，请重新分析"
    if rows:
        db.commit()
    return len(rows)


def schedule(article_id: int) -> str | None:
    """统一入口：started / queued / already_queued；None=文章不存在。"""
    db = _session_factory()
    try:
        art = db.get(Article, article_id)
        if art is None:
            return None
        if art.deconstruct_status == "running":
            if art.deconstruct_queued:
                return "already_queued"
            art.deconstruct_queued = 1
            db.commit()
            return "queued"
        art.deconstruct_status = "running"
        art.deconstruct_error = None
        art.deconstruct_queued = 0  # 提交新运行即清合并位（评审二轮：防重启后陈旧 queued 触发多余补跑）
        db.commit()
    finally:
        db.close()
    _submit(lambda: run_deconstruct(article_id))
    return "started"


def run_deconstruct(article_id: int) -> None:
    """线程体（测试可同步直调）。全程 try/except：任何异常转 failed。"""
    db = _session_factory()
    requeued = False
    try:
        art = db.get(Article, article_id)
        # 状态被启动自愈/人工改掉的情况：不再跑
        if art is None or art.deconstruct_status != "running":
            return
        if count_words(art.content) < MIN_WORDS:
            art.deconstruct_status = "failed"
            art.deconstruct_error = "内容过短，无法分析"
            db.commit()
            return
        try:
            result = _analyze(art)
            art.deconstruct = result
            art.deconstruct_status = "done"
            art.deconstruct_error = None
            db.commit()
        except Exception as exc:  # noqa: BLE001 —— 拆解失败不冒泡（规格 §2 失败语义）
            logger.warning("拆解失败 article=%s: %s", article_id, exc)
            db.rollback()
            art = db.get(Article, article_id)
            if art is not None:
                art.deconstruct_status = "failed"
                art.deconstruct_error = (str(exc) or "分析失败，可重试")[:200]
                db.commit()
    finally:
        try:
            art2 = db.get(Article, article_id)
            if art2 is not None and art2.deconstruct_queued:
                art2.deconstruct_queued = 0
                db.commit()
                requeued = True
        except Exception:  # noqa: BLE001
            db.rollback()
        db.close()
    if requeued:
        schedule(article_id)  # 合并的补跑（worker 收尾语义，规格 §4.2）


def _analyze(art: Article) -> dict:
    gateway = _gateway_factory()
    mode = "history" if art.origin == "history" else "competitor"
    layers_spec = HISTORY_LAYERS if mode == "history" else COMPETITOR_LAYERS
    schema_hint = '{"layers": {' + ", ".join(f'"{k}": "…"' for k in layers_spec) + '}, "missing": ["层键"]}'
    system = (
        "你是口播稿拆解员。对给定的口播稿原文做逐层判断，只输出一个 JSON 对象，不要输出任何其它内容。"
        f"schema：{schema_hint}。"
        "每层一句判断、不超过 60 字；确实识别不到的层，把它的键放进 missing 数组、layers 里省略，"
        "不要编造内容。"
    )
    user = f"模式：{mode}\n标题：{art.title}\n正文：\n{art.content}"

    def _base_messages(extra: str = "") -> list[dict[str, str]]:
        msgs = [
            {"role": "system", "content": system},
            {"role": "user", "content": user + extra},
        ]
        return msgs

    text = gateway.chat(_base_messages())
    try:
        data = extract_json_object(text)
    except ValueError as exc:
        # 解析错误喂回重试一次（规格 §4.3）：带上模型上次的原样输出，让它对着改
        retry_msgs = [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
            {"role": "assistant", "content": text},
            {"role": "user", "content": f"你上面的输出不是合法 JSON（解析错误：{exc}）。"
                                        "请修正后重新输出，只输出一个合法 JSON 对象，不要任何其它文字。"},
        ]
        text = gateway.chat(retry_msgs, temperature=0.1)
        data = extract_json_object(text)

    layers_raw = data.get("layers", {})
    if not isinstance(layers_raw, dict):
        raise ValueError("layers 不是对象")
    layers: dict[str, str] = {}
    for key in layers_spec:
        val = layers_raw.get(key)
        if isinstance(val, str) and val.strip():
            layers[key] = val.strip()[:200]
    missing = [k for k in layers_spec if k not in layers]
    declared_missing = data.get("missing")
    if isinstance(declared_missing, list):
        for k in declared_missing:
            if k in layers_spec and k not in missing and k not in layers:
                missing.append(k)
    return {
        "mode": mode,
        "layers": layers,
        "missing": missing,
        "analyzed_at": datetime.now().isoformat(timespec="seconds"),
        "model": getattr(gateway, "model", "unknown"),
    }
