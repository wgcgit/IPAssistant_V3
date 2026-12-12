"""FastAPI 应用入口。

模块按 PRD 分层（L0 账号 / L1 口径 / L2 输入 / L3 产出 / L4 过程）逐步补齐，
路由统一挂在 `app/api` 下；本文件只负责组装，不写业务。
"""
from fastapi import FastAPI

from app.core.config import settings


def create_app() -> FastAPI:
    app = FastAPI(title="IPAssistant V3.0", version="3.0.0")

    @app.get("/healthz")
    def healthz() -> dict:
        return {"status": "ok", "app": settings.app_name}

    # 路由注册位：账号 / 档案 / 语料库 / 选题 / 写稿 / 运行记录 ……
    return app


app = create_app()
