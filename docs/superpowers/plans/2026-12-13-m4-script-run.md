# M4 实施计划 · 写稿 Run 层

| 项 | 内容 |
|---|---|
| 规格 | `docs/superpowers/specs/2026-12-13-m4-script-run-design.md`（两轮评审：一 ❌5 项→修、二 ❌3 处文字→修后定稿；拍板①–⑰） |
| 交付形态 | 垂直切片：6 节点编排（A/B）+ gate2 裁决 API + P15/P16/P17 + 壳与入口 |
| 验收映射 | §7-5/6/9/10/11 + §7-16 说明属 M5 |
| 状态 | 已交付（2026-12-13） |

## Task 1 · 基座 ✅
- [x] 迁移 0004：article_versions（UNIQUE(article_id,version_no) 兼作 FK 索引）+ prompt_cards（version CASCADE）+ articles.script_no 补列；up-down-up 双循环验证
- [x] ORM：ArticleVersion/PromptCard + Article.versions 反向关系 + Article.script_no
- [x] script_templates：八结构×六段配比常量 + segments_for 默认回退
- [x] script_metrics：句切分/超标率/书面词/复用率/时长/偏离（6 用例）
- [x] config 12 键（拍板⑰清单）；run_common 共享件（素材校验+快照定格），topic 编排器已切换（回归 95 绿）

## Task 2 · 6 节点编排器 ✅
- [x] `app/services/script_run_service.py`：注入点同 M3；start_script_run（校验 topic 库内三态/素材归属/duration 30–300/structure 枚举；claim 默认回填 topic.claim、force_model_claim ④ opt-in；建快照；topic→generating）
- [x] 节点 1–6 串行（A/B 双份在节点内）；node_log 每节点一行、output_ref 含 a/b 摘要；result 增量键（claim/structures/drafts/timing/compliance/articles/discarded_blocked）
- [x] claim：①② 直接采纳不调模型；④ opt-in 问单一主张；两候选 → blocked+Event 分片等待（claim_wait_seconds，检查取消/选择/超时）→ claim-choice 唤醒从 structure 续跑
- [x] structure：A 指定或模型选+理由；B 强制异构（相同 → 重试反馈）；枚举外 → 默认模板+low_confidence
- [x] colloquial：六段口语稿；段数≠6/空段 → 整遍重试 ≤2；prompt 固定要素（主张/模板/习惯/few-shot/论点黑名单/竞品骨架/负样本⑧/目标字数区间）
- [x] timing：本地重算；±5% 过；>25% 退回重写 ≤2；5–25% 校准 1 次；仍不达标 → 最接近版 timing_ok=0
- [x] compliance：门① casefold → 篇 blocked（risks 带「系统判的」）；门② 三指标 → 改写 1 次判改写后份 → 仍不过 failed(compliance_fail)
- [x] package：{title, prompt_card 六行} → article(draft)+version v1+card 单篇单事务；script_no 同事务 max+1；card 失败 → rows=[] 待重算
- [x] 终态：两 blocked → run blocked(不落库)；一 blocked → partial；否则 success；topic 回启动前状态（拍板⑨）

## Task 3 · API 层 ✅
- [x] schemas：ScriptRunStartIn/RunArticlesOut/ArticleVersionOut 等
- [x] `app/api/script_runs.py`：POST /api/script-runs（202）、POST /api/runs/{id}/claim-choice（等待中有效否则 409）、GET /api/runs/{id}/articles
- [x] articles adopt/reject：draft→adopted+topic 计数回写；reject ≥10 字/非 draft 409/删行+rejection(script)
- [x] GET /api/articles/{id} origin=generated 追加 version 块（含 hits/prompt_card）
- [x] main.py 挂路由

## Task 4 · 后端测试 ✅
- [x] 规格 §7 后端 17 组逐条（script_helpers 同步注入；claim 等待用 claim_wait_seconds 调小 + 线程化 _submit 桩）——落地 14 用例覆盖全部组；全量 109 绿。测试揪出并修掉三处实现缺口：ctx 键与节点名互踩（claim 字符串被节点输出字典覆写、timing/compliance 套错层）、启动自愈不回退 generating 的 topic（拍板⑨ 规则补进 reset_running_on_startup）、素材双空未标 low_confidence（拍板⑫）

## Task 5 · 前端 ✅
- [x] api client 扩 script-runs/claim-choice/run articles/adopt/reject；types 补 M4 接口
- [x] P15 输入页（选题弹层选择器/主张回填可编辑+重新立主张勾选/时长分段+自定义钳制/结构 9 卡/参考双弹层/口径 ≤100/成本 7–15）
- [x] P16 运行页（六节点列/双栏稿位随节点填充/timing 红条/compliance 橙条/claim 二选一面板/终态跳 P17/CTA 映射）
- [x] P17 裁决页（共用主张条/双栏六段+指标同行/栏底成对按钮/未通过项摘要/驳回弹层/导出置灰 M5）
- [x] 壳：写稿工作台启用；P08/P09「用它写稿」接 ?topic=；vitest 5 组（m4.test 8 用例全过，m3 两处置灰断言适配启用态；build+tsc 零错）

## Task 6 · 真机走查 ✅
- [x] 真机一轮（模型随机+120s+1 历史 1 竞品）→ P16 → P17 采纳 A 驳回 B → P08 已生成 1 篇 → 重启持久 → 截图 `m4-walkthrough/` → 库重置。
  真 LLM（glm-4.6）实际产物：两篇=反常识论证型/亲历复盘型（附理由）、560/573 字、120s/123s 达标、超标率 20%/0%、复用率 0/0；
  S-001 采纳、S-002 驳回归档；重启持久 4/4 PASS。
  **走查揪出真 bug 一枚**：驳回带 prompt_card 的稿件 500（MySQL 1048，ORM 把 article_version_id 置 NULL）——
  已修（cascade+passive_deletes+SQLite FK pragma 同语义）并补回归用例；另有 P17 缺栏文案区分被拦/已驳回。
  脚本 `.stitch/work/m4_walkthrough.mjs` + `m4_walkthrough_resume.mjs` + `m4_restart_check.mjs`。

## Task 7 · 收尾 ✅
- [x] 全量 pytest 110 + build 0 错 + vitest 24；提交；本计划回填
