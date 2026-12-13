# M5 设计规格 · 备选库与发布回流（P10/P11/P18/P19/P20 + 修订 v2 + 标记已发布 + 复用快照重跑）

| 项 | 状态 |
|---|---|
| 状态 | 定稿（两轮评审收口，见 §9） |
| PRD 对应 | §2.4 状态机（adopted/published 均可修订）、§3.2 快照与版本全节、§4.3.4 备选文章库、§4.3.5 备选选题库（详情稿件列表）、§4.5.4 采纳驳回与修订、§4.6 运行记录；验收 §7-6/7/8/16 |
| 页面对应 | P10 备选文章库 / P11 备选文章详情 / P18 快照页 / P19 提词卡 / P20 运行记录；P09 增强（稿件列表真数据+来源运行+快照 Chip）、P15 同化弹层扩展、P16 排队提示与候选重开、P04 历史文章视图并入 |
| 上游依赖 | M1（认证/档案隔离）、M2（article CRUD/字数口径/snapshot 冻结）、M3（run/node_log/snapshot 基座、topics API）、M4（article_version/prompt_card/script_no、script_run_service、P15 同化弹层已含备选稿） |
| 本模块迁移 | 0005：`articles.run_id INTEGER NULL` 补列（写稿 run 回填，P11/P18 参考文章链路靠它定位快照集；downgrade 对称删列）。**无新表**——article_version/prompt_card/snapshot 全部 M3/M4 已建 |

## 0. 范围与边界

**做**：迁移 0005（articles.run_id，无 FK 纯整型可空列，见拍板⑦）；修订 API（手改整篇 → 新版本 + 本地重算指标，D4 不调模型）；标记已发布 API（含 published_at 落值，见拍板④）+ 历史文章视图并入 published generated（验收 §7-16 实体唯一）；快照详情 API + P18 只读页；P11 参考文章卡（快照状态点：原文已改黄/一致绿）；P10 列表页 + 二次确认弹层；P19 提词卡页（六行表 + 导出 Markdown/复制全文/打印优化）；P20 运行记录（表格 + 详情抽屉 + 复用输入快照重跑 + 列表行节点状态列）；P09 已生成稿件列表真数据 + 「查看来源运行」接 P20 抽屉 + 对标引用快照 Chip 接 P18；P15 同化弹层扩 adopted→adopted+published（拍板⑤）；P16 排队提示（拍板⑮）与 claim 超时带候选重开（拍板⑯）；侧栏加「备选文章」「运行记录」两入口。

**不做（留后续）**：局部段落重跑 colloquial/timing（PRD §4.5.4 提及但 P11 页面描述无此 UI——见 §8 开口问题 1）；admin 全用户 Run 成本汇总（P21，M6）；高危类型人工放行 + P19 页脚风险条（类型卡二期启用后才有数据来源，本期 P19 页脚恒不出现）；快照 180 天清理（PRD §8 风险措施，运维面非功能面）；版本切换对比视图（PRD 未要求，本期版本列表仅展示当前高亮）。

## 1. 本模块拍板

**① 修订=整篇手改，恰六段**：P11 修订态=标题单行 + 正文多行文本域（段落间空行分隔），保存要求按空行拆出**恰 6 段**（≠6 → 422「口播稿为六段结构，请按空行分六段」），段标签按顺序继承旧版本六段标签；structure_type/structure_reason 原样继承旧版；**全程不调模型**（D4）。

**② 新版本指标全本地重算**：word_count/est_duration_sec 系统重算；indicator 六键重算——sentence_overrun_rate（档案 max_sentence_len）、formal_word_hits、reuse_rate（比对最近 reuse_compare_recent(20) 篇**其他**已采纳/已发布稿的 current_version.content，排除自身）、timing 目标时长=来源写稿 run 的 input_snapshot.duration_sec（run 行永不删除；仅在 run_id 为 NULL 的防御口径下取不到 → timing_ok=1、deviation=0）、hits=按 M4 compliance 门①同款 casefold 重查（禁词/敏感话题 vs 新正文+主张），rewritten 恒 false（本期修订无模型参与，不产生「模型说的」条目）。

**③ prompt_card 修订策略**：新版本卡继承旧版卡的模型文案字段（first_prompt/breath/emphasis/换气点），seconds/cumulative 按旧版 structure 六段配比 × 新目标时长本地重算；旧版无卡 → 新版 rows=[]（待重算标，同 M4 拍板⑦兜底）。理由：卡的文案是 M4 package 的模型产物，修订不调模型则不可再生，只能继承+重算时间列。

