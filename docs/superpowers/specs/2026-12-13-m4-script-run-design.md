# M4 设计规格 · 写稿 Run 层（6 节点 + A/B 强制异构 + article_version 首落地 + gate2 人在环）

| 项 | 状态 |
|---|---|
| 状态 | 定稿（两轮评审收口，见 §9） |
| PRD 对应 | §2.3/§2.4 状态机、§3.1 双通道、§3.2 快照与版本、§3.5 阈值、§4.5 口播稿全节、§4.7 异常矩阵；验收 §7-5/6/9/10/11 |
| 页面对应 | P15 写稿工作台·输入 / P16 运行中 / P17 A/B 裁决（P18 快照页、P19 提词卡、P10/P11 备选文章库 → M5） |
| 上游依赖 | M1（认证/档案）、M2（article/deconstruct/字数口径）、M3（run/node_log/snapshot/rejection 基座、topic 状态、编排注入模式、claim/casefold/负样本范式） |
| 本模块拍板 | ①claim 二选一按 PRD「同 run 续跑」实现：claim 节点 blocked + `result.claim_candidates` + 线程内 Event 等待（≤ config `claim_wait_seconds`=900s，期间分片检查取消与选择），`POST /api/runs/{id}/claim-choice` 唤醒后从 structure 续跑；等待期服务重启 → 既有自愈 running→failed 兜底；超时 → 节点 failed(`claim_ambiguous_timeout`)。**并发约束（评审收口）**：claim 等待占用 executor 一席（max_workers=2），两个 run 同处等待将使后续 run 静默排队最长 900s——单用户单档案场景可接受，P16 的排队提示与 P20 一起（M5）补。②node_log 每节点一行（seq 1–6），A/B 双份产出摘要并排进 `output_ref`（不按篇拆行）。③八结构 × 六段配比为内置常量模板库（段标签固定：钩子/共鸣/主张/论证/金句/行动，配比=该段目标时长占比）；模型给的 structure_type 不在 8 枚举内 → 用默认均分配比并标 low_confidence（PRD「无匹配模板」）。④compliance 门①本期只挂个人规则（档案禁词/敏感话题 casefold，同 M3 口径）；全局规则库延续 M3 拍板③（M6 收尾前拍板）。⑤复用率口径：与最近 config `reuse_compare_recent`(20) 篇已采纳稿（status∈{adopted,published} 的 current_version.content）分句比对，句子 normalize（去标点/空白）后完全相同计重复；重复句数÷本稿总句数 >30% 不放行；无历史稿时=0%。⑥timing 校准是「把初稿交给模型按偏差扩/缩」的单次调用（非重写）；偏离 >25% 才退回 colloquial 整段重写。⑦package 一次 LLM 调用产出 {title(≤30字), prompt_card 六行}，标题为模型包装（不用 topic.titles 原文）；提词卡失败 → 稿件照常落库、prompt_card.rows=[]+待重算标。⑧script 驳回负样本注入 colloquial prompt，形状 `已驳回稿件：<title>｜理由：<reason>`，DESC 20（复用 negative_samples_max）。⑨topic 联动（评审收口修订）：script run 启动 → topic.status=generating；**终态回退按「启动前状态」：run success/partial（有稿）→ generated；failed/blocked → generated_count>0 ? generated : adopted**（直接回 adopted 会把「已生成 N 篇」打成「未生成」，违反 PRD §2.4）；generated_count/last_generated_at 只由 adopt 端点维护（与 M3 admitted 同口径）。⑩稿件落库 status='draft'（PRD 状态机 draft→adopted→published；M4 到 adopted；驳回=删 article+version+prompt_card 行 + rejection(script) 归档）。⑪P17「导出提词卡」M4 置灰提示 M5（P19 页面 M5 做，表与数据本期落）。⑫P15 成本估算文案「本次将消耗约 7–15 次模型调用」。⑬同化注入=所选历史/备选稿每篇前 2 句做风格 few-shot + 其 M2 六格 claim 列表做论点黑名单；异化注入=竞品四层骨架。**⑭稿件编号（评审收口补）**：article 加 `script_no INTEGER NULL` 列（generated 专用），package 落库同事务取「档案内 max(script_no)+1」自增（PRD §4.5.3 明文「档案内自增」，不照抄 M3 的 T-{id:03d} 全局递增），展示 `S-{script_no:03d}`；P17 栏头与 GET run/articles items 均带 display_no。**⑮claim 取源落地（评审收口补，四优先级各归其位）**：P15 选中 topic → 主张预览默认回填 topic.claim（=②继承传入），预览行可编辑（改写=①用户指定），另有「让模型重新立主张」勾选（opt-in，=④问模型，二选一面板仅此路径可达、保持低频）；③A 篇已立=B 篇永不触发 claim 调用。**⑯合规报告展示位（评审收口补）**：compliance 门①/门②命中项随 version.indicator.hits=[{source: model\|system, text}] 落库，P17 栏底左端「本轮未通过项」摘要渲染，GET run/articles 与 GET /api/articles/{id} version 块透出。**⑰M4 新增 config 键清单（评审收口补）**：`timing_ok_band=0.05 / timing_rewrite_deviation=0.25 / timing_max_rewrites=2 / colloquial_max_rewrites=2 / sentence_overrun_max=0.2 / formal_words_max_hits=3 / reuse_rate_max=0.3 / reuse_compare_recent=20 / claim_wait_seconds=900 / script_duration_min=30 / script_duration_max=300 / script_structure_types=[8 枚举]`（书面词表为内置常量，PRD「内置」口径，不 config）。 |

