# M3 设计规格 · 选题 Run 层（8 节点 + 评分闸门 + gate1 人在环 + snapshot 首落地）

| 项 | 状态 |
|---|---|
| 状态 | 评审中（第一轮） |
| PRD 对应 | §3.4 评分与合规、§3.5 阈值、§4.4 选题全节、§4.6 Run、§4.7 异常矩阵；验收 §7-1/2/3/4/12/13（M3 范围内）+ §7-8 的快照不可变前置 |
| 页面对应 | P12 选题工作台·输入 / P13 运行中 / P14 卡片裁决 / P08 备选选题库 / P09 备选选题详情 |
| 上游依赖 | M1（认证/档案）、M2（article/article_type/deconstruct、LLM gateway、字数口径） |
| 本模块拍板 | gate1「停在关卡」= 卡落库后等裁决，node 记 success，run 即达终态；驳回=删卡+rejection 归档 |

## 1. 范围与边界

**做**：run / node_log / snapshot / topic / rejection 五实体首落地；8 节点编排（后台线程串行）；score 三层校验（结构完整性全量→合规逐张→落库）；四维评分系统重算总分；gate1 裁决（采纳/批量采纳/驳回 ≥10 字、负样本注入下一轮）；待采集清单（规则拼，P06 按钮从置灰变可用）；前端 P12/P13/P14 + P08/P09 五页 + 侧栏「选题工作台」启用。

**不做（留后续模块）**：P20 运行记录页（M5，M3 只出 run 列表/详情 API）；「用它写稿」「查看来源运行」跳转（M4/M5，按钮置灰提示）；快照页 P18（M5，对标引用 Chip 置灰提示）；全局规则库（评分闸门的规则来源三层里，M3 只接**个人规则**：档案 banned_words/sensitive_topics/values_bottomline——全局规则库与类型附加禁词二期/M6 前拍板）；竞品自动抓取（永不）。

## 2. 执行模型（run orchestrator）

- `app/services/topic_run_service.py`：模块级 `ThreadPoolExecutor(max_workers=2)`（同时最多 2 个 run；run 是长任务，一次 8+ 次 LLM 调用、分钟级）。worker 经可注入 `_session_factory`（默认 SessionLocal，测试换工厂+同步直调——沿用 M2 拆解的注入模式）。
- 节点串行执行，每个节点一行 `node_log`（seq 1–8、status、retry_count、error、started/finished_at、input_ref/output_ref JSON 摘要）。
- **节点级重试**：可重试类失败（gateway 网络异常/LLM 空返回/JSON 解析失败）指数退避自动重试，`retry_count ≤ 3`（PRD §4.7）；重试耗尽 → 节点 failed → 整轮 failed。不可重试类（业务失败：0 竞品/0 簇/结构三轮不过）直接节点 failed，不消耗 retry。
- **取消**：`run.cancel_requested=1`；节点边界检查（每个节点开始前），置位则当前节点标 skipped、后续节点 pending、run 终态 failed + `error_code='cancelled_by_user'`（PRD 四终态不含 cancelled，映射进 failed）。
- **幂等/自愈**：lifespan 启动时把 `status='running'` 的 run 重置为 failed（error=`服务重启中断，可复用输入重跑`），其 running 节点标 failed——与 M2 拆解自愈同构。
- **快照时点**：run 启动（进入线程）即对所选素材逐篇建 `snapshot` 行（content_copy 全文、article_url 记来源链接、version 引用），此后所有节点只读快照不读原文（验收 §7-8 前置保障）。

## 3. 数据模型（迁移 `0003_m3`）

### 3.1 `run`