**④ 标记已发布（验收 §7-16）**：仅 `adopted → published`（draft/published → 409「仅已采纳稿件可标记」）；只改 status + `published_at=now()`（article.published_at 列 M1 建表已备、M2 留有 touch_published_at 占位——本期接上），不建版本、不冻结内容、正文不动；**历史文章视图并入**：`GET /api/articles?origin=history` 的查询从 `origin=history` 改为 `origin='history' OR (origin='generated' AND status='published')`——同一条目实体唯一（不产生副本行）；published 稿仍可修订（状态机 adopted/published 均可修订，修订后保持 published）。

**⑤ 备选文章库（P10）口径与同化弹层扩展**：`GET /api/articles?origin=generated` **后端默认只返回 status∈{adopted,published}**（draft 是 P17 裁决现场态，不是「库」内状态；archived 仍按 include_archived=1 才出现）；**P15 同化弹层本期同步扩展**：过滤从 `status==='adopted'` 改为 `adopted+published`（已发布稿正是要避让的同化素材，与拍板④「历史文章视图并入」语义一致；m4.test.tsx 同化默认全选断言随之更新）。

**⑥ 快照状态点（P11 参考文章卡）**：normalize-exact 比较 `snapshot.content_copy` vs 该素材 article 现值 `content` → 相同=绿点「一致」、不同=黄点「原文已改」；素材行恒在（snapshot.article_id 为 `ON DELETE RESTRICT` + M2 删除被引用文章返回 400 双保险）→ 不存在缺失分支。**不做 diff/变更幅度**（PRD §3.2 规则 5）；P11 页面描述示例中的「· 基于 v3」后缀**不做**——snapshot 未冻结 version_id（PRD §3.2 规则 2 的快照字段清单无版本），无数据源。

**⑦ P11 参考文章数据源**：本稿 `articles.run_id`（迁移 0005 补列——**无 FK 的 `INTEGER NULL` 纯整型**，先例=articles.topic_id 同款；runs 行永不删除，无 FK 则 downgrade 对称删列零风险）→ 该 run 的全部 snapshots（M4 启动即对所选素材逐篇定格）→ 新 API `GET /api/articles/{id}/refs` 返回 [{snapshot_id, title, captured_at, run_id, ref_state: same|changed, source_url, word_count}]；`run_id IS NULL`（0005 回填前不可能有存量 generated 行，防御性口径）→ `items: []`。卡片标题=快照对应 article 的**当前** title（join 现行，快照未冻结标题字段——PRD §3.2 规则 2）；历史稿/竞品的 usage 区块（M2 P05/P07）走的是 snapshot 反查，不受影响。

**⑧ P18 快照页数据**：新 API `GET /api/snapshots/{id}`（本档案校验，非本档案 404）返回 {id, article_id, title（join 素材行**当前** title——快照未冻结标题字段）, content_copy, word_count, source_url, run_id, created_at}；「查看原文 ↗」source_url 为空 → 按钮置灰提示「原文无链接」；面包屑 `S-{no} → 参考文章 → 快照` + 灰字「快照生成于 … · 存于 Run#R{n}」。

**⑨ 复用输入快照重跑（P20）**：`POST /api/runs/{id}/rerun` → 读原 run 的 input_snapshot 按 kind 复用：topic→start_topic_run（competitor_ids/history_ids/type_id/direction/**account**/card_count 原样）；script→start_script_run（topic_id/duration_sec/structure_mode/structure_type/refs_*/extra_brief/claim/force_model_claim 原样）。**所有校验对新 run 重跑一遍**（素材仍归属存在、topic 仍三态、类型 active、duration 30–300）——不过则 422 中文 detail，老 run 不受影响；通过则 202 {id,status} 新 run。前端 drawer 主按钮点击后跳对应运行页。

**⑩ P20 产物区口径**：run.status=success → 入口链接（topic → `/workbench/topic/review/{id}` 裁决页、script → `/workbench/script/review/{id}`）；partial/blocked/failed → 一行灰字「未采纳产物不对外展示」，无正文入口（PRD §4.6）。token 消耗、节点进度 6px 方块行（8 或 6 个，按 node status 着色）均在列表行与 drawer；**列表行的方块数据源=本次扩展 `GET /api/runs` 的 `RunListItem` 新增 `node_statuses: list[str]`**（按页内 run id 批量查 node_log 一次取回，避免 N+1）。