## 1. 范围与边界

**做**：迁移 0004（`article_version`、`prompt_card` 两表 + `articles.script_no` 补列；run.kind 已含 script 无需动）；`script_run_service.py` 6 节点编排（复用 M3 注入模式与快照定格——素材校验+建快照抽到共享 `run_common.py`，topic/script 两编排器共用）；A/B 双稿强制异构；claim 四优先级 + 二选一等待恢复；timing 本地校准三分支（±5% 不调模型 / >25% 退回重写 ≤2 / 5–25% 模型校准）；compliance 双门（个人合规 casefold → blocked；语言硬规则 → 本地 `script_metrics.py` 计算 + 命中让模型改写一次、判改写后那份）；package 落库（article origin=generated + article_version v1 + prompt_card）；gate2 裁决（采纳/驳回 ≥10 字、负样本）；topic 状态联动；P15/P16/P17 三页 + 侧栏「写稿工作台」启用 + P08/P09「用它写稿」从置灰变可用（带 topic_id 进 P15）；GET /api/articles/{id} 对 generated 补版本信息。

**不做（留后续模块）**：P18 快照页、P19 提词卡页与导出/打印、P10/P11 备选文章库列表/详情、修订（手改+局部重跑 v2+，验收 §7-7）、标记已发布（§7-16）、P20 运行记录页与复用输入重跑、全局规则库与中危扣分（拍板④）；竞品自动抓取（永不）。

## 2. 执行模型（script orchestrator）

- `app/services/script_run_service.py`：模块级 `ThreadPoolExecutor(max_workers=2)` + `_session_factory`/`_gateway_factory`/`_submit` 注入点（沿用 M2/M3 模式）；lifespan 启动自愈复用 M3 的 `reset_running_on_startup` 泛化为按 kind 处理（或本模块自带同款函数——评审定：M3 函数已按全表 queued/running 处理，两模块共用 M3 那份即可，main.py 不重复调用）。
- 节点串行 1–6；每节点一行 node_log；双层重试归属与 M3 相同（gateway 传输 ≤2 / 节点语义 RetryableNodeError ≤3 带 terminal_code / 业务 NodeFail 不消耗重试）。
- **A/B 执行结构**：claim 1 次（B 继承 A）；structure/colloquial/timing/compliance/package 每节点内先 A 后 B 串行；任一篇不可恢复失败 → 节点 failed → 后续 skipped、run failed（单篇 blocked 不是失败——见 §4 compliance）。
- **取消**：同 M3（节点边界检查；claim 等待期内分片检查）。
- **result 增量键（P16 数据源）**：claim 后 `claim`；structure 后 `structures`（{a:{type,reason,segments:[{label,seconds}]}, b:{...}}）；colloquial 后 `drafts`（{a:{paragraphs:[6 段文本]}, b:{...}}）；timing 后 `timing`（{a:{est_duration,deviation,ok}, b:{...}}）；compliance 后 `compliance`（{a:{hits:[{source,text}],blocked,rewritten}, b:{...}}）；package 后终态键 `articles`（{a:article_id|null, b:article_id|null}）、`discarded_blocked`（被拦篇数）。

