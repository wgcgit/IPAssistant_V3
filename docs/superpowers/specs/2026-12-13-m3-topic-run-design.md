# M3 设计规格 · 选题 Run 层（8 节点 + 评分闸门 + gate1 人在环 + snapshot 首落地）

| 项 | 状态 |
|---|---|
| 状态 | 定稿（三轮评审收口，见 §9） |
| PRD 对应 | §2.4 状态机、§3.4 评分与合规、§3.5 阈值、§4.4 选题全节、§4.6 Run、§4.7 异常矩阵；验收 §7-1/2/3/4/8(前置)/12/13 |
| 页面对应 | P12 选题工作台·输入 / P13 运行中 / P14 卡片裁决 / P08 备选选题库 / P09 备选选题详情 |
| 上游依赖 | M1（认证/档案）、M2（article/article_type/deconstruct、LLM gateway、字数口径、注入模式） |
| 本模块拍板 | ①gate1「停在关卡」= 卡落库后等裁决，node 记 success，run 即达终态；②驳回=删卡+rejection 归档；③**全局规则库推迟到 M6 收尾前拍板**——M1 时主理人拍板的是「推 M3」，现显式改判：V3.0 单用户单档案、闸门实际可用的规则只有档案个人规则（禁词/敏感话题），全局库无数据可放，推迟属重新拍板并在此留痕；④**快照引用期的文章删除改为「不允许删」（400 引导）**，偏离 PRD §4.7「原文被删→快照仍可读置灰」——理由：PRD 场景要求先允许删被引用的文章再靠置灰兜底，M3 选择从源头禁止（更保守、溯源链更强），P18「原文已删除置灰」场景在 M3 UI 不可能出现，若 M5 快照页需要该场景再重评；⑤generate/score 的产出权与校验清单归属见 §4 决策 D1；⑥topic 显示编号 `T-{id:03d}` 全局递增不复位。 |

## 1. 范围与边界

**做**：run / node_log / snapshot / topic / rejection 五实体首落地；8 节点编排（后台线程串行）；score 三层校验（结构完整性全量→合规逐张→落库）；四维评分系统重算总分；gate1 裁决（采纳/批量采纳/驳回 ≥10 字、负样本注入下一轮）；`GET /api/runs` 列表与详情（P20 同源数据面，页面 M5 出）；待采集清单（规则拼，P06 按钮解禁）；**articles DELETE 改造：被快照引用 → 400**（已随基座 6d365ec 落地）；P05/P07 的被引用列表接线真数据（M3 起 snapshot 反查可给「被 Run#R{n} 引用」）；前端 P12/P13/P14 + P08/P09 五页 + 侧栏「选题工作台」启用。

**不做（留后续模块）**：P20 运行记录页与「复用输入重跑」API（M5；input_snapshot 已存全）；「用它写稿」跳转（M4）；快照页 P18（M5，对标引用 Chip 置灰提示）；全局规则库与类型附加禁词、合规「中危扣 0.5」机制（见拍板③）；竞品自动抓取（永不）。

## 2. 执行模型（run orchestrator）

- `app/services/topic_run_service.py`：模块级 `ThreadPoolExecutor(max_workers=2)`（同时最多 2 个 run；一次 8+ 次 LLM 调用、分钟级）。worker 经可注入 `_session_factory`（默认 SessionLocal，测试换工厂+同步直调——沿用 M2 模式）。
- 节点串行执行；每个节点一行 `node_log`（seq 1–8、status、retry_count、error、起止时间、input_ref/output_ref JSON 摘要）。
- **双层重试归属（评审收口）**：gateway 拥有传输层重试（网络类 ≤2 次，`APP_LLM_MAX_RETRIES`，在 `ZhipuGateway.chat` 内部）；orchestrator 拥有节点语义重试——可重试类失败（LLM 空返回/JSON 解析失败/gateway 最终仍失败）指数退避自动重试，`retry_count ≤ 3`（config `generate_node_max_retries` 同值复用），**retry_count 只记节点层，绝不记 gateway 内部重试**；重试耗尽 → 节点 failed → 整轮 failed。不可重试类（业务失败：0 竞品/0 簇/档案缺必填/结构 3 遍不过/数量不足）直接节点 failed，不消耗 retry。
- **取消**：`run.cancel_requested=1`，节点边界检查（每个节点开始前）；置位则当前节点标 skipped、**后续节点一律 skipped**（评审定死，与 P13 图标语义一致）、run 终态 failed + `error_code='cancelled_by_user'`（PRD 四终态不含 cancelled，映射 failed）。
- **自愈**：lifespan 启动时把 `status='running'` 的 run 重置 failed（error=`服务重启中断，可复用输入重跑`），running 节点标 failed——与 M2 同构。
- **result 增量提交时机（评审收口，P13 流式输出数据源）**：每个节点完成时在同一事务内更新 `run.result` 对应键——node3 后 `collected`（素材清单摘要）；node4 逐篇完成后追加 `skeletons`；node5 后 `clusters`；generate 每遍结束更新 `drafts_progress`（{round, produced}）；score 后写 `total_cards / qualified_cards / blocked_ids / discarded_low_score / retry_rounds` 终态键。P13 轮询因此全程有内容。