**⑪ P19 提词卡**：数据=GET /api/articles/{id} 的 version 块（M4 已有）+ article 元信息；页头「标题 / S 编号 v{n} / 预估时长 / 字数 / 语速（档案 speed_wpm）」；主表六行（段落|首句提示|预计秒数|累计时间|换气点|强调词）；`导出 Markdown`（前端拼 .md 下载）、`复制全文`（clipboard）、`打印`（window.print + 打印样式：侧导航/按钮/阴影消失、表格不跨页断行——`@media print` + `print:hidden`）；页脚风险条本期恒不出现（拍板：类型卡二期）。

**⑫ 导航与入口**：侧栏「资产」组加「备选文章」（icon 同 M4 script）→ /backup；「资产」组加「运行记录」→ /runs（M6 P21 把运行记录收进设置 tab 后，此直链保留或挪移由 M6 定）；P10 行操作「查看/修订/标记已发布/导出提词卡」；P09 已生成稿件列表接真数据（见 §4 topics 填充）。

**⑬ P09 已生成稿件列表**：`GET /api/topics/{id}` 的 `generated_articles` 从 `[]` 填充为本 topic 的 generated 稿（status∈{adopted,published}，draft 不出裁决现场）：[{id, display_no, version_no, word_count, est_duration_sec, status, updated_at}]；行点击新 tab 开 P11；「未通过的运行只显示状态」——被驳回稿已删行，天然不出现（无需额外语义）。

**⑭ 修订权限与状态**：draft 不可修订（409「裁决中的稿件请回运行页处理」）；跨档案 404；rejected 已删行 → 404；**每次修订都由人工显式点击「保存为新版本」触发**，无自动版本。

**⑮ P16 排队提示（M4 拍板①承诺项）**：运行横幅下补一行浅灰说明「另一轮运行在等待主张二选一时，本轮会短暂排队」——静态文案，不做排队位次估算（单用户单档案场景）。

**⑯ claim 超时带候选重开（M4 §8-4 承诺项）**：P16 failed（error_code=claim_ambiguous_timeout）且 result.claim_candidates 存在 → 失败横幅除「回输入页重开」外，追加两枚候选按钮「以此主张重开」→ 跳 `/workbench/script?claim={候选文本}`（P15 新增读取 `claim` 查询参数回填主张输入框，`?claim` 与 `?topic` 同时出现 → claim 优先；topic 需重新选择）。

## 2. API 表（全部 require_password_changed；profile 隔离）

| 方法 路径 | 语义 | 状态码与备注 |
|---|---|---|
| POST /api/articles/{id}/revisions | 修订出新版本 | 200 {version_no, word_count, est_duration_sec, indicator}；body {title(≤200 必填非空), content(必填)}；仅 origin=generated 且 status∈{adopted,published}（draft 409、history/competitor 409「仅备选稿可修订」）；content 按空行拆段 ≠6 → 422；落库=新 article_version 行（version_no=max+1、UNIQUE 兜底）+ article.title/content/word_count/est/current_version_id 同事务更新 + prompt_card 新行（拍板③）+ indicator 重算（拍板②）；旧版本行不可变 |
| POST /api/articles/{id}/publish | 标记已发布 | 200 {id, status:'published'}；仅 adopted → published（否则 409）；不建版本不冻结（拍板④） |
| GET /api/articles?origin=generated | 备选文章库（P10） | 200；默认仅 status∈{adopted,published}（拍板⑤）；列表现有字段追加 **display_no（S-{script_no:03d}）、version_no（current_version 的）、topic_id**（P10「来源选题 T 链接」渲染必需——现 ArticleListItem 无此字段） |
| GET /api/articles?origin=history | 历史文章视图（并入已发布稿） | 200；`origin=history OR (generated AND published)`（拍板④）；列表行 origin 字段区分 history/generated（前端对 generated 行加「备选稿」徽标，无拆解数据→拆解列显示「—」，行点击→P11，见 §4 HistoryListPage 行） |
| GET /api/articles/{id}/refs | 参考文章卡（P11） | 200 {items:[{snapshot_id, title, captured_at, run_id, ref_state, source_url, word_count}]}；仅 origin=generated（其余 409）；数据源=articles.run_id 的 snapshots（拍板⑦） |
| GET /api/snapshots/{id} | 快照详情（P18） | 200 {id, article_id, title, content_copy, word_count, source_url, run_id, created_at}；非本档案 404 |
| GET /api/runs | 运行记录列表（P20） | 已有端点扩展：`RunListItem` 追加 `node_statuses: list[str]`（每节点当前 status，seq 升序）——列表行节点方块渲染的数据源；实现按页内 run id 批量查 node_log 一次取回（避免 N+1） |
| POST /api/runs/{id}/rerun | 复用输入快照重跑 | 202 {id, status:'queued'}；校验失败 422（拍板⑨）；kind 未知 422 |
| GET /api/topics/{id} | 选题详情（generated_articles 填充） | 已有端点，generated_articles 按拍板⑬填充 |