## 3. 数据模型（迁移 0004_m4）

### 3.1 `article_version`（验收 §7-7 的落点，本期 v1 首落、修订 M5）

| 列 | 类型 | 说明 |
|---|---|---|
| id | INT PK | |
| article_id | FK articles CASCADE | 仅 origin=generated |
| version_no | SMALLINT | v1 起；**UNIQUE(article_id, version_no)**（以 FK 列打头，MySQL 直接复用作 FK 索引，不与 M2 教训冲突——该约束是业务唯一性，非查询二级索引） |
| content | TEXT | 六段全文，段落以 `\n\n` 分隔 |
| paragraphs | JSON | [{label, text, seconds}] 六段（含显式段标签与段级预计秒数） |
| word_count / est_duration_sec | INT | 系统按字数口径重算（不收模型值） |
| indicator | JSON | {sentence_overrun_rate, formal_word_hits, reuse_rate, timing_ok, deviation, **hits**}（hits=合规报告 [{source, text}]，拍板⑯） |
| structure_type | VARCHAR(20) | 实际使用的结构（8 枚举之一） |
| structure_reason | VARCHAR(300) | 「模型随机」或 B 篇自选时的理由；用户指定=空 |
| timing_ok | TINYINT | 未达标稿=0（PRD §4.7：明确显示偏离，不静默通过） |
| created_by | VARCHAR(10) | system / user（修订 M5 用） |
| created_at | DATETIME | 版本不可变：无 UPDATE 入口 |

**UNIQUE 索引运维注意（评审收口）**：`uq_article_versions_article_version` 兼作 article_id 的 FK 索引——未来若要单独 drop 该索引会触发 MySQL 1553（FK 依赖），必须整表 drop 或先删 FK 约束；本期 downgrade 是整表 drop，无此问题。

### 3.2 `prompt_card`

id、article_version_id FK **CASCADE**（版本删卡随之）、segments JSON（六行：{seg, first_prompt, seconds, cumulative, breath, emphasis}）、export_at NULL（M5）、created_at。稳定结构对应 PRD §4.5.3 提词卡表。

### 3.3 既有表动用

- `article`：origin=generated 落库（title=package 包装标题、content=v1 全文冗余、type_id 继承 topic.type_id、topic_id=来源选题、**script_no=档案内自增（拍板⑭）**、status='draft'、current_version_id=v1 id、est_duration_sec/word_count 系统重算）。
- `topic`：status adopted→generating→generated 联动（拍板⑨）；generated_count/last_generated_at 由 adopt 端点维护。
- `run`：kind='script'；input_snapshot={profile_version, topic_id, claim?, duration_sec, structure_mode(user/random), structure_type?, refs_assimilation[], refs_contrast[], extra_brief?}；status 四终态语义：success=两篇待裁决、partial=一篇被拦、blocked=两篇都被拦（不落库）、failed=节点失败。
- `rejection`：target_kind='script'、target_id=article_id、target_summary=title。

## 4. 节点契约（6 节点，A/B 双份）

