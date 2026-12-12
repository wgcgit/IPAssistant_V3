# 开发断点 · IPAssistant_V3 superpowers 建设期（2026-12-13 更新）

用户授权 20 小时无人值守自主推进（「所有判断按推荐选项，直到任务完成」）。
工程口径唯一来源 `docs/技术实现约定.md`；模块序 M1→M6，每模块 spec→评审→plan→实现→测试→真机→提交。

## 已完成

- **M1 账号与档案** ✅（85eac45…5ef16ba 三笔）：pytest 32 / vitest 6 / tsc 0 错 / 真机走查 13+2 PASS；
  dev 库已重置出厂态（admin/admin123456789 + must_change_pwd）；走查脚本 `.stitch/work/m1_walkthrough.mjs`（playwright 装在本目录 node_modules，Edge channel）。
- **LLM gateway 先行** ✅（c381ad3）：智谱 glm-4.6 拍板落地，单测 7 例 + 真机冒烟 1.8s 连通（llm_smoke.py，key 复用 V2 IPA_LLM_API_KEY，不打印不入库）。

## 已完成追加：M2 语料库（2026-12-13，a60773c + 937c4de）

- 规格两轮评审 ✅；后端（迁移0002/类型与文章API/拆解异步执行模型）+ 前端 P03–P07 + 真机走查 13+2 全 PASS（真 LLM 拆解跑通：历史六格×2、竞品四层×1）。
- 测试基线：pytest 56 / vitest 11 / build 0 错。dev 库已重置出厂态；两 dev 服务已停。
- 踩坑已记进项目记忆（MySQL FK 索引 / identity map / LLM 重试带上下文 / Playwright confirm / label 星号）。

## 进行中：M3 选题 Run 层

- 规格待写（8 节点 + gate1 人在环 + snapshot 表首次落地 + 待采集清单 + P08/P09）。

## 后续队列

- M4 写稿 Run 层（8 节点 + gate1 人在环 + snapshot 表首次落地 + 待采集清单）
- M4 写稿 Run 层（6 节点 + A/B 强制异构 + article_version 表）
- M5 备选库与发布回流（提词卡/快照页/运行记录/标记已发布）
- M6 工作台首页与设置收尾（P00 + P21 + display_name 未决项拍板）

## 本机关键操作备忘

- 起后端：`cd backend && uv run uvicorn app.main:app --port 8000`（**不热重载**，改码先杀旧进程）
- 起前端：`cd frontend && npm run dev`（5173，代理 /api→8000）
- 全量 pytest：前台 ~20s（M1 规模）；大量用例后仍建议后台+写文件
- 重置 dev 库：alembic downgrade base && upgrade head（重置后重启 uvicorn 让 bootstrap 重建 admin）
