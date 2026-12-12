# M2 设计规格 · 语料库（类型标签 / 历史文章 / 竞品文章 / 模型拆解）

| 项 | 内容 |
|---|---|
| 状态 | 评审中（第二轮） |
| PRD 对应 | §3.5 全局口径、§4.3.1–§4.3.3；验收 §7-16（历史/竞品单版本就地改）、§7-17（版本只属 generated）、§7-18（拆解只读）、§7-19 部分语义 |
| 页面对应 | P03 类型标签 / P04 历史列表 / P05 历史详情 / P06 竞品列表 / P07 竞品详情 |
| 上游依赖 | M1 已交付（认证/守卫/档案/管理面） |
| 本模块拍板 | LLM 供应商 = **智谱 glm-4.6**（约定文档候选转正，V2 同款可复用经验；key 走环境变量，不进仓库） |

## 1. 范围与边界

**做**：类型标签 CRUD+启停+被引用计数；历史文章（`origin=history`）录入/列表/详情/就地编辑/删除；竞品文章（`origin=competitor`）同上 + 对标账号/原文链接/互动数据/归档（active→archived）；两类的**模型拆解**（历史六格、竞品四层，模型生成、只读、缺层 `low_confidence`）；LLM gateway 模块（供应商可换、重试退避统一，已先行落地 commit c381ad3）。

**不做（留后续模块）**：
- 待采集清单内容（P06 按钮置灰占位，数据面在 M3 选题输入）；
- 被引用列表数据（引用=快照，M3 起才有 run/snapshot，M2 详情页展示空态「还没有被引用记录」）；
- `origin=generated` 相关的一切（M4/M5）；
- 类型标签对生成与评分的任何约束（PRD 明示 V3.0 仅归类，二期开放）；
- **语速反算校准**（PRD §3.5「实际时长 ÷ 字数」反算）：V3.0 文章模型**没有「实际时长」字段**（只有估算 est_duration_sec），反算无数据来源——显式推迟到 M6 收尾前拍板（届时要么加人工填实际时长入口，要么砍该能力）；M1 档案页「用历史文章反算」按钮的 tooltip 同步改为「将在后续版本开放」（去掉「M2 上线后可用」的承诺）。

## 2. LLM gateway（`app/llm/gateway.py`，已落地）

