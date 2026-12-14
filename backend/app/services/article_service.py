"""文章服务：CRUD/列表/归档 + 字数时长口径（text_metrics）+ 拆解调度挂钩。"""
from datetime import datetime

from fastapi import HTTPException
from sqlalchemy.orm import Session as OrmSession, joinedload

from app.models import Article, ArticleType, Profile, Run, User
from app.schemas.article import ArticleCreateIn, ArticleUpdateIn
from app.services import deconstruct_service
from app.services.text_metrics import count_words, est_duration_sec


def _own_article(db: OrmSession, user: User, article_id: int) -> Article:
    """按当前用户档案隔离取文章；跨档案/不存在一律 404（不泄露存在性）。"""
    profile_id = _profile_id(db, user)
    art = (
        db.query(Article)
        .options(joinedload(Article.type))
        .filter(Article.id == article_id, Article.profile_id == profile_id)
        .first()
    )
    if art is None:
        raise HTTPException(status_code=404, detail="文章不存在")
    return art


def _profile_id(db: OrmSession, user: User) -> int:
    profile = db.query(Profile).filter_by(user_id=user.id).first()
    if profile is None:  # 理论不可达（M1 注册即建档案）
        raise HTTPException(status_code=404, detail="档案不存在")
    return profile.id


def _apply_metrics(art: Article, db: OrmSession) -> None:
    """服务端算字数与时长（不信前端）；语速取当前档案。"""
    profile = db.query(Profile).filter_by(id=art.profile_id).first()
    speed = profile.speed_wpm if profile else 260
    art.word_count = count_words(art.content)
    art.est_duration_sec = est_duration_sec(art.word_count, speed)


def create_article(db: OrmSession, user: User, body: ArticleCreateIn) -> Article:
    profile_id = _profile_id(db, user)
    if body.type_id is not None:
        _ensure_own_type(db, profile_id, body.type_id)
    art = Article(
        profile_id=profile_id,
        origin=body.origin,
        type_id=body.type_id,
        title=body.title,
        content=body.content,
        source_url=body.source_url.strip(),
        account_name=body.account_name.strip(),
        metrics=body.metrics,
        published_date=body.published_date,
        status="published" if body.origin == "history" else "active",
    )
    db.add(art)
    db.flush()
    _apply_metrics(art, db)
    db.commit()
    deconstruct_service.schedule(art.id)  # 创建后自动拆解（规格 §4.2）
    db.refresh(art)  # 拆解状态可能已被 worker 更新（同步测试=done；生产=running）
    return art


def update_article(db: OrmSession, user: User, article_id: int, body: ArticleUpdateIn) -> Article:
    art = _own_article(db, user, article_id)
    if body.type_id is not None:
        _ensure_own_type(db, art.profile_id, body.type_id)
    art.type_id = body.type_id
    art.title = body.title
    art.content = body.content
    art.source_url = body.source_url.strip()
    art.account_name = body.account_name.strip()
    art.metrics = body.metrics
    art.published_date = body.published_date
    _apply_metrics(art, db)
    db.commit()
    deconstruct_service.schedule(art.id)  # 保存副作用：重拆解（running 时合并）
    db.refresh(art)
    return art


def delete_article(db: OrmSession, user: User, article_id: int) -> None:
    art = _own_article(db, user, article_id)
    # 被快照引用的文章禁物理删（快照不可变的溯源链；SQLite 不强制 RESTRICT，服务层兜底）
    from app.models import Snapshot

    ref_count = db.query(Snapshot).filter(Snapshot.article_id == article_id).count()
    if ref_count > 0:
        raise HTTPException(
            status_code=400,
            detail=f"该文章已被 {ref_count} 次运行引用为快照，为保证溯源不可删除；可先编辑或（竞品）归档",
        )
    db.delete(art)
    db.commit()


def patch_status(db: OrmSession, user: User, article_id: int, status: str) -> Article:
    art = _own_article(db, user, article_id)
    if art.origin != "competitor":
        raise HTTPException(status_code=422, detail="仅竞品文章支持归档/恢复")
    if status not in ("active", "archived"):
        raise HTTPException(status_code=422, detail="状态只能是 active 或 archived")
    art.status = status
    db.commit()
    return art