## 3. 数据模型（迁移 `0003_m3`，已落地）

### 3.1 `run`

| 列 | 类型 | 说明 |
|---|---|---|
| id | INT PK | |
| profile_id | FK profiles CASCADE | 隔离键 |
| kind | ENUM(topic, script) | M3 只用 topic；script M4 共用此表 |
| input_snapshot | JSON | {profile_version, competitor_ids, history_ids, type_id, account, direction, card_count} |
| status | **VARCHAR(20)** | 取值域：queued / running / **success / partial / blocked / failed**（四终态齐含 blocked——PRD §2.4；写稿全拦用，M3 不产生；VARCHAR 防 M4 迁移，M2 article.status 先例） |
| cancel_requested | TINYINT DEFAULT 0 | |
| result | JSON | 见 §2 增量键 + 终态计数（§4 决策 D3） |
| token_usage | INT DEFAULT 0 | 字符估算（Σ prompt+completion ÷4），P20 前不承诺精确 |
| low_confidence | TINYINT DEFAULT 0 | 竞品 <3 篇照跑标记（config `competitor_low_confidence_below`=3） |
| error_code | VARCHAR(100) NULL | cancelled_by_user / collect_empty / cluster_empty / structure_3rounds / too_few_cards / profile_incomplete / service_restart / node_failed:<name> |
| started_at / finished_at / created_at | DATETIME | |

### 3.2 `node_log`

id、run_id FK CASCADE、seq、node_name VARCHAR(50)、status **VARCHAR(20)**（pending/running/success/failed/**blocked**/skipped——blocked 橙盾 P13 需要）、retry_count、error VARCHAR(300)、input_ref/output_ref JSON、started_at/finished_at。不建二级索引（结论适用本迁移全部新表，理由同 0002）。

### 3.3 `snapshot`

id、run_id FK CASCADE、article_id FK **RESTRICT**、version_id NULL（M4）、content_copy TEXT、article_url VARCHAR(500)、**word_count INT、metrics JSON、type_name VARCHAR(60)**（PRD §3.2 规则 2「快照记录字数与指标、当时的类型标签」——启动时定格快照进列）；captured_at。**不可变**：无 UPDATE 入口。

**只读红线豁免（评审收口，二选一取后者）**：节点的**展示性元数据**（标题/对标账号/互动数据/类型名）允许从 articles JOIN 读取；**正文判断一律读 snapshot.content_copy**（node4 拆解正文、generate 引用原文引句只用快照）。§7-8 可测试性锚在 content_copy：改原文后快照正文不变。

### 3.4 `topic`

| 列 | 类型 | 说明 |
|---|---|---|
| id | INT PK | |
| profile_id FK CASCADE / run_id FK CASCADE / type_id FK SET NULL | | |
| seq | INT | 本轮卡号 |
| claim | VARCHAR(200) | |
| titles | JSON | [{type: 冲突\|利益\|好奇, text}] 恰 3 条互异、各 ≤ config `title_max_len`(30) 字 |
| angle | JSON | {others, mine} |
| pain_refs | JSON | [{no, text}] |
| ref_snapshots | JSON | [{snapshot_id, borrowed_layer}] 可空 |
| scores | JSON | {pain, diff, talk, hook: 1–5 整数, reasons{四维各一段}, total: **系统重算** 1 位小数（round-half-up）} |
| risks | JSON | [{source: model\|system, text}] |
| status | **VARCHAR(20)** | 完整取值域：candidate（待裁决）/ blocked（被拦，落库展示、不可裁决）/ adopted（进备选库，页面显示「未生成」）/ **generating / generated**（M4 写稿联动，M3 不产生；VARCHAR 防 M4 迁移） |
| blocked_reason VARCHAR(300) / generated_count INT DEFAULT 0 / last_generated_at DATETIME NULL / created_at / updated_at | | |

