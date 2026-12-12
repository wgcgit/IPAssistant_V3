# M1 · 账号与档案 — 设计规格

| 项 | 内容 |
|---|---|
| 状态 | 已拍板（主理人 2026-12-12 授权：一切按推荐选项，逐条理由见文中） |
| 依据 | PRD V3.0 修订 3 §4.1 / §4.2 / §3.5；验收 §7-14 / §7-15 / §7-19；页面 P01 / P02 |
| 交付形态 | 垂直切片：后端 + P01/P02 前端 + 路由守卫，完成即可真机登录、填档案 |
| 明确不做 | 全局规则库（推 M3，主理人已拍板）、P21 完整视觉（M6）、密码找回（PRD 无此需求）、多设备会话管理 UI |

## 1. 数据模型

### users
| 列 | 类型 | 说明 |
|---|---|---|
| id | BIGINT PK | |
| username | VARCHAR(50) UNIQUE | 登录名，也是对外唯一标识（无昵称字段，见 §7 开口问题） |
| password_hash | VARCHAR(255) | bcrypt，禁明文落任何地方 |
| role | ENUM(admin, user) | admin：用户管理 + 后续全局规则库（M3） |
| status | ENUM(active, disabled) | 停用即撤全部会话、登录拒 |
| must_change_pwd | BOOL | 仅初始 admin 为 True；改密成功即置 False |
| failed_login_count | INT | 连续失败计数，成功登录清零 |
| locked_until | DATETIME NULL | 连错 5 次锁 10 分钟（per-username，参数进 config） |
| last_login_at / created_at / updated_at | DATETIME | |

### profiles（1:1，user_id UNIQUE 约束兜底）
| 列 | 类型 | 说明 |
|---|---|---|
| id / user_id | PK / BIGINT UNIQUE FK | |
| track | VARCHAR(200) NOT NULL | 赛道/领域 |
| audience | TEXT NOT NULL | 目标人群 |
| positioning | TEXT NOT NULL | 账号定位与差异化 |
| boundary | JSON NOT NULL | 内容边界 `{text: str, tags: [str]}`（混合字段统一此形状） |
| language_habits | JSON NOT NULL | 语言习惯 `{text, tags}`（colloquial 节点 M4 直接消费） |
| banned_words | JSON NOT NULL | 禁用词数组（M4 compliance 消费） |
| values_bottomline | TEXT | 价值观底线 |
| sensitive_topics | JSON NOT NULL | 敏感话题数组（命中即 blocked，M3 消费） |
| speed_wpm | INT NOT NULL DEFAULT 260 | 校验范围 50–500 |
| max_sentence_len | INT NOT NULL DEFAULT 30 | 校验范围 10–100 |
| series_hooks | TEXT NULL | 系列钩子/固定栏目 |
| profile_version | INT NOT NULL DEFAULT 1 | **仅内部留痕**：内容变更 +1；不出现在任何 API 响应 |
| created_at / updated_at | DATETIME | |

注册即建档案：全部字段落默认值（空 JSON/空文本 + 默认参数），用户后补。

### sessions
| 列 | 类型 | 说明 |
|---|---|---|
| id / user_id | PK / FK | |
| token_hash | VARCHAR(64) UNIQUE | SHA-256(token) 十六进制；**明文 token 不落库、不落日志** |
| created_at / expires_at / revoked_at / last_seen_at | DATETIME | 24h 过期（config）；`last_seen_at` 每次鉴权刷新，用途=后续 P21「登录设备与最近登录」展示的数据源（M6 前保留不展示） |

会话形态拍板理由：不透明 token 落库，换登出/封号/改密即时失效；JWT 需黑名单表才能满足「首登改密后旧会话作废」，复杂度反超。

**账号显示名口径**（评审补充）：约定文档 §6 的侧栏文案「AI 工具观察 + admin」中账号名在 PRD 无对应字段（修订 2 删除档案名），**M1 实现用 username 兜底账号名位**，规格 §7 开口问题 1 在 M6 前拍板是否加 `profile.display_name`。

登录锁直接用 users.failed_login_count + locked_until（per-username；PRD 口径「连错 5 次锁 10 分钟」）。

## 2. API 面（前缀 /api，JSON；鉴权 Authorization: Bearer <token>）