| 列 | 类型 | 说明 |
|---|---|---|
| id | INT PK | |
| profile_id | FK profiles CASCADE | 隔离键 |
| kind | ENUM(topic, script) | M3 只用 topic |
| input_snapshot | JSON | {profile_version, competitor_ids, history_ids, type_id, account, direction, card_count}——「复用输入重跑」的数据源（重跑 M5 出入口） |
| status | ENUM(queued, running, success, partial, failed) | 四终态含 partial；cancelled 映射 failed |
| cancel_requested | TINYINT DEFAULT 0 | |
| result | JSON | {clusters, pain_count, skeletons, drafts, admitted, blocked_ids, discarded_low_score, low_confidence, retry_rounds}——P13 输出块与 P20 摘要同源 |
| token_usage | INT DEFAULT 0 | 估算（字符数/4 累加，M3 粗账） |
| low_confidence | TINYINT DEFAULT 0 | 竞品 <3 篇照跑标记 |
| error_code | VARCHAR(100) NULL | cancelled_by_user / collect_empty / cluster_empty / structure_3rounds / too_few_cards / service_restart / node_failed:<name> |
| started_at / finished_at | DATETIME NULL | |

### 3.2 `node_log`

id、run_id FK CASCADE、seq、node_name、status ENUM(pending,running,success,failed,skipped)、retry_count INT DEFAULT 0、error VARCHAR(300) NULL、input_ref JSON NULL、output_ref JSON NULL、started_at/finished_at DATETIME NULL。索引不建（同 M2 结论，FK 前缀够用）。

### 3.3 `snapshot`

id、run_id FK CASCADE、article_id FK **RESTRICT**（防误删素材破坏溯源——删除被快照引用的文章时 API 层 400 引导）、version_id INT NULL（generated 才有，M3 恒 NULL）、content_copy TEXT、article_url VARCHAR(500)（外链对照，快照页 P18 用）、captured_at DATETIME。**不可变**：无任何 UPDATE 入口。

### 3.4 `topic`

| 列 | 类型 | 说明 |
|---|---|---|
| id | INT PK | |
| profile_id FK CASCADE / run_id FK CASCADE / type_id FK SET NULL | | |
| seq | INT | 本轮内卡号（#01…） |
| claim | VARCHAR(200) | 一句话主张 |
| titles | JSON | [{type: 冲突\|利益\|好奇, text}] 恰 3 条且类型互异 |
| angle | JSON | {others: 别人怎么讲, mine: 我怎么讲} |
| pain_refs | JSON | [{no: 编号, text: 痛点原文}] |
| ref_snapshots | JSON | [{snapshot_id, borrowed_layer}] 可空数组 |
| scores | JSON | {pain,diff,talk,hook: 1–5 整数, reasons{…}, total: 系统重算 1 位小数} |
| risks | JSON | [{source: model\|system, text}] |
| status | ENUM(candidate, blocked, adopted) | candidate=待裁决；blocked=被拦（落库展示、不可裁决）；adopted=已进备选库（页面显示「未生成」） |
| blocked_reason | VARCHAR(300) NULL | 合规拦截原因（系统判的） |
| generated_count | INT DEFAULT 0 | M4 写稿联动，M3 恒 0 |
| last_generated_at | DATETIME NULL | 同上 |
| created_at / updated_at | DATETIME | |

显示编号：`T-{id:03d}`（P08/P09）。**驳回=物理删 topic 行 + rejection 归档**（用户侧不可见，验收 §7-13）。

### 3.5 `rejection`

id、profile_id FK CASCADE、target_kind ENUM(topic, script)、target_id INT、target_summary VARCHAR(200)（主张快照，负样本可读）、reason VARCHAR(500)、run_id NULL、created_at。

## 4. 节点契约（8 节点逐个）

