"""FastAPI 应用入口。

模块按 PRD 分层（L0 账号 / L1 口径 / L2 输入 / L3 产出 / L4 过程）逐步补齐，
路由统一挂在 `app/api` 下；本文件只负责组装，不写业务。
"""
from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI

from app.bootstrap import ensure_initial_admin
from app.core.config import settings
from app.db.session import SessionLocal
from app.services import deconstruct_service, topic_run_service

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    deconstruct_service.bind_session_factory(SessionLocal)  # worker 线程用真会话工厂
    topic_run_service.bind_session_factory(SessionLocal)
    db = SessionLocal()
    try:
        ensure_initial_admin(db)  # 幂等：已存在则跳过
        healed = deconstruct_service.reset_running_on_startup(db)
        healed_runs = topic_run_service.reset_running_on_startup(db)
        if healed:
            logger.info("启动自愈：%s 篇文章的拆解状态从 running 重置为 failed", healed)
        if healed_runs:
            logger.info("启动自愈：%s 个运行中的 Run 重置为 failed(service_restart)", healed_runs)
    finally:
        db.close()
    yield


def create_app() -> FastAPI:
    app = FastAPI(title="IPAssistant V3.0", version="3.0.0", lifespan=lifespan)

    @app.get("/healthz")
    def healthz() -> dict:
        return {"status": "ok", "app": settings.app_name}

    # 路由注册：L0 账号与档案 + L1/L2 类型与语料 + L3 选题/写稿 Run + M5 快照
    from app.api import (
        admin_users,
        article_types,
        articles,
        auth,
        misc,
        profile,
        runs,
        script_runs,
        snapshots,
        topics,
    )

    app.include_router(auth.router)
    app.include_router(profile.router)
    app.include_router(admin_users.router)
    app.include_router(article_types.router)
    app.include_router(articles.router)
    app.include_router(runs.router)
    app.include_router(topics.router)
    app.include_router(script_runs.router)
    app.include_router(snapshots.router)
    app.include_router(misc.router)
    return app


app = create_app()