## 3. 服务层（app/services/article_service.py 扩展 + run rerun）

- `revise_article(db, user, article_id, title, content) -> ArticleVersion`：状态/段数校验 → 段标签继承旧版 → 指标重算（复用 script_metrics 纯函数 + text_metrics；profile 从 db 取）→ prompt_card 继承重算（拍板③）→ 单事务落 version+article 更新。
- `publish_article(db, user, article_id) -> Article`：状态机校验 + status 更新。
- `article_refs(db, user, article_id) -> list[dict]`：run_id → snapshots → 与素材现值比对算 ref_state（拍板⑥）。
- `snapshot_detail(db, user, snapshot_id) -> Snapshot`。
- `rerun_run(db, user, run_id) -> Run`：input_snapshot 复用 + 既有 start_*_run 校验路径（不复制粘贴校验逻辑——直接调 start_topic_run/start_script_run，让它们的 422 自然抛出）。
- topics 详情填充 generated_articles（query Article by topic_id + status 过滤 + display_no 组装）。

## 4. 前端（React 19 + Tailwind 3，路由全 RequireAuth）

| 页面 | 路由 | 要点 |
|---|---|---|
| P10 备选文章库 | /backup | 页头浅灰说明「已采纳 = 合格稿；标记已发布后进入历史文章视图，仍是同一条目」；表格列=S 编号/标题/类型 Chip/来源选题 T 链接/当前版本/字数/时长/状态徽标（已采纳 amber/已发布 green）/操作；标记已发布=行内文字按钮+二次确认弹层（两行说明+取消/确认标记）；已发布行按钮灰化「已发布」；导出提词卡→P19 路由；查看/修订→P11 |
| P11 备选文章详情 | /backup/:id | 左 60% 标题+正文（默认只读态=纯文本排版；点「修订」进编辑态）；右 340px=S 编号/状态徽标/类型 Chip/来源选题链接/版本列表（v1..vn 当前高亮）/指标卡（超标项红、达标绿，预估时长带 ±5% 达标徽标）/参考文章快照卡（状态点+点击进 P18）/操作组（修订/标记已发布/导出提词卡）；下方整宽「模型分析结果」三格只读（采用结构/结构选择理由/合规结论=hits 摘要）；修订态底部吸底「保存为新版本 · 将重算指标」；保存成功 toast+版本列表刷新 |
| P18 快照页 | /snapshots/:id | 工具条面包屑+灰字生成时间与 Run 号+右侧仅两按钮（查看原文 ↗ 外链 source_url 空则置灰/返回稿件=history.back）；单栏只读正文 860px 极浅灰底+左上黄条「这是快照，不随原文变化」；底部一行说明；**无对比/diff/变更幅度** |
| P19 提词卡 | /articles/:id/card | 820px 单栏；页头元信息条；六行主表（首句提示加粗/秒数右对齐等宽/换气点 ▾/强调词浅黄底）；顶部三按钮导出 Markdown/复制全文/打印；`@media print` 隐藏侧栏与按钮；footer 风险条本期不渲染 |
| P20 运行记录 | /runs | 表格列=Run ID/类型/状态徽标/发起时间/耗时/节点进度方块行/token/操作（查看节点/复用快照重跑）；行点击开 480px 右抽屉（头部摘要/节点列表含重试与错误码/产物区拍板⑩/底部主按钮复用输入快照重跑）；分页沿用 listRuns |
| P09 增强 | /topics/:id | 已生成稿件列表真数据（拍板⑬）；「查看来源运行」从置灰变可用 → `/runs?run={topic.run_id}`（P20 读取该参数自动开抽屉）；对标引用快照 Chip 从置灰变可点 → `/snapshots/{snapshot_id}`（P18） |
| P15 同化弹层扩展 | /workbench/script | 备选稿过滤 adopted→adopted+published（拍板⑤）；「未发布」琥珀标仅对 adopted 显示（published 行显示「已发布」灰标） |
| P16 提示与重开 | /workbench/script/run/:id | 排队提示静态行（拍板⑮）；claim 超时候选重开按钮（拍板⑯）；P15 读 `claim` 查询参数回填 |
| P04 历史文章视图 | /history | generated 已发布行渲染「备选稿」徽标、拆解列「—」；行点击 → `/backup/:id`（P11；其余 history 行仍 → /history/:id） |
| 壳 | AppShell | 资产组加「备选文章」「运行记录」两 NavLink |