**决策 D4（产出权与本地计算器归属）**：LLM 只负责产文本（骨架/初稿/校准/改写/包装）；**一切指标由系统本地算**——`app/services/script_metrics.py` 纯函数：`count_sentences`（按 。！？；？切分）、`sentence_overrun_rate`（>max_sentence_len 的句数占比）、`formal_word_hits`（内置书面词表：首先/其次/再者/综上所述/值得一提的是/总而言之/与此同时/相对而言…≥3 退回）、`reuse_rate`（拍板⑤口径）、`est_duration`（复用 text_metrics 字数口径 ÷ 档案语速）。模型返回的字数/时长/指标一律丢弃。

| # | 节点 | LLM? | 输入 → 输出（output_ref 摘要） | 失败分支 |
|---|---|---|---|---|
| 1 | claim | 仅④ opt-in 时 | 优先级（拍板⑮）：① input_snapshot.claim（用户改写）/② 默认回填的 topic.claim → 直接采纳不调模型；③ A 篇已立 → B 篇永不触发；④「让模型重新立主张」opt-in → 问模型出**单一主张**（prompt 明示「只允许一个」）；模型返回两个并列 → 节点 blocked + `result.claim_candidates` + Event 等待（拍板①） | 等待超时 → failed(`claim_ambiguous_timeout`)；模型主张为空/解析失败 → 可重试 |
| 2 | structure | 是（A/B 各 1） | 主张+类型+structure_mode → 六段骨架（段标签+配比+每段要点）；A=指定或模型选（理由必填），B=强制与 A 不同（用户指定时 B 从剩余 7 个模型选+理由；随机时两篇都模型选且必须不同） | 结构名不在枚举 → 默认模板+low_confidence；B 选出与 A 相同 → 可重试（反馈「必须不同」）；残缺 → 可重试 |
| 3 | colloquial | 是（A/B 各 1，重写 ≤2） | 骨架+语言习惯+同化 few-shot+论点黑名单+异化骨架+负样本 → 六段口语稿；**正文一律只读本轮快照（红线与 M3 同，显式收口）** | 段数≠6 或空段 → 整遍重试（重写计数）；耗尽 → 节点 failed |
| 4 | timing | 本地+校准调用（0–1 次/篇） | 初稿 → 本地算时长；±5% 内不调模型直接过；>25% → 退回 colloquial 重写（≤2 次，重写后重新计时）；5–25% → 校准调用（扩/缩指令）→ 重算；两次后仍不达标 → 取最接近版本，timing_ok=0 继续 | 校准调用失败 → 可重试 |
| 5 | compliance | 改写命中才调（≤1 次/篇） | 门①个人合规 casefold（claim+正文+title 预留）→ 命中=该篇 blocked（高风险词进 risks 带「系统判的」前缀），**不落库**；门②语言硬规则（超标率>20% ∨ 书面词≥3 ∨ 复用率>30%）→ 命中让模型按命中项改写一次 → **判改写后那份** → 仍不过 → 节点 failed（可重跑） | 改写仍不过 → failed(`compliance_fail:<篇>`) |
| 6 | package | 是（A/B 各 1） | 定稿 → {title, prompt_card 六行} → 落库 article(draft)+article_version v1+prompt_card（单篇单事务） | title/卡失败 → 稿件仍落库、card.rows=[] 待重算；落库失败 → 可重试 |

**run 终态（gate2 语义）**：两篇均 blocked → run=blocked、两篇均不落库（PRD §4.7）；恰一篇 blocked → run=partial（被拦篇不落库）；两篇落库 → run=success → P17 裁决：采纳（draft→adopted + topic 计数回写）/驳回（≥10 字 → 删行 + rejection(script)）。裁决完成判定=剩余 draft 数为 0（P17 无强制跳转，裁决后按钮锁定）。

**colloquial prompt 固定要素（供测试断言）**：系统提示含「六段结构（钩子/共鸣/主张/论证/金句/行动）」「每条以「模型说的：」开头的风险说明不需要（稿件不产 risks）」；用户提示含：主张、结构模板（type+每段要点与目标秒）、语言习惯、同化 few-shot（每篇前 2 句）、论点黑名单（历史/备选 M2 六格 claim 列表）、竞品骨架（四层）、负样本（拍板⑧）、目标时长与字数区间（语速×时长×0.95–1.05，验收 §7-9 断言用）。**同一篇内所有轮共享同一输入上下文；A/B 的 colloquial 相互隔离（B 不看 A 稿，防同质化只靠结构互异+独立调用）**。

