# 开发断点 · IPAssistant_V3 superpowers 建设期（2026-12-13 更新）

用户授权 20 小时无人值守自主推进（「所有判断按推荐选项，直到任务完成」）。
工程口径唯一来源 `docs/技术实现约定.md`；模块序 M1→M6，每模块 spec→评审→plan→实现→测试→真机→提交。

## 已完成

- **M1 账号与档案** ✅（85eac45…5ef16ba 三笔）：pytest 32 / vitest 6 / tsc 0 错 / 真机走查 13+2 PASS；
  dev 库已重置出厂态（admin/admin123456789 + must_change_pwd）；走查脚本 `.stitch/work/m1_walkthrough.mjs`（playwright 装在本目录 node_modules，Edge channel）。
- **LLM gateway 先行** ✅（c381ad3）：智谱 glm-4.6 拍板落地，单测 7 例 + 真机冒烟 1.8s 连通（llm_smoke.py，key 复用 V2 IPA_LLM_API_KEY，不打印不入库）。

## 进行中：M2 语料库

- 规格：`docs/superpowers/specs/2026-12-13-m2-corpus-design.md` 已写，**评审子代理进行中**（结果未回）。
- 评审通过后：写 plan（plans/2026-12-13-m2-corpus.md）→ 迁移 0002（article_type + article，TEXT/ENUM 口径见规格 §3）→ 后端 → 前端 P03–P07 + 壳启用语料库 → 真机走查（含真 LLM 拆解一次）。

## 后续队列

- M3 选题 Run 层（8 节点 + gate1 人在环 + snapshot 表首次落地 + 待采集清单）
- M4 写稿 Run 层（6 节点 + A/B 强制异构 + article_version 表）
- M5 备选库与发布回流（提词卡/快照页/运行记录/标记已发布）
- M6 工作台首页与设置收尾（P00 + P21 + display_name 未决项拍板）

## 本机关键操作备忘

- 起后端：`cd backend && uv run uvicorn app.main:app --port 8000`（**不热重载**，改码先杀旧进程）
- 起前端：`cd frontend && npm run dev`（5173，代理 /api→8000）
- 全量 pytest：前台 ~20s（M1 规模）；大量用例后仍建议后台+写文件
- 重置 dev 库：alembic downgrade base && upgrade head（重置后重启 uvicorn 让 bootstrap 重建 admin）
