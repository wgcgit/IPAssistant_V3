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

## 已完成追加：M3 选题 Run 层（2026-12-13，基座 6d365ec…9aa199b + 编排/API/测试 + 前端五页 + prompt 加固）

- 规格三轮评审定稿 ✅（第三轮收口：result 键 admitted/qualified_cards 语义对齐 D3）。
- 后端：迁移 0003 五表（run/node_log/snapshot/topic/rejection）、topic_scoring、8 节点编排器（topic_run_service，注入模式同 M2）、runs/topics/misc 路由、articles usage 快照反查。
- 前端：P12/P13/P14 + P08/P09 五页 + 壳启用（选题工作台/备选选题）+ P05/P07 usage 真数据。
- 测试基线：pytest 89 / vitest 16 / tsc 0 / build 0 错。真机走查全 PASS（真 LLM 一轮 8 卡、采纳 2 驳回 1、重启持久 4/4）；dev 库已重置出厂态，两 dev 服务已停。
- 走查踩坑（已修）：①gateway 60s 读超时不够 glm-4.6 生成 8 卡 JSON——.env APP_LLM_TIMEOUT_SECONDS=300；②模型把 titles 输出成字符串数组——generate prompt 已补逐字段 JSON 模板（8/8 卡一次过）；③走查脚本等异步 usage 区块要显式 waitForSelector(usage-list)。
- ⚠️ backend/.env 是本机文件（gitignored）：重启机器后若丢，从 .env.example 复制并把 V2 的 IPA_LLM_API_KEY 映射进 APP_LLM_API_KEY，超时 300。

## 已完成追加：M4 写稿 Run 层（2026-12-13，规格 d89d142 前两笔 + 基座/编排/API d89d142 + 测试 + 前端三页 + 级联修复 193b248）

- 规格两轮评审定稿 ✅（拍板①–⑰）；计划 `docs/superpowers/plans/2026-12-13-m4-script-run.md`（已回填全勾）。
- 后端：迁移 0004（article_versions UNIQUE(article_id,version_no) + prompt_cards + articles.script_no）、script_run_service 6 节点（claim 等待恢复/结构强制异构/timing 本地校准/compliance 双门/package 落库）、script_runs 路由 + adopt/reject、articles detail version 块、列表支持 origin=generated。
- 前端：P15/P16/P17 三页 + 壳启用写稿工作台 + P08/P09「用它写稿」接 ?topic=。
- 测试基线：pytest 110 / vitest 24 / build 0 错。真机走查：真 LLM 一轮（反常识论证型/亲历复盘型、120s 双达标）、驳回 B 采纳 A、P08 计数回写、重启持久 4/4；dev 库已重置出厂态，两 dev 服务已停。
- **编排器大坑（已修，测试揪出）**：execute_script_run 用 `ctx[name]=节点返回值` 存输出——节点名与业务键互踩（claim 字符串被节点输出字典覆写、timing/compliance 套错层）。M5 写新编排器时**节点 ctx 键务必与节点名错开**，或下游一律从 ctx[name]["payload 键"] 取。
- **MySQL 级联大坑（已修，真机揪出）**：ORM 关系不配 cascade 时，删父行会发 UPDATE 把子 FK 置 NULL → NOT NULL 列 1048。ArticleVersion.prompt_card 已配 cascade=all,delete-orphan+passive_deletes；conftest SQLite 已开 foreign_keys pragma 与生产同语义——**M5 新增父子表关系一律显式配 cascade**。

## 已完成追加：M5 备选库与发布回流（2026-12-13，规格 ba7a006 + 计划 7d64421 + 基座/API 445f2bd + 前端 75f95f8 + 骨架卡兜底 f4df4b4）

