"""LLM gateway 单元测试（不联网，httpx MockTransport 在网关层不可注入——

OpenAICompatGateway 直接用 httpx.Client，这里以 monkeypatch httpx.Client 的方式注入假响应；
协议层行为（重试/退避/错误分类）与 JSON 提取是测试重点。
"""
import json

import httpx
import pytest

from app.llm.gateway import LlmError, OpenAICompatGateway, extract_json_object


def _patch_http(monkeypatch, handler):
    """把 OpenAICompatGateway 里的 httpx.Client 换成走 MockTransport 的客户端。"""

    class FakeClient(httpx.Client):
        def __init__(self, **kwargs):
            super().__init__(transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr("app.llm.gateway.httpx.Client", FakeClient)


def _gateway(monkeypatch, retries: int = 0) -> OpenAICompatGateway:
    from app.core.config import settings

    monkeypatch.setattr(settings, "llm_max_retries", retries, raising=False)
    return OpenAICompatGateway(base_url="https://fake.example", api_key="test-key", model="glm-test")


def test_chat_success(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["Authorization"] == "Bearer test-key"
        return httpx.Response(
            200, json={"choices": [{"message": {"content": "好的，这是结果"}}]}
        )

    _patch_http(monkeypatch, handler)
    assert _gateway(monkeypatch).chat([{"role": "user", "content": "hi"}]) == "好的，这是结果"


def test_chat_retries_on_500_then_succeeds(monkeypatch):
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        if calls["n"] == 1:
            return httpx.Response(500, json={"error": "boom"})
        return httpx.Response(200, json={"choices": [{"message": {"content": "ok"}}]})

    _patch_http(monkeypatch, handler)
    assert _gateway(monkeypatch, retries=2).chat([{"role": "user", "content": "hi"}]) == "ok"
    assert calls["n"] == 2


def test_chat_no_retry_on_4xx(monkeypatch):
    calls = {"n": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        return httpx.Response(401, json={"error": "bad key"})

    _patch_http(monkeypatch, handler)
    with pytest.raises(LlmError) as exc_info:
        _gateway(monkeypatch, retries=3).chat([{"role": "user", "content": "hi"}])
    assert calls["n"] == 1  # 4xx 不重试
    assert exc_info.value.status == 401


def test_chat_exhausts_retries_on_network_error(monkeypatch):
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("down")

    _patch_http(monkeypatch, handler)
    with pytest.raises(LlmError):
        _gateway(monkeypatch, retries=1).chat([{"role": "user", "content": "hi"}])


def test_extract_json_object_plain():
    assert extract_json_object('{"a": 1}') == {"a": 1}


def test_extract_json_object_with_fence_and_prose():
    text = '好的，以下是分析：\n```json\n{"layers": {"hook": "x"}, "missing": []}\n```\n请查收'
    assert extract_json_object(text) == {"layers": {"hook": "x"}, "missing": []}


def test_extract_json_object_invalid_raises():
    with pytest.raises(ValueError):
        extract_json_object("完全没有结构化内容")


def test_extract_json_object_strips_think_block():
    """推理型模型（M3/M2.x）会把 <think>…</think> 写进正文：必须剥掉再取 JSON。"""
    text = '<think>We need output JSON only. Hook: {"layers": {"hook": "草稿"}}\n</think>\n\n{"layers": {"hook": "正式"}, "missing": []}'
    assert extract_json_object(text) == {"layers": {"hook": "正式"}, "missing": []}


def test_chat_payload_has_max_tokens(monkeypatch):
    """长结构化输出（8 张选题卡）必须显式带 max_tokens，防服务端默认上限截断。"""
    from app.core.config import settings

    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["payload"] = json.loads(request.content.decode("utf-8"))
        return httpx.Response(200, json={"choices": [{"message": {"content": "{}"}}]})

    monkeypatch.setattr(settings, "llm_max_tokens", 16384, raising=False)
    _patch_http(monkeypatch, handler)
    _gateway(monkeypatch).chat([{"role": "user", "content": "hi"}])
    assert seen["payload"]["max_tokens"] == 16384
    assert seen["payload"]["model"] == "glm-test"