## 5. API 表（全部 `require_password_changed`；profile 隔离；非本档案/非库内 404/422）

| 方法 路径 | 语义 | 状态码与备注 |
|---|---|---|
| POST /api/script-runs | 启动写稿 Run | 202 {id, status:'queued'}；body：topic_id 必填（须本档案库内三态之一，否则 404/422）；duration_sec 必填 30–300；structure_mode 必填 user/random；structure_type user 时必填且在 8 枚举（422）；refs_* 素材归属校验 422；extra_brief ≤100；claim 可空（默认后端回填 topic.claim，见拍板⑮）；force_model_claim 可空 bool（④ opt-in）；启动即建快照+topic→generating |
| GET /api/runs/{id} | 详情（P16 轮询） | 复用 M3 端点（kind 字段区分） |
| POST /api/runs/{id}/claim-choice | 二选一裁决 | 200；仅当该 run 处于 claim 等待（result.claim_candidates 存在且节点 blocked）→ 否则 409；body claim 必须是候选之一 → 422 |
| GET /api/runs/{id}/articles | 本轮稿件（P17） | 200 {claim, items:[{id, display_no: S-{script_no:03d}, version_no, title, structure_type, structure_reason, paragraphs, indicator(含 hits), timing_ok, prompt_card, status: draft|adopted}]}；blocked 篇不出现 |
| POST /api/articles/{id}/adopt | 采纳单篇 | 200；draft→adopted（非 draft 409）；回写 topic：generated_count+1、last_generated_at=now、status=generated |
| POST /api/articles/{id}/reject | 驳回单篇 | 200；reason <10 字 → 422「驳回理由至少 10 字」（路由层校验，同 M3）；非 draft → 409；删 article（version/card 级联）+ rejection(script) 归档（target_summary=title） |
| GET /api/articles/{id} | 稿件详情扩展 | origin=generated 时响应追加 `version`: {version_no, content, paragraphs, indicator(含 hits), structure_type, structure_reason, timing_ok, prompt_card}（合规报告展示位=拍板⑯；本期测试断言用，详情页 M5） |

## 6. 前端（P15/P16/P17 + 壳）

- **壳**：侧栏「写稿工作台」启用 → /workbench/script；P08/P09 的「用它写稿」从置灰变可用 → /workbench/script?topic={id}（P09 同）。
- **P15 /workbench/script**：4 步步骤条（选择选题→配置→运行中→双稿裁决）；选题卡片选择器（弹层列库内 topic：主张+类型+已生成 N 篇，选中回填主张预览）；URL 带 ?topic= 时自动选中；**主张预览行默认回填 topic.claim 且可编辑（改写=拍板⑮①），旁有「让模型重新立主张」勾选（④ opt-in）**；时长分段 60/90/120/180/240+自定义（30–300 钳制）+「预计字数 ≈ 语速×时长」；结构 9 卡（模型随机+8 枚举，互斥单选）；参考双弹层（同化=全部历史+备选 adopted，行带琥珀「未发布」标，默认全选历史与备选；异化=active 竞品，默认不选）；两区说明文案（同化「保持你的语言风格，避免重复自己讲过的论点」/异化「借爆款骨架，避开它们已占的角度」）；补充口径 ≤100 计数；吸底「本次将消耗约 7–15 次模型调用」+「开始写稿」；必填缺拦截不发 POST（无选题/无时长/无结构/user 无结构值）。
- **P16 /workbench/script/run/:id**：左 300px 六节点竖列（图标语义同 P13；claim 节点可呈 blocked 橙盾）；右双栏稿位（structures 出现→渲染两栏段标题骨架；drafts 出现→填正文；timing/compliance 出现→各自横幅：timing 未达标红条「偏离目标 +N%」、compliance 命中橙条带「模型说的/系统判的」徽标）；**claim 二选一面板**（claim 节点 blocked 且 result.claim_candidates 存在 → 居中覆盖面板两选项，选中即 POST claim-choice → 继续轮询）；success/partial/blocked → 自动跳 P17；failed 按 error_code 映射 CTA（claim_ambiguous_timeout → 回 P15 重开；compliance_fail → 「重试本轮」提示文案 M5 复用重跑前的替代；其余 → 回 P15）。
- **P17 /workbench/script/review/:id**：顶部固定「本轮共用主张」条；等宽双栏（栏头 S 编号+稿 A/稿 B+structure_type Chip，无按钮）；六段正文（段标签+段预计秒数灰字）；指标条两栏同行对齐（字数/预估时长[达标绿未达标红]/单句超标率/书面词/复用率，两篇差异>阈值项高亮）；栏底左端「本轮未通过项」摘要（含命中项与「模型说的/系统判的」徽标，拍板⑯）+右下成对按钮「驳回（红描边）+采纳（绿实心）」严格同基线；blocked 栏整栏降透明度（M4 blocked 篇不落库，此态出现在 partial 时单栏缺失提示「本篇被拦，不可见」）；单栏采纳后另一栏按钮置灰「本轮已锁定」；驳回弹层 ≥10 字实时计数；吸底「导出提词卡」置灰提示 M5（拍板⑪）；run=blocked 时整页显示 blocked 原因清单、无操作按钮。

