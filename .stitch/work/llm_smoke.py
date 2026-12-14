"""真机冒烟：OpenAICompatGateway 连通性（单次调用；key 从 V2 .env 读，不打印）。"""
import io
import sys
import time

sys.path.insert(0, r"D:\Software\ClaudeCodeProject\IPAssistant_V3\backend")
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")

# 从 V2 .env 取 key（仅进环境变量，不打印）
key = None
with io.open(r"D:\Software\ClaudeCodeProject\IPAssistant_V2\backend\.env", encoding="utf-8") as f:
    for line in f:
        if line.startswith("IPA_LLM_API_KEY="):
            key = line.split("=", 1)[1].strip()
if not key:
    print("FAIL 未找到 V2 的 IPA_LLM_API_KEY")
    sys.exit(1)

import os

os.environ["APP_LLM_API_KEY"] = key

from app.llm.gateway import LlmError, OpenAICompatGateway, extract_json_object

gw = OpenAICompatGateway()
t0 = time.time()
try:
    out = gw.chat(
        [
            {"role": "system", "content": "你是测试探针。只输出一个 JSON 对象：{\"ok\": true, \"model_echo\": <把用户的话原样放这里>}"},
            {"role": "user", "content": "ping"},
        ],
        temperature=0.0,
    )
    parsed = extract_json_object(out)
    print(f"PASS 连通 ok={parsed.get('ok')} 耗时={time.time() - t0:.1f}s 模型={gw.model}")
except LlmError as e:
    print(f"FAIL {e}")
    sys.exit(1)