显示编号 `T-{id:03d}`。**驳回=物理删 topic 行 + rejection 归档**（用户侧不可见）。

### 3.5 `rejection`

id、profile_id FK CASCADE、target_kind ENUM(topic,script)、target_id、target_summary VARCHAR(200)（主张快照）、reason VARCHAR(500)、run_id NULL、created_at。**负样本注入形状（评审收口）**：每条拼成 `已驳回主张：<target_summary>｜理由：<reason>`，按 created_at DESC 取最近 config `negative_samples_max`(20) 条进 generate prompt。

## 4. 节点契约（8 节点）

**决策 D1（评审收口：产出权与清单归属）**：generate 一次产出**完整草稿**（claim/titles/angle/pain_refs/ref_snapshots + 四维自评分与依据 + 模型风险说明）——模型自评分是 score 的**输入**而非被覆盖项；score 节点**只校验与落库，不重新产出分数**。结构完整性清单由 generate 与 score **共用同一个函数** `validate_card_structure(card, pains)`（app/services/topic_scoring.py）：generate 收到草稿批后立即跑（不过 → 整遍作废重试环，≤ config `generate_max_rounds`(3) 遍真实调用，耗尽 → run failed structure_3rounds 一张不落）；score 第 1 层对最终批再跑一次（防御性，应恒过）。第 2/3 层只在 score。

**结构完整性清单（validate_card_structure 判项，逐条可执行）**：
1. `claim` 非空、≤200 字，且**不是话题名**——以「聊聊/谈谈/介绍一下/说说」开头或不含谓语陈述的名词短语（无「为什么/怎么/该不该/会不会/是/能/会」类谓语标记）判为话题名，拒收（PRD §4.4.3「必须是一句可被反驳的话」）；
2. `titles` 恰 3 条，type 集合恰为 {冲突, 利益, 好奇} 互异，每条非空且 ≤ config `title_max_len`(30) 字；
3. `angle.others` 与 `angle.mine` 均非空（各 ≤500 字）；
4. `pain_refs` 至少 1 条，且每条 no 在痛点清单编号范围内、text 非空；
5. 四维分均为 1–5 **整数**，且每维有非空依据文本（reasons 四键齐）；
6. `risks` 每条以「模型说的：」开头（generate 只产模型风险；「系统判的」由 score 合规闸门产生）；
7. 批量级：合格卡数 ≥ config `topic_cards_fail_below`(6)，且 ≤ config `topic_cards_max`(12)（超上限截断到前 N 张并计 warning，不整遍作废）。

| # | 节点 | LLM? | 输入 → 输出（output_ref 摘要） | 失败分支 |
|---|---|---|---|---|
| 1 | read_profile | 否 | 档案 → 口径摘要（全 7 必填项+约束字段） | 任一必填缺 → failed `档案缺少必填项，请先补全账号档案` |
| 2 | deconstruct_audience | 是 | 口径+类型+方向 → 痛点 [{no:1..N, text}]（5–8 条） | 空返回/解析失败 → 可重试 |
| 3 | collect | 否 | 竞品快照（含元数据豁免） → 素材清单 [{snapshot_id, title, account, metrics, word_count}] | 0 篇 → failed `还没有投喂候选笔记`；<3 篇 → run.low_confidence=1 照跑 |
| 4 | deconstruct_viral | 是（每篇 1 次） | 每篇竞品**快照正文** → 四层骨架 | 单篇缺层 → missing 照用；全部篇失败 → failed |
| 5 | cluster_demand | 是 | 痛点+骨架 → 2–4 簇 [{name, rationale, pain_nos}] | 0 簇（重试后仍空）→ failed `cluster_empty` |
| 6 | generate | 是（1–3 遍） | 簇 + 档案摘要 + **历史上下文（评审收口）：history_items=[{snapshot_id, title, prior_claim(该历史 M2 六格拆解的 claim，无拆解则 null)}] 供差异度避让** + 负样本（§3.5 形状）+ 可引用竞品骨架 → `{"cards": [...]}`（**JSON 信封对象评审定死**，extract_json_object 只取首个 `{...}`，裸数组会失败） | 结构清单不过 → 整遍作废重试；3 遍耗尽 → run failed `structure_3rounds` |
| 7 | score | **否（纯规则节点，评审二轮定死——D1 之下 score 不调模型）** | 合格卡批 → 校验模型自评分格式 + **系统重算总分** + 合规闸门 + 落库（单事务：全落或全不落；处理覆盖必须等于全部合格卡，缺卡按节点失败处理） | 规则异常不可重试，直接 failed |
| 8 | gate1 | 否 | 已落库卡 → 记 success（停在关卡等裁决） | 无失败分支 |

