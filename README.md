# IPAssistant V3.0 · 口播播主助手

小红书口播类账号的选题 → 写稿 → 发布回流闭环工具。本仓库是 V3 的全新基线（不基于 V1/V2 代码）。

## 文档（唯一事实来源，按此顺序读）

| 文档 | 说明 |
|---|---|
| `docs/用户手册.md` | **面向使用者的操作手册（小白版）**——从注册到发布回流的完整流程 + 八种口播结构对照 |
- [部署手册.md](docs/部署手册.md) — 生产部署（阿里云 47.99.75.62，子路径 /v3/）
| `IPAssistant_V3.0_PRD.md` | 产品需求（V3.0 修订 3）：实体模型、双通道参考、快照机制、评分与闸门、19 条验收标准 |
| `IPAssistant_V3.0_页面详细描述_Stitch.md` | 22 屏逐屏规格 + 全局设计基调 + 附录 A/B 验收清单（V3.0-UX-02） |
| `IPAssistant_V3.0_线框.html` | 21 屏低保真线框（结构基准） |
| `docs/技术实现约定.md` | 技术栈与已拍板工程决策（开发必读） |
| `docs/superpowers/` | 实施计划（plans/）与规格（specs/） |

## UI 基线

- **Stitch 项目**（PROJECT_DESIGN，API 可写）：`projects/1829072604663856110`，设计系统 `assets/5daadafe63a44e57862591b05bea93bd`「ScriptDesk Admin」
- 本地逐屏 HTML + 截图：`.stitch/designs/`（P00–P21，共 26 份；生成/修改管线在 `.stitch/work/`）
- 网页端同名 DESIGN_V2 项目为只读参考（其中放有一份 DESIGN.md 设计说明节点），勿在此项目上期待 API 生成

## 技术栈

后端 FastAPI + SQLAlchemy 2 + Alembic + MySQL 9（uv 管理，Python ≥3.12）；前端 React 18 + Vite + TypeScript + Tailwind 3。无向量检索（素材一律人工粘贴 + 快照保证可追溯）。

## 目录

```
backend/    FastAPI 应用 + Alembic 迁移 + pytest
frontend/   React SPA（Vite + TS + Tailwind）
docs/       技术约定与 superpowers 规格/计划
.stitch/    designs/ 为 UI 基线；work/ 为出图管线脚本与断点（RESUME.md）
```
