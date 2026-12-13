# M6 工作台首页与设置收尾 · 设计规格（V3.0）

- 日期：2026-12-13
- 状态：定稿（两轮评审通过）
- 依据：PRD V3.0 修订 3 §5 页面清单（工作台首页/设置）、§4.1/§4.2、验收 §7-14/15/19；页面详细描述 Stitch 稿 P00/P21 + 附录 A/B；技术实现约定 §6/§8
- 前序：M1–M5 已交付（账号档案/语料库/选题 Run/写稿 Run/备选库与发布回流）

## 1. 背景与范围

M6 是 V3.0 本期最后一个模块，收两件事：

1. **P00 工作台首页**（壳内「工作台」入口从置灰转可用，登录后默认落地页）：三张待办卡 + 语料体检 + 最近运行。
2. **P21 设置**（壳内「设置」入口从置灰转可用）：账号与安全 / 运行记录入口 / 用户管理（仅 admin）三 tab。

同时收口两笔历史遗留：M1 规格开口的 **display_name 未决项**（本稿拍板，见 §3-①）与 **默认落地路由**（现 `*` → /profile，见 §3-⑦）。

不在本期：多档案矩阵（二期）、最近登录设备记录（拍板⑤）、自动优选（PRD 非目标）。

## 2. 现状盘点（M1–M5 已交付、本模块直接复用）

| 面 | 现状 | M6 动作 |
|---|---|---|
| `GET/POST/PATCH /api/admin/users` | M1 已建：列表（含 profile_completion/last_login_at）、新建（密码强度校验/角色校验）、停用启用 | 前端直接接，后端零改 |
| `POST /api/auth/change-password` | M1 已建：旧密码校验 + 撤销其它会话 | 前端直接接 |
| `User.last_login_at` 列 | M1 已有（登录时刷新） | `UserMeOut` 补暴露（P21 tab1 显示最近登录时间） |
| `sessions` 表 | token 哈希 + created_at/last_seen_at | 不动（拍板⑤：不做设备） |
| `profile.track/speed_wpm/updated_at` | M1 已有 | 经 `/api/summary` 返回给 P00 摘要条 |
| `GET /api/runs` | M5 已带 node_statuses | P00 最近运行直接复用（page_size=8），不新增端点 |
| 壳侧栏 | 「工作台」「设置」两个 disabled 占位 | 启用为 NavLink |
| 路由 | 无 `/` 与 `/settings`；`*` → /profile | 新增两路由，默认落 P00 |

## 3. 拍板项（规格定稿即拍板，评审只查漏洞不翻案除非发现错误）

1. **display_name：不加。** 侧栏与 P00 摘要条的「账号名」位一律显示 `username`（M1 兜底先例延续）。理由：PRD 修订 2 已删档案名（一账号一档案，档案名与版本无意义）；加字段是「一列一接口」小改但引入「显示名 ≠ 用户名」的映射与维护成本，V3.0 无多账号矩阵诉求。M1 规格 §7-1 开口就此关闭。
2. **三张待办卡口径**（全库计数，跨 run，按 profile 隔离）：
   - 待裁决选题卡 = `topics` 中 `status='candidate'` 的条数（blocked/adopted/rejected 不计）；
   - 待采纳稿件 = `articles` 中 `origin='generated' AND status='draft'` 的条数（M4 口径：draft 是裁决现场态；adopted/published 不计）；
   - 低置信运行 = `runs` 中 `low_confidence=1 AND status IN ('success','partial')` 的条数（failed/blocked 不算「待看」）。
3. **待办卡点击去向**：summary 同时返回两个 run 定位 id——`pending_topic_run_id`（有 candidate 的最新 topic run）、`pending_draft_run_id`（有 draft 的最新 script run，终态）。选题卡 → `/workbench/topic/review/{id}`；稿件卡 → `/workbench/script/review/{id}`；低置信卡 → `/runs`（M6 同步给 P20 行内加低置信灰标，落地即可寻，见 §5-P20 改动）；最近运行行点击 → `/runs?run={id}`（抽屉自动开，M5 已支持）。计数为 0 时卡片灰态、无跳转。
4. **语料体检口径**：竞品 = `origin='competitor' AND status='active'`；历史 = `origin='history'`；类型标签 = `article_types status='active'`；未发布备选稿 = `origin='generated' AND status='adopted'`。竞品 < 3 时该行标黄并附「建议至少 3 篇」。
5. **最近登录设备：不做。** sessions 无 UA 列，V3.0 单人单机场景采集 UA 不可靠；P21 只显示「最近登录时间」（`last_login_at`）。页面描述稿的「与设备」字样以实现为准（同 §6 侧栏文案残留的先例处理）。
6. **P21 用户管理 = M1 全量复用**：列表 / 新建用户（表单 用户名/密码/角色） / 停用·启用（PATCH status）。新建用户沿用「首登强制改密」既有链路，不做独立「重置密码」。
7. **默认路由**：`/` 与 `*` 兜底均改 `/workbench`；**登录**成功后跳 `/workbench`；**注册**成功后跳 `/profile`（P01 注册按钮文案「注册并进入档案」本就承诺进档案页，新用户先填档案）。
8. **最近运行列表**：复用 `GET /api/runs?page=1&page_size=8`，行内点击 → `/runs?run={id}`（抽屉自动开，M5 已支持）；P00 不做独立分页，列表底部放「查看全部 →」。