**决策 D3（评审收口：终态计数基准，唯一口径）**：定义**合格卡 = 通过第 1 层结构清单的卡**（含后续被判 blocked 的卡）。generate 最终批合格卡数 N：
- **N < config `topic_cards_fail_below`(6) → run failed（`too_few_cards`），第 2/3 层不执行，一张不落（含 blocked）**；
- **6 ≤ N < config `topic_cards_min`(8) → partial**；
- **N ≥ 8 → success**；
- 计数**含 blocked 卡**（全 blocked 批 = success，P14 全遮罩）。**两个数各归各（评审二轮定死）**：终态判定用内部合格卡数 N（落 `result.qualified_cards`）；**`result.total_cards` = 实际落库数（candidate+blocked，= N − 低分丢弃）**，作为 P14「已裁决 n/N」分母——低分弃卡永不渲染，若分母用 N 则进度条永远封不了顶。**`result.admitted` 只由 adopt/adopt-all 端点维护（= 已采纳数），score 不写**；P14 完成判定 = 剩余 candidate 数为 0。
- run.result 终态键：`{total_cards, qualified_cards, blocked_ids, discarded_low_score, retry_rounds, clusters, collected, skeletons, drafts_progress}`；**`admitted` 不由 score 写入**，由 adopt/adopt-all 端点在采纳时增量写入（= 已采纳数）。

**score 三层（同 PRD §4.4.2 口径）**：
1. 结构完整性（共用函数，见 D1）；
2. 合规闸门（逐张）：卡全文（claim+titles+angle+risks 文本）casefold 字面匹配档案 `banned_words` → blocked（reason=`系统判的：命中禁用词「X」`）；`sensitive_topics` 同理；values_bottomline 不做字面匹配（软约束归模型风险说明）；
3. 落库：总分 = Σ(维度×config `score_weights`{pain:.3, diff:.3, talk:.2, hook:.2})，round-half-up 1 位小数，**不收模型总分**；总分 ≥ config `topic_score_threshold`(3.6) 且 diff ≥ config `topic_diff_threshold`(3) → candidate；不达标 → 丢弃计 `discarded_low_score`。落库单事务全落或全不落。

**generate prompt 固定要素**（供测试断言）：系统提示含四维锚点表与「风险说明每条必须以「模型说的：」开头」；用户提示含：口径摘要、类型、方向、痛点清单、每篇骨架（快照 id+层）、history_items、负样本列表、`本轮需输出 {card_count} 张卡`。模型自评分维度与锚点一致；**同一轮所有卡共享同一份输入上下文**。

## 5. API 表（全部 `require_password_changed`；profile_id 隔离；跨档案/非库内状态 404）

