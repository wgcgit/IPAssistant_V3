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
    # LLM gateway（2026-12-14 起：MiniMax MiniMax-M4，OpenAI 兼容；key 只进本机 .env，不进仓库）
    llm_base_url: str = "https://api.minimaxi.com/v1"
    llm_model: str = "MiniMax-M3.1-Flash"
    llm_api_key: str = ""
    llm_timeout_seconds: float = 600.0
    llm_max_retries: int = 2  # 网络类错误重试次数（指数退避）；解析错误的重试在服务层
    llm_max_tokens: int = 16384  # 长结构化输出上限（8 张选题卡的 JSON 约 2k tokens，显式给上限防服务端默认截断）
    # ---- M3 选题 Run 阈值（PRD §3.4/§3.5，全部集中可调，不写死在业务代码）----
    score_weights_pain: float = 0.3
    score_weights_diff: float = 0.3
    score_weights_talk: float = 0.2
    score_weights_hook: float = 0.2
    topic_score_threshold: float = 3.6   # 落库门槛：总分 ≥ 3.6
    topic_diff_threshold: int = 3        # 且 差异度 ≥ 3
    topic_cards_min: int = 8             # 本轮卡数范围 8–12；<6 整轮失败、6–7 partial
    topic_cards_max: int = 12
    topic_cards_fail_below: int = 6
    generate_max_rounds: int = 3         # 结构不合格重试 ≤3 遍（每遍真实调用）
    node_max_retries: int = 3            # 节点语义层重试上限（gateway 内部网络重试不计入）
    negative_samples_max: int = 20       # 驳回负样本注入上限
    avoid_published_max: int = 50        # 已发布避让清单注入上限（验收优化评审建议：随语料增长防 token 膨胀）
    title_max_len: int = 30              # 标题方向单条上限
    competitor_low_confidence_below: int = 3  # 竞品 <3 篇标 low_confidence 照跑
    pain_count_min: int = 5              # deconstruct_audience 痛点条数区间
    pain_count_max: int = 8
    cluster_count_min: int = 2           # cluster_demand 簇数区间
    cluster_count_max: int = 4
    # ---- M4 写稿 Run 阈值（PRD §3.5/§4.5，集中可调）----
    timing_ok_band: float = 0.05         # 时长达标区间 ±5%（内不调模型）
    timing_rewrite_deviation: float = 0.25  # 首稿偏离 >25% 退回 colloquial 重写
    timing_max_rewrites: int = 2         # 重写上限；仍不达标 → 最接近版本 + 未达标标
    colloquial_max_rewrites: int = 2     # 口语初稿结构残缺整遍重试上限
    sentence_overrun_max: float = 0.2    # 单句超标率 >20% 强制改写
    formal_words_max_hits: int = 3       # 书面词命中 ≥3 退回
    reuse_rate_max: float = 0.3          # 模板句复用率 >30% 不放行
    reuse_compare_recent: int = 20       # 复用率比对的最近已采纳稿数
    claim_wait_seconds: int = 900        # claim 二选一等待上限（Event 分片等待）
    script_duration_min: int = 30        # 目标时长范围（自定义）
    script_duration_max: int = 300
    script_structure_types: list[str] = [
        "痛点反转型", "亲历复盘型", "清单盘点型", "对比打脸型",
        "反常识论证型", "教程步骤型", "故事案例型", "问答对话型",
    ]


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