## 4. P00 工作台首页（/workbench）

布局（单栏主区，自上而下 4 段，与 Stitch P00 一致）：

1. **页头**：标题「工作台」+ 右侧 `新建选题`（实心，→ /workbench/topic）+ `开始写稿`（描边，→ /workbench/script）。
2. **账号摘要条**：一行四组键值——账号 `{username}` / 赛道 `{track}` / 实测语速 `{speed_wpm} 字每分` / `档案更新于 {MM-DD}`；摘要条整体可点进 /profile；**未填档案判定**用 `summary.track === ""`（赛道是区块 A 第一必填项，经页面正式保存过的档案 track 必非空；`profile_completion` 因 ORM 默认值恒 ≥0.29，不可达 0，弃用），此时该位显示「还没填档案 →」引导文案，不再显示更新时间。
3. **三张待办卡**（横排等宽）：`待裁决选题卡 {n} 张` / `待采纳稿件 {n} 篇` / `低置信运行 {n} 个`；每张数字大字 + 副文案 + 右箭头；n=0 灰态 + 副文案「暂无」、无箭头。
4. **下半区两栏（2:1）**：
   - 左「最近运行」：复用 P20 行样式精简版（类型 / 状态徽标 / 发起时间 / 耗时 / token），最多 8 行，底部「查看全部 →」→ /runs；空态「还没有运行记录」。
   - 右「语料体检」：四行计数 + 竞品行 <3 标黄并附「建议至少 3 篇」。
5. **新用户空态**：三卡全 0 且语料全 0 时，语料体检下方出现一行引导「先填账号档案 → 再投喂 3 篇竞品文章」+ 高亮主按钮 `去填账号档案`（→ /profile）；页头两按钮保留。该引导为**空态专属**，语料充足的老用户不出现。

错误处理：summary 请求失败 → 页面顶部红色 `role=alert` 文案，卡片区显示「加载失败」。

## 5. P21 设置（/settings）

左侧二级 tab 页，恰好 3 个 tab；tab 栏下固定一行浅灰提示「禁用词、价值观底线等内容口径统一放在账号档案，本页不再重复」。

1. **账号与安全**：用户名 + 角色徽标（admin/user）；修改密码三字段（旧密码/新密码/确认新密码）→ POST /api/auth/change-password，成功 toast「密码已修改，其它会话已下线」；最近登录时间一行（`last_login_at`，null 显示 —）；底部灰字「首次登录已强制改密，初始密码不再可用，也不在任何页面出现」。
2. **运行记录**：一行摘要「共 {total} 轮运行」+ `进入 →` 链接跳 /runs（不重复建表）。
3. **用户管理**（仅 admin 可见 tab）：用户表格（用户名/角色/状态/最近登录/档案完善度）+ `新建用户` 居中弹层（用户名/密码/角色下拉，前端强度提示与全站一致：**≥10 位且含字母与数字**）+ 行内 `停用/启用`（confirm 后 PATCH）；底部灰字「一个用户对应一个账号档案，不设档案切换」。非 admin 登录时该 tab 不渲染（不是置灰）。

错误处理：修改密码 **422**（旧密码错 → 红字「旧密码不正确」；强度不足 → 红字透传后端文案，两者同码按 detail 区分；后端无 401 分支）；新建用户 409 重名 → 表单内红字透传。

**M6 同步的壳级小改（P20 低置信灰标）**：`RunHistoryPage` 行内对 `low_confidence=true` 的行加「低置信」灰标（附录 A 低置信灰 token 已有），P00 低置信卡点击落地即可定位，满足拍板③。

## 6. API 设计（M6 新增面，其余全复用）

### 6.1 GET /api/summary（新增，挂 misc.py；鉴权同数据面端点 require_password_changed，按 profile 隔离）