| 方法 路径 | 语义 | 状态码与备注 |
|---|---|---|
| POST /api/runs | 启动选题 Run | 202 {id, status:'queued'}；body：competitor_ids 必填字段（**空数组在 API 层放行**，由 collect 节点失败承接 §7-1 语义；P12 前端先行拦截）、自动去重；history_ids 可空；type_id 必填且须本档案 **active** 类型（停用/非本档案 → 422）；account/direction 可选；card_count 默认 10，越界（< config topic_cards_min 或 > config topic_cards_max）→ 422；素材 id 非本档案 → 422 |
| GET /api/runs | Run 列表（P20 同源） | 200 分页 {items:[{id, kind, status, low_confidence, error_code, started_at, finished_at, token_usage, progress(节点完成数/8)}], total, page, page_size}；按 id desc |
| GET /api/runs/{id} | Run 详情（P13 轮询） | 200 {id, kind, status, low_confidence, error_code, result, token_usage, started_at, finished_at, nodes:[{seq,node_name,status,retry_count,error,started_at,finished_at,duration_ms}]} |
| POST /api/runs/{id}/cancel | 取消 | 202；已终态 → 409 |
| GET /api/runs/{id}/topics | 本轮卡（P14） | 200 candidate+blocked 全量按 seq；含 `total_cards`（=result.total_cards，分母刷新不丢） |
| POST /api/topics/{id}/adopt | 采纳单张 | 200；非 candidate → 409；成功回写 run.result.admitted |
| POST /api/runs/{id}/adopt-all | 批量采纳全部 candidate | 200 {adopted: n}；无 candidate → 409 |
| POST /api/topics/{id}/reject | 驳回 | 200；reason <10 字 → 422「驳回理由至少 10 字」；**非 candidate（含 adopted/blocked）→ 409**（评审收口：防物理删库内选题）；删行 + rejection 归档 |
| GET /api/topics | 备选选题库（P08） | 200；参数 type_id、status（all/adopted/generating/generated，默认 all）、q、page/page_size；只返回 status ∈ {adopted, generating, generated}；行含 T 编号/主张/类型/**四维微条数据+总分**/generated_count/**last_generated_at（P08 出图列是「最近生成时间」，M3 恒 null→—）**/状态徽标 |
| GET /api/topics/{id} | 选题详情（P09） | 200 全量字段 + 已生成稿件列表（M3 恒 []）；candidate/blocked 状态 → 404（不属于库内选题） |
| GET /api/accounts | 对标账号联想 | 200 本档案竞品 distinct account_name（非空） |
| GET /api/collection-wishlist | 待采集清单（拼装规则评审收口） | 200 {shortfall, suggested_keywords(=本档案赛道+类型名+direction 关键词拼接), suggested_accounts(=本档案竞品 distinct 账号), missing_fields(=按素材统计缺互动数据/缺发布时间的篇数)}；竞品 ≥3 时 shortfall=0 |

## 6. 前端（5 页 + 壳）

- **壳**：侧栏「选题工作台」启用 → /workbench/topic。
- **P12 /workbench/topic**：4 步步骤条 + 竞品多选（≥3 绿标 / <3 琥珀「建议至少 3 篇，不足会降低置信度」）+ 历史多选（选填）+ 类型下拉（active 类型；必填）+ 对标账号联想 + 方向 textarea ≤200 计数 + 卡数步进器 8–12 默认 10 + 吸底「本次将消耗约 N 次模型调用」（N = 4 + 竞品数，估算口径：固定 LLM 节点 3 次（audience/cluster/generate）+ 每竞品 viral 1 次 + 1 次余量；score 为纯规则不占调用）+ `开始生成选题`。
- **P13 /workbench/topic/run/:id**：左 320px 八节点竖列（图标：待运行灰圈/运行中旋环/成功绿勾/失败红叉/blocked 橙盾；失败缩进错误+`重试 2/3`）+ 右横幅（运行中靛蓝/失败红/低置信灰）+ 输出块（result 增量键渲染：素材清单/簇摘要/骨架/第 N 张进度）+ 取消运行；success/partial → 自动跳 P14；failed 按 error_code 映射 CTA（评审收口）：collect_empty/too_few_cards/structure_3rounds → 补素材入口（待采集清单）；profile_incomplete → 去补档案；其余 → 「重试本轮」提示（M5 复用重跑前的替代文案）。
- **P14 /workbench/topic/review/:id**：`已裁决 n/N` 进度条（分母=GET runs topics 的 total_cards）+ 批量采纳 + 三列卡网格（卡头/主张/三标题带钩子小标+复制/差异化对照/痛点引文/对标 Chip 置灰「快照页 M5 开放」/四维条+总分达标绿未达标红/风险徽标双色：模型说的灰蓝·系统判的橙/采纳+驳回）；blocked 卡橙灰遮罩只剩「查看拦截原因」；驳回弹层 ≥10 字实时计数；导出=前端 JSON 下载。
- **P08 /topics**：工具栏（类型下拉/状态分段 全部·未生成·已生成/搜索）+ 表格（T 编号/主张/类型/四维分微条+总分/已生成 N 篇/最近生成时间/状态徽标/操作 查看·用它写稿置灰 M4）。
- **P09 /topics/:id**：主张区大字 + 基本信息 8+2 键值（四维明细/风险说明带模型说的标）+ 三列（标题方向/差异化对照/痛点对标引用 Chip 置灰）+ 已生成稿件列表空态；「用它写稿」置灰提示 M4；「查看来源运行」置灰提示 M5（P20 未做）。
- **P05/P07 引用列表接线（评审收口）**：M3 起 GET /api/articles/{id} 的 usage 从 snapshot 反查填真数据（`被 Run#R{n} 的选题引用`+时间），不再恒空；跳转目标 P20 未做 → 行不可点（纯展示）。