| # | 节点 | LLM? | 输入 → 输出（存 node_log.output_ref） | 失败分支 |
|---|---|---|---|---|
| 1 | read_profile | 否（规则拼） | 档案快照 → 口径摘要 {track, audience, positioning, boundary, language_habits, banned_words, sensitive_topics, values_bottomline, speed_wpm} | 档案 7 项必填任一缺 → failed `档案缺少必填项，请先补全账号档案`（验收引导补全） |
| 2 | deconstruct_audience | 是 | 口径摘要+类型+方向 → 痛点清单 [{no:1..N, text}]（5–8 条） | 空返回/解析失败 → 可重试 |
| 3 | collect | 否（规则拼） | 竞品快照清单 → 可用素材清单 [{snapshot_id, title, account, metrics}] | 0 篇 → failed `还没有投喂候选笔记`（验收 §7-1）；<3 篇 → run.low_confidence=1 照跑 |
| 4 | deconstruct_viral | 是（每篇 1 次） | 每篇竞品快照 → 四层骨架 {hook, structure, evidence, conversion}（复用 M2 拆解 prompt 口径） | 单篇缺层 → 该篇 missing 标记照用（模型补不了就缺层）；全部篇失败 → 节点 failed |
| 5 | cluster_demand | 是 | 痛点+骨架 → 2–4 簇 [{name, rationale, pain_nos}] | 0 簇/解析失败重试后仍空 → failed |
| 6 | generate | 是（1–3 遍） | 簇+档案摘要+最近 20 条 rejection.reasons（负样本）+可引用对标骨架 → N 张卡 JSON 数组 | 结构不合格 → 整遍作废重试（≤3 遍真实调用）；3 遍后仍不合格 → run failed `structure_3rounds`，一张不落 |
| 7 | score | 是（批量 1 次） | 全部合格卡 → 每卡四维分+依据+模型风险说明；系统重算总分、跑合规闸门 | LLM 失败可重试；规则失败不可重试 |
| 8 | gate1 | 否 | 已落库卡 → 记 success（产出等待裁决即「停在关卡」） | 不自行裁决，无失败分支 |

generate 的**结构完整性清单**（score 第 1 层，全量先做，任一卡违反 → 整遍作废）：
①claim 非空且 ≠ 纯话题名（含「聊聊/谈谈/介绍一下」开头即判话题名）；②titles 恰 3 条且 type 集合 = {冲突,利益,好奇} 互异、每条 ≤30 字；③angle.others 与 angle.mine 均非空；④pain_refs 至少 1 条且 no 在痛点清单范围内；⑤四维分均为 1–5 整数且每维有依据文本；⑥risks 每条带来源前缀（模型说的/系统判的）；⑦卡数量 ≥6（<6 整轮失败不落）。

**合规闸门（第 2 层，逐张）**：卡全文（claim+titles+angle+风险）与档案 `banned_words`、`sensitive_topics` 字面匹配 → 命中即高危 blocked（reason=`系统判的：命中禁用词「X」`/`系统判的：命中敏感话题「X」`）；values_bottomline 不做字面匹配（软约束，交给模型风险说明）。blocked 卡落库 status=blocked 供 P14 遮罩展示；其余卡：总分 ≥3.6 且差异度 ≥3 → 落库 candidate；不达标 → **丢弃**（计入 result.discarded_low_score，不出现在任何列表）。

**score 第 3 层落库**：总分 = 0.3×pain + 0.3×diff + 0.2×talk + 0.2×hook，系统重算 1 位小数，**不收模型给的总分**；中危风险（模型说的里含「疑似」字样？——不引入中危判定，M3 只有 高危 blocked 与模型风险说明两档，中危扣分机制随全局规则库一起后置——记入 §8 开口）。

**run 终态判定**（score/gate1 完成后）：落库 candidate+blocked ≥ 8 → success；6–7 → partial（`素材不足导致产量下降`）；<6（或 generate 3 遍不合格/节点失败）→ failed 且**当轮一张都不落**（含 blocked 也不落？——不：<6 指合格卡数，blocked 卡不计入合格数；失败时全不落）。

## 5. API 表（全部 `require_password_changed`；profile_id 隔离；跨档案 404）