- 规格两轮评审定稿 ✅（拍板①–⑯全在规格 §3/§9）；计划 6 Task 全勾。
- 后端：迁移 0005（articles.run_id 无 FK 纯整型）、revise/publish/refs/snapshot/rerun API、list_runs+node_statuses（按页批量查 node_log，顺带修了 M4 分母错写 8 的 bug）、topics generated_articles 真数据、列表口径两改（generated 默认滤 draft、history 并入已发布稿）。
- 前端：P10/P11/P18/P19/P20 五页 + P09/P15/P16/P04/壳增强。
- 测试基线：pytest 119 / vitest 34 / build 0 错。真机走查 42/42 PASS（真 LLM 选题+写稿一轮、修订 v2 指标重算、P19 导出 .md、标记发布→P04 并入、P20 复用快照重跑）+ 重启持久 10/10；dev 库已重置出厂态，两 dev 服务已停。
- **提词卡大坑（已修，真机揪出）**：package 的提词卡 LLM 调用失败时 v1 卡 segments=[]，拍板③的修订继承「继承了个寂寞」→ v2 连卡行都没有，P19 永远空态。修法=script_templates.skeleton_card_rows 骨架兜底（段标签+段首14字+秒数按字数占比），两路（package 失败/修订空卡）都保证每版本有六行卡；breath/emphasis 是模型产物不造假留空。**M6 起新 LLM 产物字段一律想清楚「模型调用失败时长什么样」再落库。**
- vitest mock handler 规则再踩一次：按 url.includes 首个命中，具体路径必须排在同前缀之前（refs 在 detail 前）；「列表先渲染旧态→弹层确认前再换 handler」是发布类用例的固定写法。

## 已完成追加：M6 工作台首页与设置收尾（2026-12-13，规格定稿 068f977 + 计划 a11bdd3 + 实现 5658982）——**V3.0 本期全部六模块收官**

- 规格两轮评审定稿 ✅（拍板①–⑧：display_name 收口=不加用 username 兜底、设备信息不做、登录落 /workbench 注册落 /profile、P20 低置信灰标收进 M6）。
- 后端：GET /api/summary（require_password_changed、四类计数 profile_id 过滤、run 定位 id）+ UserMeOut.last_login_at；M1 的 admin_users/change-password 全量复用零改。
- 前端：P00 工作台（三待办卡/语料体检/最近运行/空态专属引导）、P21 设置三 tab、拍板⑦路由（/ 与 * → /workbench）、P20 低置信灰标、壳启用工作台/设置。
- 测试基线：**pytest 125 / vitest 39 / build 0 错**。真机走查：主 16+续 8+重启持久 4 全 PASS（空态引导、计数非 0、改密 422 透传、admin 首登强制改密验收 14 冒烟、新建/停用用户持久）；dev 库已重置出厂态，两 dev 服务已停。
- 走查踩坑（已修/已记）：①改密层「新密码」getByLabel 双命中（新密码/确认新密码）——exact: true；②admin 用户表行数断言要在数据到达后（waitForSelector 只等壳）；③m1 登录流用例因落点变更同步为带 token 直入 /profile（规格 §7 预告过的同步点）。
- 二轮评审抓出的规格错误值得记：`profile_completion==0` 不可达（ORM 默认值字段恒计入已填，新用户恒 0.29）——「未填档案」判据改用 `summary.track===""`。**做判据前先算一遍取值域，别信字段名语义。**

## 已完成追加：验收反馈优化三连（2026-12-13 深夜，主理人验收中口头拍板）

- ①选题工作台「带上历史」多选 → **「避开已发布内容」开关**（默认开）：开启=自动避让全部历史文章 + 已发布备选稿的主题（历史取 M2 拆解 claim 层、备选稿取来源选题主张）；关闭=不带避让。`RunStartIn.history_ids` 移除改 `avoid_published`，rerun 快照回放同步。adopted（未发布）备选稿**不**进避让清单（主理人明确口径：只避「已发布」）。
- ②P15 参考材料改名：同化参考→**历史文稿参考**、异化参考→**竞品文稿参考**（卡片标题+两弹层标题+注释）。
- ③侧栏常驻：aside `sticky top-0 h-screen overflow-y-auto`，不随页面滚动（真机验证滚动后 aside 钉在视口顶）。
- 回归：vitest 39/39、build 0 错、全量 pytest 125+1（新增避让开关用例）绿；真机验证 10/11（1 条为脚本前置阈值过严，非产品问题）。dev 库保留主理人验收数据，未重置。

## 已完成追加：exp 素材入库 + 竞品归档/恢复补全（2026-12-14 深夜，主理人验收后追加）