| 方法 路径 | 鉴权 | 说明 |
|---|---|---|
| POST /api/auth/register | 无 | {username, password}；用户名 3–50 字符唯一；密码强度同改密口径（**≥10 位且含字母与数字**，规格评审后统一写入此处）；成功即登录（返回 token + must_change_pwd=false）；用户名重复 409 |
| POST /api/auth/login | 无 | {username, password}；统一错误文案「用户名或密码错误」不泄露存在性；锁定中返回 423 + 剩余分钟；成功清零计数、写 last_login_at |
| POST /api/auth/logout | 会话 | 撤销当前 token |
| GET /api/auth/me | 会话 | 当前用户（username/role/must_change_pwd）+ `profile_completion`（完善度，见下方公式） |
| POST /api/auth/change-password | 会话 | {old_password?, new_password}；must_change_pwd 时 old 可省，否则必填并校验；强度：≥10 位且含字母与数字；成功后 must_change_pwd=False + **撤销除当前外全部会话** |
| GET /api/profile | 会话+已改密 | 当前用户档案全量 |
| PUT /api/profile | 会话+已改密 | **全量语义**（前端整表单提交，与 P02「必填未填时保存被阻止并定位到第一处缺失」一致）；校验见下方「必填口径」；内容有变 profile_version 内部 +1 |
| GET /api/admin/users | admin | 用户列表（含各自 `profile_completion`、状态、最近登录） |
| POST /api/admin/users | admin | 建号 {username, password, role}；密码强度同 register 口径；建号即带空档案 |
| PATCH /api/admin/users/{id} | admin | {status}；停用 → 撤销该用户全部会话；**admin 不能停用自己**（400），不能停用最后一个 active admin（400） |

**档案完善度公式**（`profile_completion`，0.00–1.00 两位小数）：PRD §4.2 区块 A 的 7 项必填中「已填」项数 ÷ 7。已填判定——`track`/`audience`/`positioning`：strip() 后非空；`boundary`/`language_habits`：`text.strip()` 非空 **或** `tags` 非空；`speed_wpm`/`max_sentence_len`：有值即算（默认值 260/30 天然算已填）。

**必填口径（PUT /api/profile，评审修正：对齐 PRD §4.2 区块 A 的 7 项）**：
- 文本三项：`track`（strip 非空，≤200 字）、`audience`、`positioning`（strip 非空）；
- 混合两项：`boundary`、`language_habits` 按「已填」判定必须通过（公式同上），否则 422；
- 数值两项：`speed_wpm` ∈ [50,500]、`max_sentence_len` ∈ [10,100]（有默认值，必填天然满足）；
- 选填：`banned_words`/`values_bottomline`/`sensitive_topics`/`series_hooks` 不设非空约束，仅形状校验。