def list_articles(
    db: OrmSession,
    user: User,
    origin: str,
    type_id: int | None = None,
    account: str | None = None,
    q: str | None = None,
    sort: str = "date",
    include_archived: bool = False,
    status_filter: str = "",
    page: int = 1,
    page_size: int = 20,
):
    profile_id = _profile_id(db, user)
    query = db.query(Article).options(joinedload(Article.type)).filter(Article.profile_id == profile_id)
    if origin == "history":
        # 拍板④：已发布备选稿并入历史文章视图（同一条目实体唯一，不产生副本）
        from sqlalchemy import or_ as _or

        query = query.filter(
            _or(Article.origin == "history", (Article.origin == "generated") & (Article.status == "published"))
        )
    else:
        query = query.filter(Article.origin == origin)
    if type_id is not None:
        query = query.filter(Article.type_id == type_id)
    if account:
        query = query.filter(Article.account_name == account)
    if q:
        # 模糊查找：标题或账号名命中即可（P12 竞品选择器的搜索框口径）
        from sqlalchemy import or_ as _or

        query = query.filter(_or(Article.title.like(f"%{q}%"), Article.account_name.like(f"%{q}%")))
    if origin == "competitor":
        # 归档状态筛选：active(默认)/archived/all；include_archived=1 兼容旧口径 ≡ all
        state = status_filter or ("all" if include_archived else "active")
        if state == "archived":
            query = query.filter(Article.status == "archived")
        elif state == "active":
            query = query.filter(Article.status != "archived")
    if origin == "generated":
        # 拍板⑤：备选文章库只出 adopted/published（draft 是裁决现场态；generated 无归档路径）
        query = query.filter(Article.status.in_(("adopted", "published")))

    if sort == "words":
        query = query.order_by(Article.word_count.desc(), Article.id.desc())
    else:
        # 默认发布日期倒序；NULL 日期排最后（规格 §3.4）
        query = query.order_by(
            Article.published_date.is_(None).asc(),
            Article.published_date.desc(),
            Article.id.desc(),
        )

    total = query.count()
    items = query.offset((page - 1) * page_size).limit(page_size).all()
    return items, total


def article_detail(db: OrmSession, user: User, article_id: int) -> Article:
    return _own_article(db, user, article_id)


def _ensure_own_type(db: OrmSession, profile_id: int, type_id: int) -> None:
    ok = (
        db.query(ArticleType)
        .filter(ArticleType.id == type_id, ArticleType.profile_id == profile_id)
        .first()
    )
    if ok is None:
        raise HTTPException(status_code=422, detail="类型标签不存在")


def touch_published_at(db: OrmSession, article_id: int) -> None:  # M5 回流用占位
    art = db.get(Article, article_id)
    if art is not None:
        art.published_at = datetime.now()
        db.commit()


# ---------------- M5 备选库与发布回流 ----------------


def _normalize_text(s: str) -> str:
    """快照状态点比对口径：去空白后逐字比对（与 spec 拍板⑥ normalize-exact 同义，不做 diff）。"""
    return "".join((s or "").split())