## 5. 测试清单（→ pytest / vitest / 真机）

后端：
1. §7-16 标记已发布：adopted→published 200；正文与版本行不变（无新 version）；`GET /api/articles?origin=history` 出现同一条目且 origin=generated；再 publish 409；draft publish 409；history/competitor publish 409。
2. §7-7 修订链：采纳稿修订 2 次 → version_no 1/2/3 三行；v1/v2 内容与 indicator 逐字节不变（内容哈希比对）；v3 指标本地重算（加长正文→字数/时长变；塞书面词≥3→formal 命中变化；塞档案禁词→hits 出现 system 条目且 rewritten=false）。
3. 修订边界：空行拆段 ≠6 → 422；draft 修订 409；history/competitor 修订 409；published 修订成功且保持 published；跨档案 404；标题空 → 422。
4. prompt_card 继承：修订后新版本卡 first_prompt/breath/emphasis 与旧版一致、seconds/cumulative 按配比重算（目标时长变化可断言）；旧版无卡 → 新版 rows=[]。
5. refs：采纳稿 GET refs → 返回该 run 全部快照数（如 7）；改其中一篇原文 → ref_state=changed、其余 same；跨档案稿 404；history 稿 refs 409。
6. snapshot API：GET 200 字段齐；跨档案 404。
7. rerun：topic run rerun → 202 新 run、input_snapshot 关键字段一致；素材已删 → 422 中文 detail、老 run 不动；script run rerun → 202（topic 已 generated 仍合法）；跨档案 404。
8. topics/{id} generated_articles：采纳 1 篇后列表含 display_no/S 编号、draft 不出现。
9. origin=generated 列表默认滤 draft；origin=history 并入 published（无副本，实体数断言）。
10. GET /api/runs 列表项含 node_statuses（顺序与条数=节点数）；rerun 后新 run 出现在列表。

vitest：
1. P10：列表渲染（徽标/来源选题链接）；标记已发布弹层出现与确认后行灰化。
2. P11：详情渲染（指标红绿/三格分析/参考文章状态点两态）；修订入口→编辑态→六段保存成功提示；≠6 段前端拦截。
3. P18：黄条/只读/外链置灰（source_url 空）/面包屑含 Run 号。
4. P19：六行表渲染；导出 Markdown 触发 blob 下载；复制全文写剪贴板。
5. P20：表格渲染（节点方块行=node_statuses 着色）；抽屉开合（?run= 参数自动开）；failed 行产物区灰字无入口；复用快照重跑发 POST 且成功跳运行页。
6. P09：已生成稿件列表真数据行渲染；「查看来源运行」链接指向 /runs?run=；快照 Chip 指向 /snapshots/。
7. 壳：备选文章/运行记录入口可达。
8. P15 同化弹层：published 备选稿出现在弹层且默认勾选（m4.test.tsx 既有「默认全选历史+备选 adopted」断言同步更新）；adopted 行带「未发布」标、published 行带「已发布」灰标。
9. P04：generated 已发布行带「备选稿」徽标、点击跳 /backup/:id。
10. P16/P15（拍板⑮⑯）：运行横幅下排队提示行渲染；claim 超时 failed 运行显示两枚「以此主张重开」按钮且点击跳 `/workbench/script?claim=…`；P15 读 `claim` 查询参数回填主张输入框（`?claim` 与 `?topic` 同时出现 → claim 优先）。

真机走查：预置采纳稿（可沿用 M4 走查产物思路：真 LLM 一轮写稿采纳 A）→ P10 列表 → P11 详情+参考文章卡 → P18 快照 → 修订（改两段文字）→ 版本 v2+指标刷新 → P19 提词卡+导出 Markdown → 标记已发布 → P04 历史文章视图出现同条目 → P20 重跑一次 topic run → 重启持久抽查 → 截图 `.stitch/work/m5-walkthrough/` → 库重置出厂。