**守卫依赖**（app/core/deps.py）：
- `get_current_user`：token → session（未过期/未撤销）→ user（active），失败 401。
- `require_password_changed`：must_change_pwd=True 时返回 403 `{code: "MUST_CHANGE_PWD"}`；挂所有业务路由；**豁免路径共 5 个**（评审修正：原写「四个」系笔误）：`register` / `login` / `logout` / `me` / `change-password`，即全部 /api/auth/*。
- `require_admin`：role 校验。

**Bootstrap**：应用启动幂等初始化——无 admin 时创建 `admin`，初始密码 `admin123456789`，must_change_pwd=True；初始密码只出现在引导日志一次性的 INFO 级提示「已创建初始 admin，请首登改密」，**密码本身不出现在任何日志**（验收 §7-14）。

## 3. 错误与边界

| 场景 | 行为 |
|---|---|
| 锁定期间正确密码 | 仍拒，423 带剩余分钟（不提示「密码其实是对的」） |
| 停用用户持旧 token | 401（sessions 已全撤销） |
| 改密请求新密=旧密 | 422「新密码不能与旧密码相同」 |
| must_change_pwd 用户调业务 API | 403 MUST_CHANGE_PWD；前端据此弹不可关闭的改密层（P01c） |
| token 过期 | 401；前端清本地态回 /login |
| PUT profile 混合字段 | `{text, tags}` 形状校验：text 为 str（可空）、tags 为字符串数组且单条 ≤20 字 |

## 4. 前端（React + TS + Tailwind，按 P01/P02 出图实现）

- 新增依赖：react-router-dom、vitest、@testing-library/react、jsdom。
- `src/api/client.ts`：fetch 封装——自动带 Bearer；401 清态跳 /login；403 MUST_CHANGE_PWD 置全局改密态。
- `src/auth/AuthContext.tsx`：登录态 + must_change_pwd 全局态 + logout。
- `src/AppShell.tsx`：侧栏壳（240px，Stitch 全局基调；账号块显示 username，账号显示名开口问题见 §7）；未完成模块的菜单项置灰禁用。
- 路由：`/login`（P01：登录/注册切换 + 强制改密不可关闭弹层）；`/` → 登录后进 `/profile`（工作台 M6 才有，先落档案页）；`/profile`（P02：区块 A + 区块 B 全字段表单，含 chips 交互、保存、必填拦截定位）。
- 路由守卫：无 token → /login；must_change_pwd → 只能停留在改密层，任何业务路由不可渲染。

## 5. 测试清单（→ pytest / vitest）

后端（映射验收）：
1. 注册 → users+profiles 各一条且 1:1（§7-15 基础）；重复用户名 409。
2. 两用户各自档案互不可见：B 用户 GET /api/profile 拿不到 A 的数据；无跨用户查询接口（§7-15）。
3. 登录成功/失败文案统一；连错 5 次 → 423；锁定期正确密码仍 423；解锁后恢复。
4. 初始 admin 首登 must_change_pwd=True；调 /api/profile → 403 MUST_CHANGE_PWD（§7-14）；改密后 → 200 且旧流程畅通。
5. 改密后其它会话 401、当前会话仍有效。
6. admin 建号/停用；停用后会话全撤销、登录拒。
7. token 过期 → 401；logout 后同 token 401。
8. PUT profile 必填/范围校验 422；合法更新成功且 profile_version 仅内部递增、响应不含版本字段（§7-19）。
9. DB 断言：password_hash 为 bcrypt 格式；sessions 存的是哈希非明文。
10. admin bootstrap 幂等：重启不重复创建、不改密。

前端（vitest + testing-library）：
1. 未登录访问 /profile → 跳 /login。
2. 登录成功带 must_change_pwd=true → 只渲染改密层、无关闭入口。
3. P02 必填空提交被拦截并定位；保存成功 toast。
4. 元素断言（评审补充，对应验收 §7-15/§7-19）：AppShell 侧栏**无档案切换入口、无新建档案按钮**；P02 **无「档案名」输入框、无版本历史列表**。
5. PUT 全量语义：只填部分必填项时前端同样拦截（保存按钮触发完整校验），不会发出必然 422 的请求。

## 6. 本机库

移植 V2 `scripts/setup-local-db.ps1` 改库名 `ipassistant_v3`（幂等建库脚本）；Alembic 首个迁移 `0001_m1_users_profiles_sessions`。**后端测试默认不连库**（service 层用 SQLite 内存或 mock；带 MySQL marker 的用例单独跑）。

## 7. 开口问题（不阻塞 M1，后续模块拍板）

1. **账号显示名**：侧栏/工作台要展示「AI 工具观察」类昵称，但 PRD 无此字段（profile 无 name，修订 2 删档案名）。当前用 username 兜底（偏离约定文档 §6 文案的说明见 §1 会话形态之后的拍板段）。候选：profile 加 display_name（可空）——M6 收尾前拍板，若加则是一列一接口的小改。
2. admin 建号时的初始密码传递方式（界面展示一次 vs 站内信）——P21 出图是「新建用户」按钮，M6 时按出图补弹层。

## 8. 评审记录

- 2026-12-12 第一轮（子代理评审）：3 个问题已修——①PUT 必填口径对齐 PRD §4.2 区块 A 全部 7 项并改全量语义；②`profile_completion` 公式落死（7 项必填已填数 ÷7）；③豁免路径更正为 5 个（全部 /api/auth/*）。5 条建议全部采纳——register/admin 建号密码强度口径写明、显示名口径偏离说明、last_seen_at 用途注明、admin 自停用边界（不能停自己/最后一个 admin）、前端补元素断言用例（§5-4/5）。