## 7. 测试清单（→ pytest / vitest / 真机）

后端（FakeGateway 同步注入）：
1. §7-1：0 竞品 → collect failed、run failed(collect_empty)、topic 0 行、node_log 8 行（后续 skipped）。
2. §7-2：2 篇 → low_confidence=1、正常落卡可采纳；**恰好 3 篇 → low_confidence=0（边界）**。
3. §7-3：第 3 张缺 angle → 该遍作废（gw 计数+1）；3 遍均缺 → failed structure_3rounds、topic 0 行。
4. §7-4：第 5 张 claim 含禁词（大小写混合验证 casefold）→ blocked 落库+其余 candidate、run success。
5. 总分重算：模型 total 给错 → 落库=系统重算（round-half-up，例 3.75→3.8）。
6. 门槛丢弃：total 3.4 → 不落、discarded_low_score 计数。
7. 数量分支：6 张 → partial；5 张 → failed(too_few_cards) 一张不落（含 blocked 批也不落）；**全 blocked 批（8 blocked）→ success**。
8. 驳回：8 字 → 422；10 字 → 200 + 行删 + rejection 落（含 target_summary）；**adopted 卡 reject → 409**；下一轮 generate prompt 断言含 `已驳回主张：<summary>｜理由：<reason>`。
9. 采纳/批量：candidate→adopted；再采纳 409；adopt-all 计数与 result.admitted 回写；P08 只含 adopted/generating/generated。
10. 快照：启动建 N 条 snapshot（含 word_count/metrics/type_name 定格）；改原文 → content_copy 不变；删被引用文章 → 400。
11. 取消：cancel → 终态 failed(cancelled_by_user)、后续节点 skipped。
12. 隔离：B 访问 A 的 run/topic → 404；GET /api/topics/{id} 对 candidate/blocked → 404；引用 B 素材 → 422；type_id 停用 → 422；competitor_ids 重复传 → 自动去重后只建对应快照。
13. 自愈：预置 running run → lifespan → failed(service_restart)。
14. 节点重试：gw 前两次抛错第三次成功 → retry_count=2、节点 success（且不与 gateway 内部重试双计）。
15. 补缺（评审）：node1 档案缺必填 → failed(profile_incomplete)；node5 0 簇 → failed(cluster_empty)；card_count 7/13 → 422。
16. usage 接线：run 引用后 GET /api/articles/{id} usage.items 含 run 引用行。

前端（vitest）：
1. P12：<3 琥珀/≥3 绿标；必填缺拦截不发 POST；卡数 8–12 钳制。
2. P13：节点状态渲染（running/failed 缩进/blocked 橙盾）；failed 态按 error_code 映射 CTA 文案。
3. P14：卡渲染（钩子小标/四维条/总分色/风险双色徽标）；驳回 <10 字拦截；批量采纳发 adopt-all；blocked 遮罩；分母取 total_cards。
4. P08：过滤发参；last_generated_at null 显示 —。
5. P09：8+2 全字段渲染；置灰按钮提示。

真机走查（真 LLM 一轮，成本 ≈ 5+竞品数次调用）：竞品 1 篇（low_confidence）+ 卡数 8 → P13 观察节点 → P14 采纳 2 驳回 1（理由）→ P08 出现 2 条 → P09 全字段 → P05 被引用列表出现真数据 → 重启持久 → 截图 `.stitch/work/m3-walkthrough/`；走查后库重置出厂。

## 8. 开口问题（不阻塞 M3）

