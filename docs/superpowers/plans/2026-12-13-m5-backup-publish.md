# M5 实施计划 · 备选库与发布回流

| 项 | 内容 |
|---|---|
| 规格 | `docs/superpowers/specs/2026-12-13-m5-backup-publish-design.md`（两轮评审定稿；拍板①–⑯） |
| 交付形态 | 垂直切片：修订/发布/快照/refs/rerun API + P10/P11/P18/P19/P20 五页 + P09/P15/P16/P04/壳增强 |
| 验收映射 | §7-6/7/8/16 |
| 状态 | 进行中 |

## Task 1 · 基座（迁移 0005 + API 扩展）✅（445f2bd）
- [x] 迁移 0005：`articles.run_id INTEGER NULL`（无 FK，先例 topic_id；up-down-up 双循环验证）
- [x] ORM：Article.run_id；package 落库（script_run_service._package_one）同事务回填 run_id
- [x] article_service 扩展：`revise_article`（拍板①②③：段数校验/标签继承/指标本地重算/卡继承重算/UNIQUE 冲突 409）、`publish_article`（拍板④：状态机+published_at）、`article_refs`（拍板⑥⑦）、`snapshot_detail`
- [x] schema 扩展：ArticleListItem 追加 display_no/version_no/topic_id（origin=generated 行填充）；RevisionIn/RefsOut/SnapshotOut
- [x] articles 路由：POST /{id}/revisions、POST /{id}/publish、GET /{id}/refs、GET /api/snapshots/{id}
- [x] runs 路由：POST /api/runs/{id}/rerun（拍板⑨）；list_runs 追加 node_statuses（按页批量查 node_log）
- [x] list_articles 口径两改：origin=generated 默认滤 {adopted,published}（拍板⑤）；origin=history 并入 published generated（拍板④）
- [x] topics/{id} generated_articles 填充（拍板⑬：display_no/version_no/word_count/est/status/updated_at）

## Task 2 · 后端测试 ✅（117 绿，含于 445f2bd）
- [x] 规格 §5 后端 10 组逐条（修订链 §7-7 内容哈希/指标重算断言、§7-16 发布+历史并入、refs 两态、rerun 四态、node_statuses）
- [x] 全量 pytest 回归（基线 110 → 预期 +12 左右）

## Task 3 · 前端五页 + 增强 ✅（75f95f8）
- [x] api client/types：revisions/publish/refs/snapshot/rerun、RunListItem.node_statuses、ArticleListItem 新三键、RunArticlesResponse 不动
- [x] P10 /backup（表格+说明行+发布二次确认弹层+行灰化+四操作入口）
- [x] P11 /backup/:id（只读态/修订态、右栏信息+指标红绿+版本列表+参考文章卡两态点+三格分析、吸底保存为新版本）
- [x] P18 /snapshots/:id（面包屑/黄条/只读/外链置灰/返回）
- [x] P19 /articles/:id/card（元信息条/六行表/导出 Markdown/复制全文/打印 @media print）
- [x] P20 /runs（表格+node_statuses 方块行+抽屉+?run= 自动开+产物区两态+复用快照重跑跳转）
- [x] P09 增强：已生成稿件列表/查看来源运行 /runs?run=/快照 Chip → P18
- [x] P15：同化弹层 adopted+published、标区分；?claim= 参数回填（claim 优先）
- [x] P16：排队提示行；claim 超时候选重开按钮
- [x] P04：generated 行「备选稿」徽标+拆解列「—」+行点击 → /backup/:id
- [x] 壳：侧栏「备选文章」「运行记录」两 NavLink；App.tsx 五条路由

## Task 4 · 前端测试 ✅（vitest 34/34 + build 0 错，75f95f8）
- [x] 规格 §5 vitest 10 组（m5.test.tsx 新建；m4.test.tsx 同化断言与 P16 覆盖同步更新）
- [x] tsc + build 零错

## Task 5 · 真机走查 ✅（42/42 + 重启持久 10/10，库已重置）
- [x] 真机一轮：预置采纳稿（真 LLM 写稿一轮采纳 A）→ P10 → P11 参考文章卡 → P18 → 修订 v2 指标刷新 → P19 导出 Markdown → 标记已发布 → P04 并入 → P20 重跑 topic run → 重启持久 → 截图 `m4-walkthrough` 同级 `m5-walkthrough/` → 库重置出厂

## Task 6 · 收尾 ✅
- [x] 全量 pytest 119 + build 0 错 + vitest 34；提交（骨架卡兜底 f4df4b4）；本计划回填；RESUME-dev.md 与项目记忆更新（见「已完成追加：M5」）
