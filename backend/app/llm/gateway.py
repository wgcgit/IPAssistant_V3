"""LLM gateway（约定文档 §2：供应商必须可换，LLM 调用收敛在此模块，禁散落调用）。

当前供应商 = MiniMax（api.minimaxi.com，OpenAI 兼容 chat/completions）。
服务层只依赖 `Gateway` 协议与 `LlmError`；换供应商=改配置（base_url/model/key），必要时新增实现。
"""
import json
import time
from typing import Any, Protocol

import httpx

from app.core.config import settings


class LlmError(RuntimeError):
    """LLM 调用失败（网络/HTTP/响应缺内容）。重试耗尽后抛出。"""

    def __init__(self, message: str, *, status: int | None = None) -> None:
        super().__init__(message)
        self.status = status


class Gateway(Protocol):
    def chat(self, messages: list[dict[str, str]], *, temperature: float = 0.3) -> str:
        """返回模型文本输出；失败抛 LlmError。"""
        ...


def extract_json_object(text: str) -> dict[str, Any]:
    """从模型输出中提取第一个 JSON 对象（容忍 ```json 围栏、<think> 推理块与前后闲话）。

    解析失败抛 ValueError（调用方负责喂回模型重试）。
    """
    cleaned = text.strip()
    # 推理型模型（M3/M2.x）会把思考过程写进正文：先整段剥掉 <think>…</think>
    if "</think>" in cleaned:
        cleaned = cleaned.split("</think>")[-1].strip()
    if "<think>" in cleaned:
        cleaned = cleaned.replace("<think>", "").strip()
    if cleaned.startswith("```"):
        # 去掉 ```json / ``` 围栏
        first_newline = cleaned.find("\n")
        if first_newline != -1:
            cleaned = cleaned[first_newline + 1:]
        if cleaned.rstrip().endswith("```"):
            cleaned = cleaned.rstrip()[:-3]
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise ValueError("输出中没有 JSON 对象")
    return json.loads(cleaned[start : end + 1])


class OpenAICompatGateway:
    """OpenAI 兼容协议实现（当前 = MiniMax；旧智谱/其它兼容服务同样适用）。"""

    def __init__(self, base_url: str | None = None, api_key: str | None = None, model: str | None = None) -> None:
        self.base_url = (base_url or settings.llm_base_url).rstrip("/")
        self.api_key = api_key or settings.llm_api_key
        self.model = model or settings.llm_model
        if not self.api_key:
            raise LlmError("未配置 LLM API key（APP_LLM_API_KEY）")

    def chat(self, messages: list[dict[str, str]], *, temperature: float = 0.3) -> str:
        payload = {
            "model": self.model,
            "messages": messages,
            "temperature": temperature,
            # 长结构化输出（8 张选题卡）必须显式给上限，否则可能撞上服务端默认被截断
            "max_tokens": settings.llm_max_tokens,
        }
        last_error: Exception | None = None
        for attempt in range(settings.llm_max_retries + 1):
            if attempt:
                time.sleep(min(2 ** (attempt - 1), 4))  # 指数退避 1s/2s/4s
            try:
                with httpx.Client(timeout=settings.llm_timeout_seconds) as client:
                    resp = client.post(
                        f"{self.base_url}/chat/completions",
                        headers={"Authorization": f"Bearer {self.api_key}"},
                        json=payload,
                    )
            except httpx.HTTPError as exc:
                last_error = exc
                continue
            if resp.status_code >= 500 or resp.status_code == 429:
                last_error = LlmError(f"LLM 服务暂不可用（HTTP {resp.status_code}）", status=resp.status_code)
                continue
            if resp.status_code >= 400:
                # 4xx 是请求问题，重试无意义，直接失败
                raise LlmError(f"LLM 请求被拒绝（HTTP {resp.status_code}）", status=resp.status_code)
            try:
                content = resp.json()["choices"][0]["message"]["content"]
            except (KeyError, IndexError, ValueError) as exc:
                last_error = exc
                continue
            if not isinstance(content, str) or not content.strip():
                last_error = LlmError("LLM 返回了空内容")
                continue
            return content
        raise LlmError(f"LLM 调用失败（已重试 {settings.llm_max_retries} 次）：{last_error}")