- **exp/ 10 篇素材入库 zhanghang（profile_id=3）**：5 篇旧搞→历史文章（status=published）、5 篇竞品→竞品文章（status=active）。逐篇总结标题 + 类型标签**一律对标现有标签库**（科学认知 id1 / 健康提升 id2 / 身心健康 id3），不新建标签；10 篇无一篇属「健康提升」→ 该标签本次空着（硬贴会污染标签库）。竞品篇素材无原文链接/账号名 → source_url 填素材文件真实 file URI、account_name 填「对标·<主题>博主」占位，UI 可改。入库走正式 API（每篇自动触发 M2 拆解，10/10 done）。脚本 `.stitch/work/import_exp.py`（幂等：按标题跳过已存在；注意创建接口返回 **201** 不是 200）。
- **竞品「归档/恢复」补全**（此前只有归档、无恢复、归档后 UI 消失）：后端 `GET /api/articles` 加 `status_filter=all|active|archived`（竞品专用，非法值 422；默认仍只出活跃 → P12 选择器口径不变；`include_archived=1` 兼容旧参数 ≡ all）；前端 P06 工具栏加「归档状态」下拉（全部/活跃中/已归档，默认全部），归档行带「已归档」标 + 「恢复」按钮，空态文案按筛选态分化；ArticleToolbar 抽出可选 `extra` 插槽给历史页复用。
- 测试基线：**后端 131 passed / 前端 40 passed（+1）/ tsc 0 错**；真机（Edge+Playwright）8 项全过（下拉三档行数、徽标、恢复后回到活跃）。
- 口径澄清（主理人提问后查码确认）：竞品详情页的**互动数据/发布时间目前只做记录**（进快照溯源，不进提示词）；**四层拆解真进生成链路**——M3 写稿取 M2 存档拆解（竞品只借节奏 + claim 黑名单只来自历史篇），M4 选题的 deconstruct_viral 节点会**重拆**四层 → generate 的「竞品骨架（可引用 borrowed_layer）」。若要让互动数据/发布时间参与生成，属规格级改动，待主理人拍板。

## 已完成追加：LLM 供应商切 MiniMax-M4（2026-12-14 深夜，主理人给新 key）

- **配置**（key 只进本机 `backend/.env`，gitignore；`.env.example` 留空）：`APP_LLM_BASE_URL=https://api.minimaxi.com/v1`、`APP_LLM_MODEL=MiniMax-M4`、`APP_LLM_TIMEOUT_SECONDS=600`、新增 `APP_LLM_MAX_TOKENS=16384`。⚠️ **国际站 api.minimax.io 与国内站 key 不通用**（401/2049）。
- **代码**：网关类 `ZhipuGateway` → **`OpenAICompatGateway`**（仍是 OpenAI 兼容，换供应商只改 base_url/model/key）；`extract_json_object` 增剥 `<think>…</think>`（**M3/M2.x 把推理写进正文，M4 不会**——换模型别退回 M2/M3 不剥）；长 JSON 显式带 `max_tokens` 防服务端默认截断。
- **模型可选项**（该 key 实测）：MiniMax-M4（旗舰，默认）、M3.1-Flash（快，12s/8 卡）、M3、M2.7、M2.5、DeepSeek-Flash；⚠️ `GET /v1/models` 里有 ≠ 能调——直接写 MiniMax-M2/M2.1 会回 **404「该模型已下线 (2069)」**。
- **真机（MiniMax-M4 真调用）**：竞品重拆解 12s 四层齐全；**选题 Run 八节点全 success（350s：generate 279s / deconstruct_viral 28s / cluster_demand 28s / deconstruct_audience 10s）**，8 张卡**一轮生成即全达标**（4.0–5.0 分，无重试）；UI 裁决页 8 张卡字段完整（主张/冲突/利益/好奇/别人·我来/四维分/风险提示）。
- **性能提醒**：M4 是推理模型，**generate 节点约 4.5 分钟**（智谱 glm-4.6 更快）——超时已提到 600s（300s 会顶死）。想提速可换 M3.1-Flash。
- **写稿 Run 也已真机跑通**（MiniMax-M4）：6 节点全 success，产出 2 篇稿（839/828 字，A=亲历复盘型 / B=反常识论证型，**结构异构 ✓**，六段齐全，est 183s/181s 对 180s **时长达标 ✓**，提词卡各 6 行）。节点耗时：structure 4s / **colloquial 651s（A、B 各一次长改写）** / timing 51s / package 53s —— **口语化改写是全链路最慢的一环**。
- **基线**：后端 133 passed（+2 网关用例）/ 前端 40 passed / tsc 0 错。

