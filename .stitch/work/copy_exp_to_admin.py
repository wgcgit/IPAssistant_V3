"""把 zhanghang（profile 6）的 10 篇素材复制到 admin（profile 1），并给 admin 建 3 个类型标签。

为什么用 ORM 复制而不是 POST /api/articles：
- POST /api/articles 会**重新触发拆解调度**（每个 Run 节点都要调一次 LLM）⇒ 10 篇要重复花一次模型钱；
- 复制场景要的是「同样的内容 + 同样的拆解结果」，所以**连 deconstruct / metrics 一起原样搬**，
  走 DB 层更准确、更省。

幂等：同一 profile 下同标题已存在就跳过；类型按**名字**取（不同 profile 的 type_id 不可比）。
"""
import sys

from sqlalchemy import select

from app.db.session import SessionLocal
from app.models import Article, ArticleType, Profile, User

SRC_USERNAME = "zhanghang"   # 源账号
DST_USERNAME = "admin"       # 目标账号
# profile id 在本机/线上不一致 → 一律按用户名解析
TYPE_NAMES = ["科学认知", "健康提升", "身心健康"]
COPY_FIELDS = [
    "title", "content", "origin", "source_url", "account_name", "metrics",
    "word_count", "est_duration_sec", "deconstruct", "deconstruct_status",
    "status", "published_date",
]

db = SessionLocal()
try:
    def profile_of(username):
        u = db.query(User).filter_by(username=username).first()
        assert u, "用户不存在: %s" % username
        p = db.query(Profile).filter_by(user_id=u.id).first()
        assert p, "%s 没有档案" % username
        return p

    src_p = profile_of(SRC_USERNAME)
    dst_p = profile_of(DST_USERNAME)
    SRC_PROFILE_ID, DST_PROFILE_ID = src_p.id, dst_p.id
    print("  源 %s → profile %d | 目标 %s → profile %d"
          % (SRC_USERNAME, SRC_PROFILE_ID, DST_USERNAME, DST_PROFILE_ID))

    # 1) admin 的类型标签（按名字建，缺哪个建哪个）
    name_to_id = {}
    for name in TYPE_NAMES:
        t = db.query(ArticleType).filter_by(profile_id=DST_PROFILE_ID, name=name).first()
        if t is None:
            t = ArticleType(profile_id=DST_PROFILE_ID, name=name, status="active")
            db.add(t)
            db.flush()
            print("  新建类型标签: %s (id=%d)" % (name, t.id))
        name_to_id[name] = t.id

    # 2) 复制文章
    srcs = db.query(Article).filter_by(profile_id=SRC_PROFILE_ID).order_by(Article.id).all()
    srcs = [a for a in srcs if a.origin in ("history", "competitor")]
    copied, skipped = 0, 0
    for a in srcs:
        if db.query(Article).filter_by(profile_id=DST_PROFILE_ID, title=a.title).first():
            skipped += 1
            continue
        new = Article(profile_id=DST_PROFILE_ID, topic_id=None, script_no=None, run_id=None,
                      current_version_id=None, published_at=a.published_at)
        for f in COPY_FIELDS:
            setattr(new, f, getattr(a, f))
        # 类型按名字映射到 admin 名下的 type_id
        tname = a.type.name if a.type else None
        new.type_id = name_to_id.get(tname)
        db.add(new)
        db.flush()
        copied += 1
        print("  复制 id=%d → 新 id=%d | %s | 类型=%s | %d 字 | 拆解=%s"
              % (a.id, new.id, a.title[:20], tname, a.word_count, a.deconstruct_status))
    db.commit()

    # 3) 复核
    n_src = db.query(Article).filter_by(profile_id=SRC_PROFILE_ID).filter(
        Article.origin.in_(("history", "competitor"))).count()
    n_dst = db.query(Article).filter_by(profile_id=DST_PROFILE_ID).count()
    print("  → 源(profile %d) %d 篇 / 目标(profile %d) %d 篇 | 本次复制 %d、跳过 %d"
          % (SRC_PROFILE_ID, n_src, DST_PROFILE_ID, n_dst, copied, skipped))
    # 逐篇内容 sha256 比对
    import hashlib
    diff = 0
    for a in srcs:
        d = db.query(Article).filter_by(profile_id=DST_PROFILE_ID, title=a.title).first()
        if not d or hashlib.sha256((a.content or "").encode()).hexdigest() != hashlib.sha256((d.content or "").encode()).hexdigest():
            diff += 1
    print("  → 内容 sha256 不一致: %d 篇" % diff)
finally:
    db.close()