def revise_article(db: OrmSession, user: User, article_id: int, title: str, content: str) -> "ArticleVersion":
    """修订出新版本（拍板①②③）：整篇手改、恰六段、全程不调模型、指标全本地重算。"""
    from fastapi import HTTPException as _HTTPException

    from sqlalchemy.exc import IntegrityError as _IntegrityError

    from app.models import ArticleVersion, PromptCard
    from app.core.config import settings as _settings
    from app.services.script_metrics import formal_word_hits, reuse_rate, sentence_overrun_rate
    from app.services.script_templates import skeleton_card_rows

    art = _own_article(db, user, article_id)
    if art.origin != "generated":
        raise _HTTPException(status_code=409, detail="仅备选稿可修订（历史/竞品就地改，无版本）")
    if art.status not in ("adopted", "published"):
        raise _HTTPException(status_code=409, detail="裁决中的稿件请回运行页处理")

    blocks = [b.strip() for b in (content or "").split("\n\n") if b.strip()]  # 段落间空行分隔
    if len(blocks) != 6:
        raise _HTTPException(status_code=422, detail="口播稿为六段结构，请按空行分隔成六段")
    title = (title or "").strip()
    if not title:
        raise _HTTPException(status_code=422, detail="标题不能为空")

    old_version = db.get(ArticleVersion, art.current_version_id) if art.current_version_id else None
    if old_version is None:
        raise _HTTPException(status_code=409, detail="稿件缺少版本行，无法修订")
    old_paragraphs = old_version.paragraphs or []

    # 指标本地重算（拍板②）
    profile = db.query(Profile).filter_by(id=art.profile_id).first()
    speed = profile.speed_wpm if profile else 260
    max_len = profile.max_sentence_len if profile else 30
    full_text = "\n".join(blocks)
    word_count = count_words(full_text)
    est = est_duration_sec(word_count, speed)
    prior = _prior_contents_excluding_self(db, art)
    # timing 目标时长：来源写稿 run 的 input_snapshot.duration_sec；run_id NULL 的防御口径 → 达标
    target = None
    if art.run_id:
        from app.models import Run as _Run

        run_row = db.get(_Run, art.run_id)
        target = (run_row.input_snapshot or {}).get("duration_sec") if run_row else None
    if isinstance(target, int) and target > 0:
        from app.services.script_metrics import deviation as _deviation

        dev = _deviation(est, target)
        timing_ok = abs(dev) <= _settings.timing_ok_band
    else:
        dev, timing_ok = 0.0, True
    # hits 按门①同款 casefold 重查（禁词/敏感话题 vs 新正文+主张）；修订无模型参与 → 无 model 条目
    hits: list[dict] = []
    banned = [w for w in (profile.banned_words or []) if str(w).strip()] if profile else []
    sensitive = [t for t in (profile.sensitive_topics or []) if str(t).strip()] if profile else []
    claim_text = ""
    if art.topic_id:
        from app.models import Topic as _Topic

        t_row = db.get(_Topic, art.topic_id)
        claim_text = (t_row.claim if t_row else "") or ""
    casefold_text = full_text.casefold() + " " + claim_text.casefold()
    for w in banned:
        token = str(w).strip().casefold()
        if token and token in casefold_text:
            hits.append({"source": "system", "text": f"系统判的：命中禁用词「{w}」"})
    for tp in sensitive:
        token = str(tp).strip().casefold()
        if token and token in casefold_text:
            hits.append({"source": "system", "text": f"系统判的：命中敏感话题「{tp}」"})

    indicator = {
        "sentence_overrun_rate": round(sentence_overrun_rate(full_text, max_len), 4),
        "formal_word_hits": formal_word_hits(full_text),
        "reuse_rate": round(reuse_rate(full_text, prior), 4),
        "timing_ok": 1 if timing_ok else 0,
        "deviation": round(dev, 4),
        "hits": hits,
    }

    # 段标签继承旧版六段（拍板①）；旧版段缺秒数时按均分兜底
    labels = [p.get("label") for p in old_paragraphs if isinstance(p, dict)]
    if len(labels) != 6:
        labels = ["钩子", "共鸣", "主张", "论证", "金句", "行动"]
    # 提词卡继承重算（拍板③）：文案字段原样、秒数按旧版各段占比 × 新时长重算
    old_card = db.query(PromptCard).filter(PromptCard.article_version_id == old_version.id).first()
    new_rows: list[dict] = []
    if old_card is None or not old_card.segments:
        # 拍板③兜底：旧卡缺失/为空（package 卡调用曾失败的历史稿）→ 骨架卡，保证修订后仍有提词卡
        new_rows = skeleton_card_rows([{"label": labels[i], "text": blocks[i]} for i in range(6)], est)
    else:
        total_old = sum(r.get("seconds", 0) for r in old_card.segments if isinstance(r, dict)) or 1
        cumulative = 0
        for row in old_card.segments:
            if not isinstance(row, dict):
                continue
            ratio = (row.get("seconds", 0) or 0) / total_old
            seconds = max(1, round(ratio * est))
            cumulative += seconds
            new_rows.append(
                {
                    "seg": row.get("seg", ""),
                    "first_prompt": row.get("first_prompt", ""),
                    "seconds": seconds,
                    "cumulative": cumulative,
                    "breath": row.get("breath", ""),
                    "emphasis": row.get("emphasis", ""),
                }
            )

    if len(new_rows) != 6:
        # 短卡兜底（评审必改 2026-12-14）：package 模型只回了部分有效段行时，继承出来的卡不足
        # 六行——new_rows[i] 会越界 500。与空卡同走骨架兜底。
        new_rows = skeleton_card_rows([{"label": labels[i], "text": blocks[i]} for i in range(6)], est)

    paragraphs = [
        {"label": labels[i], "text": blocks[i], "seconds": new_rows[i]["seconds"]}
        for i in range(6)
    ]

    next_no = (
        db.query(ArticleVersion.version_no)
        .filter(ArticleVersion.article_id == art.id)
        .order_by(ArticleVersion.version_no.desc())
        .first()
    )
    version = ArticleVersion(
        article_id=art.id,
        version_no=(next_no[0] if next_no else 0) + 1,
        content=full_text,
        paragraphs=paragraphs,
        word_count=word_count,
        est_duration_sec=est,
        indicator=indicator,
        structure_type=old_version.structure_type,
        structure_reason=old_version.structure_reason,
        timing_ok=1 if timing_ok else 0,
        created_by="user",
    )
    art.title = title
    art.content = full_text
    art.word_count = word_count
    art.est_duration_sec = est
    try:
        db.add(version)
        db.flush()
    except _IntegrityError:
        db.rollback()
        raise _HTTPException(status_code=409, detail="版本冲突，请刷新后重试")
    art.current_version_id = version.id
    if new_rows:
        db.add(PromptCard(article_version_id=version.id, segments=new_rows))
    db.commit()
    db.refresh(version)
    return version