## 后续队列

（本期六模块全部交付，无排期中模块；二期=类型卡强约束/内容抓取/数据回流/协作审稿，等主理人启动。）

## 本机关键操作备忘

- 起后端：`cd backend && uv run uvicorn app.main:app --port 8000`（**不热重载**，改码先杀旧进程）
- 起前端：`cd frontend && npm run dev`（5173，代理 /api→8000）
- 全量 pytest：前台 ~20s（M1 规模）；大量用例后仍建议后台+写文件
- 重置 dev 库：alembic downgrade base && upgrade head（重置后重启 uvicorn 让 bootstrap 重建 admin）

## 2026-12-14 P12 竞品选择器优化（主理人需求三条）

1. **分页**：竞品库全部竞品按服务端分页展示，每页最多 10 篇（`GET /api/articles?origin=competitor&page=&page_size=10`，`page_size` 上限 100）。只出**活跃**竞品（已归档不参与选题，沿用 P12 原口径）。
2. **对标账号下拉**：卡片顶部 `<select>`，选项 = `GET /api/accounts`（已录竞品账号去重）+ 「全部账号」；选中即按 `account_name` **精确匹配**筛选列表，同时把该账号作为本轮口径落进 run 快照（原第 3 步的「对标账号（联想）」输入框并入此处，避免两个真源；第 3 步改为只读回显）。
3. **搜索框**：输入即（防抖 300ms）按 `q` **模糊匹配标题或账号名**（后端 `q` 由「只匹配标题」扩为「标题 OR 账号名」，`article_service.list_articles`）。
4. **已选标签**：多选的竞品在卡片顶部以标签行呈现（`data-testid="selected-tag-<id>"`），标签右侧 × 取消 → 标签消失且列表复选框同步变未选（`selected` 数组是唯一真源，复选框与标签都从它派生）；跨页/跨筛选已选不丢。

**验收**：前端新增 `src/__tests__/m3-picker.test.tsx`（5 例）；后端新增 `test_competitor_list_paging_account_filter_and_fuzzy_q`；真机脚本 `.stitch/work/verify_picker.mjs`（临时造 8 篇竞品跑分页，测完自动删）**17/17 PASS**；基线：后端 134 passed / 前端 45 passed / tsc 0 错。

## 2026-12-14 主理人拍板的四件事（①②③ 本轮完成）

**① 选题卡的「竞品骨架引用」闭环**（此前是死的：`generate` 的 JSON 模板把 `ref_snapshots` 写死成 `[]`，所以卡片永远显示「未引用竞品骨架」）
- 模板给形状 + 加规则 7（snapshot_id 取自「竞品骨架」，borrowed_layer 取该骨架真实存在的层名）；
- 新增 `topic_scoring.sanitize_ref_snapshots()`：模型幻觉的 snapshot_id / 不存在的层名**直接丢弃**（不因引用问题整轮作废），每卡最多 2 条；
- UI：`RefSnapshotChips` 组件，chip 从「快照 #16」改为「对标·结构」并**可点进快照页**（原来置灰）；
- 真机：8 张卡里 **5–6 张**真的引用了竞品骨架（例 `{"snapshot_id":16,"borrowed_layer":"structure"}`）。

**② 对标账号接进生成链路**（此前只做筛选 + 落快照，不影响任何节点）
- 启动 Run 时按 `account_name` **精确匹配**该账号下的**活跃**竞品，自动并入本轮投喂素材（去重）；该账号无可用竞品 → 422「…没有可用于投喂的竞品文章（可能都已归档）」；
- `generate` 提示词加一行「本轮对标账号：X（该账号的竞品文章已自动投喂；选题卡必须体现与该账号内容不同的角度，不得照搬其主张）」；
- 前端：卡片顶部提示「该账号的 N 篇竞品文章会自动投喂到本轮素材」。
- 真机：手选 1 篇 → 实际投喂 2 篇（账号自动补 1 篇）✓。