## 7. 测试清单（→ pytest / vitest / 真机）

后端（FakeGateway 同步注入，沿用 topic_helpers 模式新建 script_helpers）：
1. §7-9：目标 120s 语速 260 → 初稿字数在 296–328 区间内 → timing **零模型调用**（gw.calls 断言无 timing 校准消息）。
2. §7-11：A/B 同主张；用户指定结构 → A=指定、B 结构≠A 且 reason 非空；**claim 调用次数=仅④路径才 >0**——默认（继承 topic.claim）0 次、④ opt-in 1 次（拍板⑮三断言）；B 篇永不触发 claim。
3. §7-10：初稿超标率 25% → 触发改写一次；改写后仍 25% → 节点 failed(compliance_fail)、run failed、稿件 0 落库。
4. timing 三分支单测（script_metrics + 编排桩）：±5% 过 / 5–25% 校准 1 次达标 / >25% 重写 2 次后取最接近 timing_ok=0。
5. claim 四优先级（拍板⑮）：默认（无改写无④）→ **0 次调用**直接用 topic.claim；「让模型重新立主张」opt-in → 1 次调用；模型返回两候选 → 节点 blocked+等待 → claim-choice 唤醒 → 从 structure 续跑（node_log 1–2 无 skipped）；等待中取消 → failed(cancelled_by_user)；等待超时 → claim_ambiguous_timeout。
6. 合规门①：正文含档案禁词（casefold）→ 该篇 blocked 不落库；两篇全中 → run=blocked；恰一篇 → partial+另一篇可采纳。
7. 复用率：预置 1 篇已采纳稿，新稿与之共享 >30% 相同句 → 触发改写；改写后 <30% → 过。
8. 采纳/驳回：draft→adopted+topic.generated_count+1+last_generated_at；再采纳 409；驳回 8 字 422/10 字 200+行删+rejection(script)；P17 items 只含 draft/adopted。
9. 落库：v1 行（word_count/est_duration 系统重算、indicator 六键含 hits、timing_ok、structure_reason 仅随机/B 自选非空）；prompt_card 六行；article.status=draft、**script_no 档案内自增回填**、topic_id/current_version_id 回填；GET /api/articles/{id} 含 version 块。
10. §7-5 联动：连续 3 轮 script run 各采纳 1 篇 → topic 未生成→生成中→已生成 1/2/3 篇（status 序列断言）。
11. §7-6：5 历史+2 备选（预置 adopted generated 稿）→ run 启动建 7 条快照。
12. low_confidence（退化口径按 PRD §3.1 收口：历史≥1 或 竞品≥1 都不标，仅档案才标）：refs 双空 → run.low_confidence=1 照跑（prompt 只挂档案）；仅历史 → 0；**仅竞品 → 0**（三断言齐）。
13. 隔离：B 访问 A 的 run/稿件 → 404；引用 B 素材 → 422；topic 非库内（candidate/blocked）→ 422。
14. 自愈：预置 running script run（含 claim 等待态）→ lifespan 自愈 → failed(service_restart)、claim 等待 Event 无人唤醒不阻塞进程退出（线程守护/等待可中断）。
15. 节点重试：structure gw 前两次抛错第三次成功 → retry_count=2 节点 success（B 篇继续正常）。
16. 负样本：预置 1 条 script rejection → colloquial prompt 断言含 `已驳回稿件：<title>｜理由：<reason>`。
17. S 编号（评审收口）：同档案两轮各采纳 1 篇 → script_no 1、2 递增；display_no=S-001/S-002；跨 run 不重号。