## 6. 错误与边界汇总

- 修订并发：同稿两请求同时保存 → UNIQUE(article_id,version_no) 兜底第二个 IntegrityError → 409「版本冲突，请刷新后重试」。
- rerun：run 行不删（input_snapshot 恒在）→ 老 run 恒可发起；素材行删过 → 素材校验 422 中文 detail。
- source_url 空的竞品快照 → P18「查看原文」置灰（不隐藏，保持版式稳定）。
- P15 同化弹层按拍板⑤扩展为 adopted+published（后端 refs 校验无需改——归属校验）。
- published 稿修订后保持 published、published_at 不清不重设（只记录首次发布时刻）。

## 7. 验收映射

| 验收条 | 落点 |
|---|---|
| §7-6 弹层含全部历史与备选+未发布打标+7 快照 | M4 已做（P15）；本期拍板⑤扩 adopted→adopted+published |
| §7-7 修订 2 次 v1/v2/v3、v1 不变 | 拍板①② + 测试组 2 |
| §7-8 快照不可变、无对比入口 | P18 + 测试组 5/6 |
| §7-16 标记已发布、历史视图同条目 | 拍板④ + 测试组 1 |

## 8. 开口问题（不阻塞本期）

1. 局部段落重跑 colloquial/timing（PRD §4.5.4）：P11 页面描述无此 UI，本期整篇手改口径交付；若主理人要求段落级重跑，需要新增段落选择交互与节点级重跑 API——留 M6 前拍板。
2. 版本切换查看旧版全文：本期仅版本列表展示；若需要「回看 v1 全文/以 v1 为基础再修订」，M6 前拍板。
3. P10 是否需要类型筛选/搜索：列表页 PRD 未列筛选条件，本期不加（数据量小）；M6 工作台若报拥挤再补。

## 9. 评审记录

**第一轮（子代理评审，❌ 7 项必改 + 6 条建议 → 全部收口）**：

1. 拍板⑤与 §6/§7 关于「同化弹层是否本期扩展」矛盾 → 并入拍板⑤统一口径（扩 adopted→adopted+published），三处一致。
2. P20 列表行节点方块无数据源（GET /api/runs 只有 done/total）→ API 表新增 RunListItem.node_statuses 扩展行（按页批量查 node_log 防 N+1）。
3. topic rerun 键清单漏 `account` → 已补（原样复用）。
4. P10 来源选题列缺 topic_id 字段 → origin=generated 列表追加字段补 topic_id。
5. M4 承诺给 M5 的四件散项未入范围 → 全部 scope-in：P16 排队提示（拍板⑮）、claim 超时带候选重开（拍板⑯+P15 读 claim 参数）、P09「查看来源运行」接 P20 抽屉、P09 快照 Chip 接 P18。
6. 弹层扩展与 P04 徽标无测试 → 补 vitest 组 8/9，并注明 m4.test.tsx 既有断言需同步更新；后端补测试组 10（runs 列表 node_statuses）。
7. P04 generated 行点击目标未指定 → §4 新增 HistoryListPage 行（行点击 → /backup/:id）。

建议采纳：拍板⑥ 改述为 RESTRICT（结论不变）；拍板⑧ title 改为 join 素材行当前 title、卡片「· 基于 v3」后缀取消（无数据源）；迁移 0005 明确无 FK 纯整型（先例 topic_id，downgrade 对称删列零风险）；refs 对 run_id NULL → items:[]；publish 落 published_at=now()（接 M2 占位）；拍板② 与 §6 的「run 已删」措辞统一为「run 行不删」。

**第二轮（同代理回审，❌ 1 项残留 + 3 条美观 → 收口后定稿）**：

1. 拍板⑮⑯ 新增范围无测试 → 补 vitest 组 10（排队提示行渲染/候选重开按钮导航带 ?claim=/P15 参数回填，含 claim 优先于 topic 的优先级）。
2. 拍板⑮⑯ 插在 ⑩⑪ 之间顺序别扭 → 移至 ⑭ 之后（编号引用不变，均已核对解析正确）。
3. 头部「页面对应」行未刷新 → 已补 P09 增强/P15 弹层/P16 提示与重开/P04 并入。
4. ?claim 与 ?topic 优先级 → 拍板⑯ 补「claim 优先」。

二轮结论：全部收口，无新矛盾，进入规划。