**③ 默认模型切 MiniMax-M3.1-Flash**（`llm_model` 默认值 + `.env` + `.env.example`；要推理质量可改回 `MiniMax-M4`）
- 选题 Run 八节点：**350s → 120s**（generate 279s → 104s）；8 张卡全 candidate、4.0–5.0 分，质量未掉；
- M4 是推理模型、长输出极慢（口语化改写 651s），Flash 把全链路压到可交互的量级。

**验收**：后端新增 5 例（引用落库/清洗×2、账号自动投喂、422×2）+ 前端 45 例全绿 + tsc 0 错；真机脚本 `.stitch/work/verify_refs.mjs`（真 MiniMax 跑一轮 + 真浏览器点 chip）全过。

## 2026-12-15 ④ V2 嵌入切回 MiniMax + 真机揪出 `run.result` 增量静默丢失

**④ V2 嵌入迁移到 MiniMax（`embo-01` @1536）** ✓
- 起因：本地 V2 的嵌入还停在老 key 废掉那阵临时顶的**阿里云百炼 `text-embedding-v4`（1024 维）**；新 MiniMax key 可用 → 切回去 ✓；
- ⚠️ **生产本来就是 MiniMax**（集合 1536 维 / 141 点 ✓、key 就是那把新 key ✓）→ **生产无需迁移** ✓（**换 key 不需要重嵌** —— 向量是模型产物，不是 key 产物 ✓✓）；
- 本地实跑：`.env` 四行换 MiniMax → 删集合按 1536 重建 → **180 条分片重嵌** → 回填 180 点 → 检索 top1 命中同资产 ✓；
- 新增 `IPAssistant_V2/backend/app/cli/reembed_vectors.py`（四步迁移，复用生产代码路径 `vectorize_chunks` + `sync_outbox` ✓）+ `verify_reembed.py`（验证 ✓）；手册写进 `IPAssistant_V2/deploy/README.md` ✓；
- V2 全量 pytest **1620 例 0 失败** ✓（⚠️ **必须先起 Qdrant** —— 二进制在 **V1 目录** `IPAssistant/.tools/qdrant-1.20.2/qdrant.exe` ✓，V2 目录里没有 ✓；不起它 → 向量用例会成片报错 ✓）；
- **顺手修掉生产事故**：服务器 12-14 重启 → `/var/run/mysqld` 消失 → mysqld 建不了 socket 锁 → **崩溃重启 9627 次、生产库挂了约 22 小时** ✓ → 建目录 + 加 systemd `RuntimeDirectory=mysqld` 根治 ✓。

**🔴 M4 真机揪出真 bug：`run.result` 增量提交被静默吞掉** ✓ ✗
- 现象：写稿 Run 的合规节点**返回值里 A、B 两份指标都在** ✓（`node_log.output_ref` ✓），但**落库的 `run.result["compliance"]` 只有 A** ✗ → B 篇合规指标在页面查不到 ✓ ✗；
- 根因：`_bump_result` 写 `run.result = {**run.result, **patch}` —— `patch` 里的 dict 是**活对象** ✓ → 逐篇累积时**就地改掉了已序列化的对象** ✓ → 新旧值 `==` **相等** ✓ → **SQLAlchemy 等值比较认为没变 → 不发 UPDATE** ✗ → **增量静默丢失** ✗；
- 修法：唯一实现收到 `run_common.bump_run_result` ✓ —— 写入前**深拷贝**（base 与 patch 都拷 ✓）→ 落库值是**快照** ✓；两个编排器 + 两处 API 写入都走它 ✓；
- 回归：`backend/tests/test_run_result_bump.py` 三条 ✓；真机复跑 run 8：六节点全 success ✓、`compliance` 键由 `['a']` 变 `['a','b']` ✓；
- **M4 在 M3.1-Flash 下的实测**：全链路 **157s** ✓（M4 时代光口语化一环就 651s ✓）；结构异构 ✓（亲历复盘型 / 反常识论证型 ✓）、六段齐全 ✓、提词卡各 6 行 ✓、时长达标 ✓（172s / 183s 对 180s ✓）。

**本轮基线**：V3 后端 pytest 142 例 0 失败 ✓ / 前端 vitest 45 例 ✓ / tsc 0 错 ✓；V2 后端 pytest 1620 例 0 失败 ✓。