- `Gateway` 协议：`chat(messages: list[dict], *, temperature: float = 0.3) -> str`（与已提交实现一致，不引入 json_schema 参数；结构化输出靠 prompt 约定 + `extract_json_object` 解析）。
- `ZhipuGateway`：OpenAI 兼容 `/chat/completions`；网络类错误（HTTP 5xx/429/连接异常）指数退避重试 ≤2 次（`APP_LLM_MAX_RETRIES`），4xx 直接失败不重试；`base_url`/`model`/`api_key`/超时全在 `core/config.py`（`APP_LLM_*` 前缀）。
- `extract_json_object(text)`：容忍 ```json 围栏与前后闲话，取首个 `{...}`；解析失败抛 `ValueError`（服务层喂回模型重试一次）。
- 测试不联网：服务层依赖注入 gateway；conftest 默认 `FakeGateway`（脚本化返回）；真机冒烟已过（1.8s 连通）。
- 拆解失败语义：gateway/解析最终失败 → 拆解记录 `deconstruct_status=failed` + `deconstruct_error`，不阻塞文章保存；前端拆解卡显示「分析失败，可重试」。

## 3. 数据模型（迁移 `0002_m2`）

### 3.1 `article_type`（L1 弱标签）

| 列 | 类型 | 说明 |
|---|---|---|
| id | INT PK | |
| profile_id | INT FK→profiles, CASCADE | 数据隔离键（约定 §3.6） |
| name | VARCHAR(20) | 同档案内唯一（uq_article_type_profile_name） |
| remark | VARCHAR(100) | 选填 |
| status | ENUM(active, inactive) | 停用=不可再被新文章选择，已引用不变 |
| ext_config | JSON | 二期扩展位，默认 `{}` |
| created_at / updated_at | DATETIME | |

### 3.2 `article`（L2/L3 统一文章，M2 只用 history/competitor）

| 列 | 类型 | 说明 |
|---|---|---|
| id | INT PK | |
| profile_id | INT FK→profiles, CASCADE | 隔离键 |
| origin | ENUM(history, competitor, generated) | M2 只写前两个；POST body origin=generated → 422 |
| type_id | INT FK→article_type, SET NULL | 类型可删，删后置 NULL（显示「未分类」） |
| title | VARCHAR(200) | 必填 |
| content | TEXT | 正文（口播稿原文，空行分段，不拆段） |
| source_url | VARCHAR(500) | 竞品必填、历史选填 |
| account_name | VARCHAR(100) | 竞品必填（对标账号） |
| metrics | JSON | 竞品 {likes, collects, comments}；历史 {} |
| published_date | DATE NULL | 历史「发布日期」/ 竞品「发布时间」选填 |
| word_count | INT | 保存时服务端按 §3.3 口径重算 |
| est_duration_sec | INT | `round(word_count / profile.speed_wpm * 60)`（档案语速联动） |
| deconstruct | JSON NULL | 见 §4 契约；NULL=从未分析 |
| deconstruct_status | ENUM(pending, running, done, failed) DEFAULT pending | 拆解异步状态 |
| deconstruct_queued | TINYINT(1) DEFAULT 0 | 合并重拆请求位（running 期间再来一次的记账，见 §4.2） |
| deconstruct_error | VARCHAR(200) NULL | failed 时的原因（如「服务重启中断」「内容过短」） |
| topic_id | INT NULL | generated 专用，M2 恒 NULL |
| status | VARCHAR(20) | history 恒 `published`；competitor ∈ active/archived；generated M4/M5 用 draft/adopted/published（存字符串，M2 不建 ENUM 约束以免后续迁移） |
| current_version_id | INT NULL | generated 专用，M2 恒 NULL |
| published_at | DATETIME NULL | generated 发布回流用 |
| created_at / updated_at | DATETIME | |

**口径对齐**：历史/竞品**无版本表、无版本字段写入**（§7-16/17；`article_version` 表整张推迟到 M4 建——测试断言「metadata 里不存在该表」，不是数行数）。快照表也推迟到 M3。历史文章 `status` 恒 `published`——不设状态筛选（P04 口径）。

### 3.3 字数与时长口径（**对齐 PRD §3.5 全局口径，评审修正**）

- `word_count`：**按字符计、不含标点与空格**（PRD §3.5 字数口径原文），全局固定、不分中英文——实现：遍历正文，剔除空白符与 Unicode 标点类（`unicodedata.category(c)` 以 `P` 开头）后计数。语速 260 字/分、`est_duration_sec`、以及 M4 写稿 timing 节点全部用同一口径，跨模块一致。
- `est_duration_sec = round(word_count / profile.speed_wpm * 60)`，**四舍五入（round-half-up，非 Python 默认的银行家舍入）**：实现用 `math.floor(x + 0.5)`。档案语速改了**不回刷**旧文章（各文章按保存时点的语速计）。
- 排序口径：`sort=date` 时 `published_date` NULL 排最后（两类文章都允许 NULL，必须定死）。

## 4. 拆解契约（`app/services/deconstruct_service.py`）

### 4.1 输出结构（存 `article.deconstruct` JSON）

```json
{
  "mode": "history" | "competitor",
  "layers": {
    "history": {"hook": "一句判断", "resonance": "…", "claim": "…", "argument": "…", "quote": "…", "cta": "…"},
    "competitor": {"hook": "…", "structure": "…", "evidence": "…", "conversion": "…"}
  },
  "missing": ["layer_key", "…"],
  "analyzed_at": "ISO 时间",
  "model": "glm-4.6"
}
```

- `missing` 非空 ⇒ 前端对缺层格显示「未识别到该层」+ `低置信` 灰标（P06 行尾同样）。
- **只读红线**（§7-18）：API 层无任何接受拆解内容的写入口——PUT /api/articles 不接收 deconstruct/deconstruct_status 等字段（pydantic 忽略），前端无输入控件。
- 正文有效字数（§3.3 口径）< 50 不触发，记 `failed`，error=`内容过短，无法分析`。

### 4.2 触发与执行模型（**评审修正：三分决策落死**）

**执行模型**：
- 模块级 `ThreadPoolExecutor(max_workers=2)`（拆解是 I/O 等待型，2 并发足够；不占请求线程）。
- worker 通过**可注入的 session 工厂**拿独立会话：模块变量 `_session_factory`（默认 `SessionLocal`，测试 conftest 换成测试工厂），线程内 `db = _session_factory()` 自行 commit/close——绝不复用请求级会话。
- worker 全程 try/except：任何异常 → `deconstruct_status=failed` + error 摘要；`finally` 里检查 `deconstruct_queued`，若为 1 则清零并**再排一次**（合并的重拆请求）。

**卡死恢复**：应用 lifespan 启动时把所有 `deconstruct_status=running` 的行重置为 `failed`（error=`服务重启中断，请重新分析`）——重启即自愈，无需超时判断；运行期线程异常由 try/except 兜住转 failed。因此 409 永久锁死不存在。

**触发规则与合并**：
1. 创建成功 → 自动排一次拆解（pending→running）。
2. PUT 成功后自动重排；若上一个分析还在 running → 置 `deconstruct_queued=1`（**合并**，不并发跑两遍同一篇），worker 收尾时自动补跑。
3. 手动 POST `/deconstruct`：running 且未 queued → 置 queued；running 且已 queued → 409「已在队列中，请稍候」；其余 → 排一次。语义见 API 表（202）。
4. 排队/重跑统一入口 `schedule(article_id)`：status==running 且未 queued → queued=1；否则**清 queued 位 + 同步置 running** 并提交线程池（评审二轮修正：`schedule()` 提交新运行时清 queued，防止重启后陈旧 queued=1 触发多余补跑）。

**测试确定性**：conftest 把 `_session_factory` 换成测试工厂、并把「提交线程池」替换成**同步直调**（monkeypatch `schedule` 内部的 `_submit`），create→拆解完成即时可见；queued 合并路径用手工置 running 状态再触发的用例覆盖。

### 4.3 Prompt 要点（真机冒烟校准）

- system：口径拆解员，只输出 JSON；给 schema；「每层一句、不超过 60 字；识别不到的层放 missing，不要编造」。
- user：`模式=history/competitor` + 标题 + 正文。
- 解析：`extract_json_object`；失败把解析错误喂回重试一次；仍失败 → `LlmError`。

## 5. API 表（全部挂 `require_password_changed`；数据按当前用户 profile_id 隔离；跨档案访问一律 404）

| 方法 路径 | 语义 | 状态码与备注 |
|---|---|---|
| GET /api/types | 类型列表（含停用）+ usage_count | 200；`?status=active` 可选过滤（文章表单拉可选项用；不带参数=P03 全量） |
| POST /api/types | 新建 | 201；重名 409；name≤20、remark≤100 |
| PATCH /api/types/{id} | 编辑 / 启停 | 200；404 非本档案；改名撞重名 409 |
| DELETE /api/types/{id} | 删除 | 200；404 非本档案；被引用（含已归档竞品的引用，见下）→ 400「该类型已被 N 篇文章使用，请先解绑或停用」 |
| GET /api/articles?origin=history | 历史列表 | 200；参数：type_id、q（标题 LIKE）、sort（date/words，默认 date desc，NULL 日期排最后）、page/page_size（默认 1/20） |
| GET /api/articles?origin=competitor | 竞品列表 | 200；参数：type_id、account、q；**无排序参数**（P06 出图工具栏只有三个控件）；归档行默认不出现，`include_archived=1` 才返回；行内附 `deconstruct_missing`（缺层键数组）与 `low_confidence` 布尔 |
| POST /api/articles | 录入 | 201；body 带 origin；history 必填 title/content（type/日期选填）；competitor 必填 title/content/source_url/account_name/type；`origin=generated` → 422 |
| GET /api/articles/{id} | 详情 | 200；含 deconstruct、deconstruct_status/queued/error、usage 列表（M2 恒空数组，结构预留）、所属类型名 |
| PUT /api/articles/{id} | 就地编辑 | 200；全量提交；**body 不收 origin**（收到且与现值不同 → 422「文章来源不可修改」）；成功后自动重拆解（合并语义见 §4.2）；不接收/不返回任何版本字段 |
| DELETE /api/articles/{id} | 删除 | 200；物理删（M2 无快照引用；M3 起被引用文章删除走快照豁免，届时改） |
| PATCH /api/articles/{id} | 竞品归档/恢复 | 200；body {status: archived\|active}；history 用到则 422 |
| POST /api/articles/{id}/deconstruct | 手动重拆解 | 202 {"status":"running","queued":bool}；已在 queued → 409；running 未 queued → 置 queued |

- `usage_count` 口径：该档案下引用此类型的全部 article 数（**含已归档竞品**——归档不改引用关系，P03 显示与 DELETE-400 判定同源）。
- 错误码沿用 M1 风格：中文 detail；跨档案访问一律 404（不泄露存在性）。

## 6. 前端（5 页 + 壳改动）

- **壳**：侧栏**语料库组**启用（评审勘误：不是「资产组」），子项 类型标签 / 历史文章 / 竞品文章 三项（路由 /types /history /competitor）；资产组（备选选题库/备选文章库）保持置灰到 M3/M5。**M1 遗留措辞修正**：P02 档案页「用历史文章反算」按钮的 tooltip 从「将在语料库（M2）上线后可用」改为「将在后续版本开放」（语速反算已推迟，见 §1）。
- **P03 /types**：列表（标签名/备注/被引用次数右对齐/状态徽标/行尾 编辑·停用）+ 提示条「V3.0 阶段类型仅用于归类与筛选，不影响生成内容与评分」+ 新建/编辑居中 modal（480px，含 modal 底部灰字「更多约束能力（结构偏好、证据要求、评分权重）将在后续版本开放」）+ 空态引导。删除入口在编辑 modal 内「删除」文字按钮（被引用时禁用并注明篇数）。
- **P04 /history**：工具栏（类型下拉/搜索/排序下拉，**无状态与日期筛选**）+ 表格（标题/类型 Chip/发布日期/字数/时长/被引用/操作 查看·编辑·删除）+ 分页；空态与无结果态照出图；「生成」灰标**不实现**（生成回流 M5 才有）。手工录入跳详情新建态（正文粘贴需要大编辑区）。**排序下拉 M2 只有两个选项：发布日期 / 字数**（出图第三个「被引用次数」选项 M3 快照上线后才可用，前端不建无效控件）。
- **P05 /history/:id**：左正文区（标题+正文，编辑态切换）右信息栏（分类/字数/时长/发布日期/来源 + 被引用列表空态）；下方整宽「模型分析结果」六格只读卡 + 「重新分析」；编辑态底部灰字提示「保存后模型分析将重新生成，已生成的快照不受影响」；无任何版本痕迹。
- **P06 /competitor**：工具栏**只有三个控件**（对标账号下拉/类型下拉/搜索——与出图一致，无排序）；表格列含互动数据三数字并排 + 拆解完整度四格小方块（缺层空心，数据来自行内 `deconstruct_missing`）+ 低置信灰标；「待采集清单」次按钮置灰（title 注明 M3 开放）。
- **P07 /competitor/:id**：三段卡片（基础信息/文章内容/模型分析·四层）+ 引用记录空态 + 吸底「保存」「保存并去选题」（去选题 M3 前先跳占位提示）。
- 保存后拆解异步刷新：详情页轮询 GET（2s×15 次）直到 done/failed，期间拆解卡显示「分析中…」（queued=true 时显示「排队中…」）。
- 元素断言基线（§7-18）：四层/六格区域**无 input/textarea**；删除确认文案注明「不影响已生成的快照」（前瞻语义）。

## 7. 测试清单（→ pytest / vitest / 真机）

后端（映射验收）：
1. 类型 CRUD：新建 201/重名 409/`?status=active` 过滤断言/被引用 DELETE 400（含「归档竞品也算引用」用例）；usage_count 断言；未引用的删除 200 且文章不受影响（FK SET NULL 行为由服务层显式置空保证，SQLite/MySQL 行为一致）。
2. 类型隔离：B 档案看不到 A 的类型（列表与 PATCH/DELETE 404）。
3. 历史文章 CRUD：建（word_count 按 §3.3 口径断言——含标点空格样例文）、就地改（**DB metadata 断言不存在 article_version 表**；updated_at 变化）、删除。
4. 竞品文章：必填校验 422（缺 source_url/account_name/type）、归档→列表默认不出现→include_archived 可见→恢复；origin=generated 422。
5. 隔离与 404：B 访问 A 的文章详情/PUT/DELETE 全 404。
6. 拆解只读：PUT body 带 deconstruct/deconstruct_status → 422 或被忽略（断言响应与库里不变）。
7. 拆解执行（FakeGateway + 同步调度）：成功（六层齐）、缺层（missing=[cta] → deconstruct.missing 语义）、gateway 异常（failed + error）、内容过短 failed；创建自动触发、PUT 重触发；PUT-while-running 置 queued、worker 收尾补跑（手工驱动的状态机用例）；手动 POST running 未 queued → 202 queued=true、已 queued → 409。
8. 启动自愈：预置 running 行 → 调 lifespan 重置逻辑 → failed + 「服务重启中断」。
9. 分页/筛选：类型过滤、q 命中、sort=date NULL 排最后、include_archived、competitor 行内 deconstruct_missing/low_confidence 字段。
10. est_duration 联动：不同 speed_wpm 两档案各存各的时长；字数口径跨模块一致性（同一文本 word_count == PRD 口径参考实现的输出）。

前端（vitest）：
1. /types 新建重名提示、停用二次确认。
2. /history 空态文案、筛选无结果态；断言不存在「生成」灰标与版本数列。
3. P05/P07 拆解区只读元素断言（无输入控件）+「重新分析」点击发 POST。
4. P07 必填（标题/正文/原文链接/对标账号/类型）空提交被拦截。
5. 保存后拆解「分析中/排队中→完成」轮询态切换（mock 定时）。

真机走查（Edge+Playwright，脚本留 .stitch/work/）：
注册新号 → 建类型 → 录历史文章（真 LLM 拆解一次，六格有内容）→ 编辑正文 → 拆解重算 → 录竞品（真 LLM 四层）→ 列表筛选 → 删除/归档 → 重启后端验证 running 自愈与数据仍在 → 截图留档。admin 旧号不复用（保持出厂态）。

## 8. 开口问题（不阻塞 M2）

1. P04「被引用 N 次」M2 恒 0（无 run/snapshot），列保留、值恒 0——M3 起真实。
2. 竞品「保存并去选题」M2 跳占位提示页，M3 接真路由。
3. 删除语义 M2 物理删；M3 快照上线后改「被引用过→快照豁免」，届时迁移。
4. 语速反算校准：推迟到 M6 拍板（见 §1 不做清单）。

## 9. 评审记录

- **2026-12-13 第一轮（子代理评审）：❌ 5 个问题已修**——①字数口径改对齐 PRD §3.5（不含标点与空格，全局统一，避免 M4 timing 节点口径分裂）；②DELETE /api/types/{id} 独立成行补全状态码与 404 规则；③拆解执行模型落死（线程池+可注入 session 工厂+queued 合并位+启动自愈 reset running→failed，409 只在重复排队时）；④语速反算显式进「不做」清单（无实际时长字段，M6 拍板），M1 tooltip 措辞同步修正；⑤补 `?status=active` 过滤参数供表单可选列表。**9 条建议全部采纳**：PATCH/deconstruct 补状态码、origin=generated 422 与 origin 不可改、sort=date NULL 排最后、竞品行内补 deconstruct_missing/low_confidence、usage_count 含归档、§6 资产组措辞勘误、P03 modal 脚注与 P05 编辑态提示、P06 去排序参数、gateway 签名与已实现对齐（chat(messages, *, temperature)）、§7-3 改 metadata 断言。
- **2026-12-13 第二轮（同一子代理复审）：✅ 通过**，事实陈述逐项核实（commit c381ad3 与 APP_LLM_* 配置行均在仓库中核对一致）。6 条咨询项已吸收：①§7-1 改为「未引用删除 200 + 服务层显式置空」口径（API 层无「引用中置 NULL」的可达路径）；②§4.2 schedule() 提交新运行时清 queued 位（防重启后陈旧 queued 触发多余补跑）；③§6 P04 排序下拉注明 M2 仅两项；④Profile.tsx tooltip 修正行复制进 §6 前端任务清单；⑤§3.3 四舍五入基准固定为 round-half-up（math.floor(x+0.5)，非银行家舍入）；⑥§3.3 墓碑小节删除并全文重编引用。