| 方法 路径 | 语义 | 状态码与备注 |
|---|---|---|
| POST /api/runs | 启动选题 Run | 202 {id, status:'queued'}；body：competitor_ids 必填数组、history_ids 可空、type_id 必填（须本档案）、account/direction 可选、card_count 默认 10 范围 8–12（越界 422）；素材 id 非本档案 → 422 |
| GET /api/runs/{id} | Run 详情（P13 轮询） | 200 {status, low_confidence, error_code, result, nodes:[{seq,node_name,status,retry_count,error,started_at,finished_at,duration_ms}]} |
| POST /api/runs/{id}/cancel | 取消 | 202；已终态 → 409 |
| GET /api/runs/{id}/topics | 本轮卡（P14） | 200 候选+blocked 全量，按 seq 排序 |
| POST /api/topics/{id}/adopt | 采纳单张 | 200；非 candidate → 409 |
| POST /api/runs/{id}/adopt-all | 批量采纳全部 candidate | 200 {adopted: n} |
| POST /api/topics/{id}/reject | 驳回 | 200；reason <10 字 → 422「驳回理由至少 10 字」（验收 §7-12）；blocked 卡 409；删行 + rejection 归档 |
| GET /api/topics | 备选选题库（P08） | 200；参数 type_id、status（all/adopted/generating/generated，默认全部库内）、q（主张 LIKE）、page/page_size；只返回 status ∈ {adopted,generating,generated}；行含 T 编号/主张截断/类型/四维分+总分/已生成数量/状态徽标/created_at |
| GET /api/topics/{id} | 选题详情（P09） | 200 全量字段 + 已生成稿件列表（M3 恒空数组） |
| GET /api/accounts | 对标账号联想 | 200 distinct account_name（本档案竞品，非空） |
| GET /api/collection-wishlist | 待采集清单 | 200 {shortfall, suggested_keywords, suggested_accounts, missing_fields}；竞品 ≥3 时 shortfall=0（前端不弹） |

## 6. 前端（5 页 + 壳）

- **壳**：侧栏「选题工作台」启用 → /workbench/topic；资产组其余仍置灰。
- **P12 /workbench/topic**：4 步步骤条（配置输入高亮）+ 竞品多选列表（搜索+勾选+互动数据行；≥3 绿标 / <3 琥珀提示）+ 历史多选（选填）+ 类型下拉（必填）+ 对标账号联想输入 + 方向 textarea（≤200 计数）+ 卡数步进器（8–12 默认 10）+ 吸底条「本次将消耗约 N 次模型调用」（N = 5 + 竞品数，估算）+ `开始生成选题`。
- **P13 /workbench/topic/run/:id**：左 320px 八节点竖向步骤（状态图标/耗时/失败缩进错误+重试 2/3）+ 右状态横幅（运行中靛蓝/失败红/低置信灰）+ 输出块流式追加（簇摘要/逐篇骨架/第 N 张进度——轮询 GET /api/runs/{id} 每 2s，result 渲染）+ 取消运行（终态消失）；run success/partial → 自动跳 P14；failed → 红横幅+错误+补素材入口（待采集清单数据）。
- **P14 /workbench/topic/review/:id**：已裁决 n/N 进度条 + 批量采纳 + 三列卡网格（卡头/主张/三标题带钩子小标+复制/差异化对照块/痛点引文/对标 Chip 置灰/四维条+总分大字达标绿/风险前缀徽标 模型说的灰蓝·系统判的橙/采纳绿描边+驳回红字）；blocked 卡橙灰遮罩只剩「查看拦截原因」；驳回弹层（≥10 字实时计数 + 灰字说明）；裁决完跳「入库」步骤摘要（采纳数）。
- **P08 /topics**：工具栏（类型下拉/状态分段 全部·未生成·已生成/搜索）+ 表格（T 编号/主张截断/类型/四维分微条+总分/已生成 N 篇/状态徽标/操作 查看·用它写稿置灰）。
- **P09 /topics/:id**：主张区大字 + 基本信息 8+2 键值（四维明细条/风险说明带模型说的标）+ 三列（标题方向/差异化对照/痛点对标引用，对标 Chip 置灰「快照页 M5 开放」）+ 已生成稿件列表恒空态；「用它写稿」置灰提示 M4。
- 删除确认与轮询同 M2 惯例；「导出本轮结果」M3 做前端 JSON 下载（无后端依赖，低频能力）。