```json
{
  "account": "admin",
  "track": "AI 效率工具",
  "speed_wpm": 260,
  "profile_updated_at": "2026-12-13T10:00:00",   // 恒非空（注册即建 Profile，server_default 兜底）
  "pending_topic_cards": 12,
  "pending_topic_run_id": 9,                      // 无则 null
  "pending_drafts": 4,
  "pending_draft_run_id": 10,                     // 无则 null
  "low_confidence_runs": 2,
  "corpus": {"competitor": 2, "history": 1, "types": 3, "unpublished_backup": 1}
}
```

实现要点：全部单条 COUNT 查询（无 N+1）；run 定位 id 各一条 ORDER BY id DESC LIMIT 1 的 EXISTS 型查询；**四类计数（topic / article / run / article_types）一律按 `profile_id` 过滤**（user 经 1:1 折算；`article_types` 同样带 profile_id 维度，`misc.py` 已有现成写法），与既有数据面端点同用 `require_password_changed` 鉴权（防止 must_change_pwd 会话绕过前端闸门取数）。

### 6.2 UserMeOut 补 `last_login_at: str | null`

`me()` 端点补一个字段，实现同 AdminUserOut（User.last_login_at 已有列）。

## 7. 测试计划

- **后端 pytest（新增 ~6 组）**：summary 空库全 0（profile_updated_at 恒非空）；录竞品/跑 run/采 adopt/draft/low_confidence 各态计数与 run 定位 id 正确；profile 隔离（B 用户看不到 A 的计数，含 article_types）；me() 含 last_login_at。
- **前端 vitest（m6.test.tsx，~4 组）**：P00 三卡渲染/0 灰态/空态引导按钮/点击跳转带 id、`track=""`（未填档案）时摘要条显示「还没填档案 →」；语料体检 <3 标黄 + 空态专属引导行；最近运行行点击带 ?run=；P21 三 tab 切换、改密 422 旧密码错/成功流、用户管理 admin 可见 + 非 admin 无 tab、新建用户 409 透传、停用 confirm；P20 低置信行灰标。
- **路由用例（并入 m6.test）**：`/` 与 `*` 兜底 → /workbench；登录成功落 /workbench；注册成功落 /profile。
- **tsc + build 零错**；全量回归（pytest 117+ / vitest 34+）。
- **真机走查（简版）**：新用户空态截图 → 填档案录 3 竞品（API 预置）→ P00 计数非 0 → P21 改密 + 新建用户（admin）→ 重启持久抽查 → 截图 `m6-walkthrough/` → 库重置出厂。
- **验收回归点**：§7-14（首登强制改密已 M1 交付，冒烟）、§7-15（隔离经 summary 用例）、§7-19（设置页无「个人规则」tab / 禁用词输入框，P21 页面元素断言）。

## 8. 评审记录

**第一轮（2026-12-13，评审子代理）**：Issues Found——4 必改 + 4 建议，全部采纳：
1. 改密错误码 422 非 401（auth_service 对旧密码错/缺旧密码/新旧同抛 422）→ §5/§7 已改；
2. 密码强度全站口径 ≥10 位非 ≥12 位（security.py:31）→ §5 已改；
3. `profile_updated_at`「未保存 null」不可达（注册即建 Profile）→ 判定改用 `me().profile_completion==0`，§4/§6.1 已改；
4. P20 无筛选无低置信标、低置信卡是死胡同 → 纳入 M6 壳级小改（P20 行低置信灰标），§3-③/§5/§7 已改；
5. 注册落地未拍板 → 拍板「注册落 /profile、登录落 /workbench」，§3-⑦ + §7 路由用例已补；
6. 隔离键表述改「四类计数一律 profile_id 过滤」→ §6.1 已改；
7. summary 鉴权写明 `require_password_changed` → §6.1 已改；
8. 语料体检引导行改空态专属 → §4 已改。
状态：第二轮复核仍 Issues Found（评审员重发确认），再修：
9. 【必改·二轮】`profile_completion==0` 不可达（完善度把带 ORM 默认值的 speed_wpm/max_sentence_len 计入已填，新用户恒 0.29）→ 判据改 `summary.track==""`（赛道第一必填项、summary 已返回、零新增面），§4-2/§7 同步；
10. 【建议·二轮】§6.1 标题括注「登录态」与正文 `require_password_changed` 矛盾 → 标题改「鉴权同数据面端点」。
二轮其余 6 条第一轮意见复核确认落实、§8 记录相符。状态：定稿。