前端（vitest）：
1. P15：必填缺拦截不发 POST；时长自定义钳制 30–300；结构 9 卡互斥；同化区默认全选历史。
2. P16：节点列渲染；claim 二选一面板选择发 claim-choice；timing 红条/compliance 橙条；终态自动跳 P17。
3. P17：双栏指标同行、达标色；采纳→按钮锁定+另一栏置灰；驳回 <10 字拦截；blocked run 显示原因清单无按钮；导出提词卡置灰提示 M5。
4. P08/P09：「用它写稿」可点且带 topic 参数跳 P15。
5. article detail version 块渲染（轻量）。

真机走查（真 LLM 一轮，约 7–15 次调用）：预置 1 个已采纳选题 → P15 选它+120s+模型随机+1 历史 1 竞品 → P16 观察节点（若触发二选一面板则选一次）→ P17 双栏 → 采纳 A 驳回 B（理由）→ P08 该题状态「已生成 1 篇」→ 重启持久 → 截图 `.stitch/work/m4-walkthrough/`；走查后库重置出厂。

## 8. 开口问题（不阻塞 M4）

1. 全局规则库+类型附加禁词+中危扣 0.5：M6 收尾前拍板（延续 M3 拍板③）。
2. 提词卡导出/打印与 P19 页面：M5。
3. 复用率句级相似度的相似阈值（当前=normalize 后完全相同）：实跑若过松，M6 校准时改相似度算法。
4. script run 的「复用输入重跑」：M5 与 P20 一起（claim 等待态的重启恢复届时可加「带候选重开」）。

## 9. 评审记录

- **2026-12-13 第一轮（子代理评审）：❌ 5 必修+3 备注已修**——①S 编号（PRD §4.5.3 首项）规格全文无落点 → 拍板⑭ article.script_no 档案内自增+迁移补列+P17/API/测试 17；②拍板⑨ 失败回退错（generated_count>0 时回 adopted 把「已生成 N 篇」打成「未生成」）→ 改回启动前状态；③测试 12 残留草稿问句 → 退化口径收口+三断言；④claim 等待并发约束未说明 → 拍板①补显式句；⑤config 键清单不全 → 拍板⑰列 12 键+UNIQUE 运维注意（1553）。备注全收：合规报告展示位（拍板⑯ hits 落库+P17 摘要）、colloquial 快照红线显式化、claim 四优先级落地（拍板⑮，避免二选一面板高频误触发）。
- **2026-12-13 第二轮（同一子代理复审）：❌ 3 处文字残留已修，✅ 收口**——五必修三备注实质闭环全部核对通过（HEAD 92ded41）；残留：①测试 5「无指定→1 次调用」与拍板⑮矛盾 → 改为默认 0 次/④ opt-in 1 次三断言；②§3.1 indicator 五键漏 hits → 补为六键含 hits；③§1 迁移枚举漏 script_no 补列 → 补「+articles.script_no 补列」；微痕测试 9「四项」改「六键含 hits」。复审人明示「修完即可定稿收口，无需再轮评审」。**规格定稿。**