## 7. 测试清单（→ pytest / vitest / 真机）

后端（FakeGateway 同步注入，映射验收）：
1. §7-1：0 竞品启动 → collect failed、run failed(error=collect_empty)、topic 0 行、node_log 8 行齐（含 pending/skipped）。
2. §7-2：2 篇竞品 → low_confidence=1、正常落卡、卡可采纳。
3. §7-3：generate 第 3 张缺 angle → 该遍作废重试（gw 调用计数+1）；3 遍都缺 → run failed structure_3rounds、topic 0 行。
4. §7-4：第 5 张 claim 含档案禁词 → 该卡 blocked 落库、其余 9 张 candidate、run success。
5. 总分重算：模型给的 total 错误 → 落库值为系统重算（0.3/0.3/0.2/0.2，1 位小数）。
6. 门槛丢弃：某卡 total 3.4（<3.6）→ 不落库、result.discarded_low_score 计数。
7. 数量分支：6 张 → partial；5 张 → failed 不落。
8. 驳回：理由 8 字 → 422（§7-12）；10 字 → 200、topic 行删、rejection 落（§7-13 前半）；下一轮 run 的 generate prompt（FakeGateway.messages 断言）包含该理由（§7-13 后半）。
9. 采纳/批量采纳：candidate→adopted；adopted 再采纳 409；P08 列表含 adopted、不含 blocked 与已驳回。
10. 快照：启动即建 N 条 snapshot；改原文后 snapshot.content_copy 不变（§7-8 前置）；删除被引用文章 → 400。
11. 取消：running 中 cancel → 终态 failed + error_code=cancelled_by_user + 后续节点 skipped。
12. 隔离：B 访问 A 的 run/topic → 404；启动时引用 B 的素材 id → 422。
13. 自愈：预置 running run → lifespan 重置 → failed + service_restart。
14. 节点重试：gateway 前两次抛错第三次成功 → retry_count 记录、节点 success。

前端（vitest）：
1. P12：<3 篇琥珀提示、≥3 绿标；必填缺失拦截不发 POST；卡数步进 8–12 越界钳制。
2. P13：轮询节点状态渲染（running spinner/failed 缩进错误/成功勾）；failed 态展示错误与补素材入口。
3. P14：卡渲染（钩子小标/四维条/总分达标色/风险徽标双色）；驳回 <10 字实时拦截；批量采纳发 adopt-all；blocked 卡遮罩只剩查看原因。
4. P08：状态分段与类型过滤发参；已生成数量列渲染。
5. P09：基本信息 8+2 全字段渲染；用它写稿置灰。

真机走查（真 LLM 一轮）：竞品 1 篇（low_confidence 照跑）+ 历史 0 + 卡数 8 → P13 观察节点进度到完成 → P14 真实裁决（采纳 2 张 + 驳回 1 张填理由）→ P08 出现 2 条 → P09 详情全字段 → 重启后端数据仍在 → 截图留档 `.stitch/work/m3-walkthrough/`。走查后 dev 库重置出厂态。

## 8. 开口问题（不阻塞 M3）

1. 合规「中危扣 0.5」机制随全局规则库一起后置（M6 前拍板）；M3 只有 高危 blocked 与模型风险说明。
2. token_usage 用字符估算（÷4），P20 上线前不承诺精确。
3. 「复用输入快照重跑」API（POST /api/runs/{id}/rerun）M5 与 P20 一起做——input_snapshot 已存全。
4. topic 显示编号 T-{id:03d} 全局递增，档案间不重置（简单且唯一）；如需每档案独立计数再迁移。

## 9. 评审记录

- （待填）