1. 全局规则库+类型附加禁词+中危扣分：M6 收尾前拍板（拍板③留痕）。
2. token_usage 字符估算，P20 前不精确化。
3. 复用输入重跑 POST /api/runs/{id}/rerun：M5 与 P20 一起。
4. PRD §7-2 笔误留痕（评审建议）：PRD 原文「3 篇竞品 → run 标 low_confidence」与 §3.5「<3 篇」矛盾；本规格按 §3.5 阈值口径实现（<3 才标），验收走查用 1 篇（与 §7 真机走查一致）。

## 9. 评审记录

- **2026-12-13 第一轮（子代理评审）：❌ 已修**——①D1 落死 generate/score 产出权（generate 一次产出完整草稿含自评分；score 只校验+重算总分；结构清单共用 validate_card_structure，重试环在 generate）；②D3 终态计数唯一口径（合格卡=过第 1 层，含 blocked；<6 failed 一张不落、6–7 partial、≥8 success；删除正文自我盘问句）；③负样本形状定死 `已驳回主张：<summary>｜理由：<reason>` DESC 20 条；④快照红线取「展示性元数据 JOIN 豁免 + 正文只读快照」并扩 word_count/metrics/type_name 三列（PRD §3.2 规则 2）；⑤topic.status 改 VARCHAR(20) 全域定死（+generating/generated）；⑥run/node_log.status 补 blocked 同改 VARCHAR；⑦补 GET /api/runs 列表行与详情缺字段；⑧全局规则库改判推迟 M6 并记拍板；⑨RESTRICT 偏离 PRD §4.7 记拍板 + articles DELETE 改造进 §1；⑩history_ids 消费落死（history_items 含 prior_claim 进 generate，diff 维不再盲评）；⑪取消一律 skipped；⑫reject 非 candidate 一律 409；⑬阈值全部 config 化清单（3.6/3/权重/8–12/6/20/30 字）；⑭result 增量提交时机逐节点定死 + P14 分母 total_cards + adopt 回写 admitted。**建议全收**：总分 round-half-up、generate JSON 信封 {"cards":[...]}、§7-2 PRD 笔误留痕（§8-4）、测试补 4 组、score 原子性、P13 CTA 映射、casefold、去重、停用类型 422、非库内 404、P08 last_generated_at、采集清单拼装规则、P05/P07 usage 接线。
- **2026-12-13 第二轮（同一子代理复审）：❌ 4 项已处理**——①「ORM 与迁移漂移」系时序错位：模型修订在工作树完成并验证后、复审派发在提交 e1513a0 之前，评审按 HEAD=6d365ec 读取（当时修订未入库）；现 HEAD 42908ca 已含全部修订（run/node_log/topic status=String(20)+取值域注释、snapshot 三列含 metrics default=dict、topic_cards_max 已进 config），已核对无误；②node 7 改「纯规则节点」（D1 之下 score 不调模型），失败分支同步改规则异常不可重试；③结构完整性清单 1–7 逐条恢复正文（含 PRD §4.4.3「可反驳、非话题名」的可执行判定：谓语标记缺失或「聊聊/谈谈/介绍一下/说说」开头即拒收）；④result 键语义定死：total_cards=实际落库数（P14 分母）、qualified_cards=内部合格卡数（终态判定）、admitted 只由 adopt 端点维护、P14 完成判定=剩余 candidate 为 0。建议全收：成本估算改 N=4+竞品数（score 纯规则后）、competitor_ids=[] API 放行由 collect 承接成文、card_count 越界注明依据 topic_cards_min/max（已在 config）。
- **2026-12-13 第三轮（新子代理收口复审）：❌ 1 处已修，✅ 收口**——①result 键语义残留矛盾：§2 增量时机与 §4 终态键清单仍是二轮前旧文（含 `admitted(=candidate 数)`），与 D3「admitted 只由 adopt 端点维护」冲突且漏 `qualified_cards`；已改三处：§2 score 后写键改为 `total_cards / qualified_cards / blocked_ids / discarded_low_score / retry_rounds`，§4 终态键清单补 `qualified_cards` 并注明 admitted 由 adopt 端点增量写入，§8-4 走查篇数与 §7 统一为 1 篇。其余 14+4 项两轮修改经逐条核对均已落在正文（D1→§4 L79、D3→L101–105、结构清单→L81–88、负样本→L75、双层重试→§2 L21、取消→L22、API 表、测试 16 组↔验收 §7-1/2/3/4/8/12/13 一一对应）；PRD §3.2/§3.5 与 config 口径相符。**规格定稿。**