def _prior_contents_excluding_self(db: OrmSession, art: Article) -> list[str]:
    """复用率基准（拍板②）：最近 20 篇其他已采纳/已发布稿的 current_version.content，排除自身。"""
    from app.core.config import settings as _settings
    from app.models import ArticleVersion as _AV

    rows = (
        db.query(_AV)
        .join(Article, _AV.article_id == Article.id)
        .filter(
            Article.profile_id == art.profile_id,
            Article.id != art.id,
            Article.status.in_(("adopted", "published")),
            Article.current_version_id == _AV.id,
        )
        .order_by(_AV.id.desc())
        .limit(_settings.reuse_compare_recent)
        .all()
    )
    return [v.content for v in rows]


def publish_article(db: OrmSession, user: User, article_id: int) -> Article:
    """标记已发布（拍板④）：仅 adopted→published；只改状态+published_at，不建版本不冻结。"""
    art = _own_article(db, user, article_id)
    if art.origin != "generated" or art.status != "adopted":
        raise HTTPException(status_code=409, detail="仅已采纳稿件可标记发布")
    art.status = "published"
    art.published_at = datetime.now()
    db.commit()
    return art


def article_refs(db: OrmSession, user: User, article_id: int) -> list[dict]:
    """P11 参考文章卡（拍板⑥⑦）：本稿来源 run 的全部快照 + 状态点。"""
    art = _own_article(db, user, article_id)
    if art.origin != "generated":
        raise HTTPException(status_code=409, detail="仅备选稿有参考文章（历史/竞品的引用见 usage）")
    if not art.run_id:
        return []
    from app.models import Snapshot as _Snapshot

    rows = db.query(_Snapshot).filter(_Snapshot.run_id == art.run_id).order_by(_Snapshot.id).all()
    out = []
    for snap in rows:
        src = db.get(Article, snap.article_id)
        changed = False
        if src is not None:
            changed = _normalize_text(src.content) != _normalize_text(snap.content_copy)
        out.append(
            {
                "snapshot_id": snap.id,
                "title": src.title if src is not None else "（素材已删）",
                "captured_at": snap.captured_at.isoformat(timespec="seconds"),
                "run_id": art.run_id,
                "ref_state": "changed" if changed else "same",
                "source_url": (src.source_url if src is not None else "") or "",
                "word_count": snap.word_count or 0,
            }
        )
    return out


def snapshot_detail(db: OrmSession, user: User, snapshot_id: int):
    """P18 快照页数据（拍板⑧）：title 为 join 素材行当前 title（快照未冻结标题）。"""
    from app.models import Snapshot as _Snapshot

    profile_id = _profile_id(db, user)
    snap = (
        db.query(_Snapshot)
        .join(Run, _Snapshot.run_id == Run.id)
        .filter(_Snapshot.id == snapshot_id, Run.profile_id == profile_id)
        .first()
    )
    if snap is None:
        raise HTTPException(status_code=404, detail="快照不存在")
    return snap
