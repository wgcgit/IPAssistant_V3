"""集中配置。

原则（PRD §3.5 / §8）：阈值类参数（3.6 / ±5% / 30 字 / 20% 等）一律集中配置，
不写死在业务代码里；后续在这里以字段形式逐个落位。
"""
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_prefix="APP_", extra="ignore")

    app_name: str = "IPAssistant V3.0"
    # MySQL 9；本机开发库由 scripts/setup-local-db.ps1 拉起（V3 专用账号 ipa_v3，与 V2 的 ipa 库并存）
    database_url: str = "mysql+pymysql://ipa_v3:ipa_v3_dev_pw@127.0.0.1:3306/ipassistant_v3?charset=utf8mb4"
    # 会话 token 有效期（PRD §4.1：24h）
    session_token_ttl_hours: int = 24
    # 登录锁（PRD §3.5：连错 5 次锁 10 分钟）
    login_max_failures: int = 5
    login_lock_minutes: int = 10


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
