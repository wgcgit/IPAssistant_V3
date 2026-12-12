# M1 实施计划 · 账号与档案

| 项 | 内容 |
|---|---|
| 规格 | `docs/superpowers/specs/2026-12-12-m1-auth-profile-design.md`（已评审通过的版本为准） |
| 交付形态 | 垂直切片：后端 API + P01/P02 前端 + 路由守卫，完成即可真机登录、填档案 |
| 验收映射 | PRD §7-14（首登强改密）、§7-15（1:1 + 数据隔离）、§7-19（档案页无版本痕迹） |
| 状态 | **已完成（2026-12-13）**：pytest 32 通过 / vitest 6 通过 / build 0 错 / 真机走查 13+2 全 PASS |

## Task 0 · 本机库脚本移植 ✅
- [x] `scripts/setup-local-db.ps1`：从 V2 移植，库名 `ipassistant_v3`，幂等（存在即跳过），沿用本机 MySQL `D:\Software\MySQL\mysql-9.2.0-winx64`
- [x] 验证：脚本跑两遍第二遍无副作用；`SHOW DATABASES` 可见（另建 `ipassistant_v3_test%` 授权备用）

## Task 1 · ORM 模型 + 首个迁移 ✅
- [x] `app/models/user.py` / `profile.py` / `session.py`（列定义=规格 §1；JSON 列用 `sa.JSON`；User↔Profile 1:1 relationship）
- [x] `app/models/__init__.py` 汇总导出，供 Alembic `target_metadata` 拾取
- [x] `migrations/versions/0001_m1_users_profiles_sessions.py`（手写，不用 autogen，命名约定走 Base.metadata）
- [x] 验证：`uv run alembic upgrade head` 在本机库成功；`downgrade base` 可回滚（往返两轮验证）
- 偏差注明：①`profiles.track` 用 `String(200)` 而非 Text（对齐 ≤200 校验）；②TEXT 列不能带 `server_default`（MySQL 1101），默认值改由 ORM 层 `default=` 提供；③alembic.ini 注释全 ASCII（GBK 控制台下中文注释会 UnicodeDecodeError）

## Task 2 · 安全原语与守卫 ✅
- [x] `app/core/security.py`：bcrypt hash/verify（`bcrypt` 包，60 格式）；`generate_token()`（secrets.token_urlsafe(32)）+ `hash_token()`（SHA-256 hex）；`validate_password_strength`（≥10 位含字母数字，中文文案）
- [x] `app/core/deps.py`：`get_current_user`（含过期/撤销/停用检查 + last_seen_at 更新）/ `require_password_changed` / `require_admin`
- [x] 验证：用例覆盖（test_security_storage.py：bcrypt 格式、token 只存哈希）
- 偏差注明：require_admin 依赖链挂在 require_password_changed 之下（管理面=业务面，先过 MUST_CHANGE_PWD 守卫再验角色）

## Task 3 · Pydantic 模型 ✅
- [x] `app/schemas/auth.py`：RegisterIn/LoginIn/ChangePasswordIn/TokenOut/UserOut（用户名 `^[A-Za-z0-9_.-]+$` 3–50）
- [x] `app/schemas/profile.py`：MixedField（text+tags、`.filled` 判定、标签 ≤20 字）/ ProfileIn（**全量语义 7 项必填**=规格评审修正）/ ProfileOut（**不含 profile_version**）/ `profile_completion()`（已填 ÷7 两位小数）
- [x] 验证：非法输入 422 用例在 test_profile_api.py

## Task 4 · 认证 API + 服务 ✅
- [x] `app/services/auth_service.py`：register（事务建 user+profile）、login（锁逻辑：failed+1、≥5 锁 10min、成功清零、统一 401 文案防用户名探测）、issue_session、change_password（must_change_pwd 分支免旧密码、新==旧 422）、revoke_current/other/all_sessions
- [x] `app/api/auth.py`：register/login/logout/me/change-password 五路由（行为=规格 §2 表）
- [x] `app/bootstrap.py`：启动幂等建 admin（初始密码只在此文件出现，不落日志）；挂 FastAPI lifespan
- [x] 验证：test_login / test_must_change_pwd / test_change_password / test_register

## Task 5 · 档案 API ✅
- [x] `app/api/profile.py`：GET/PUT（守卫：会话+已改密）；PUT 全量语义、内容有变才 +1 版本（逐字段比对）
- [x] 验证：test_profile_api.py（响应无 profile_version 字段；原样重提交版本不递增）

## Task 6 · Admin 用户管理 API ✅
- [x] `app/api/admin_users.py`：列表（含完善度）/建号（must_change_pwd=True）/PATCH 停用启用（停用撤全部会话）
- [x] 验证：test_admin_users.py（不能停自己 400；唯一 admin 自停被「最后一个」守卫拦 400——请求者是 active admin 时两守卫合流，代码保留「最后一个」分支作纵深防御）

## Task 7 · 后端测试 ✅
- [x] `tests/conftest.py`：SQLite 内存 `sqlite://`（StaticPool）+ `get_db` dependency_overrides；**不进 TestClient 上下文**（lifespan 会连真 MySQL），需要初始 admin 的用例显式调 `ensure_initial_admin`
- [x] 规格 §5 十组用例落 7 个测试文件：test_register / test_login / test_must_change_pwd / test_change_password / test_sessions_profile_isolation / test_profile_api / test_admin_users / test_security_storage（含评审补充的完善度公式用例 0.29→1.0）
- [x] 验证：`uv run pytest` **32 passed**（约 20s，无需真 MySQL）
- 偏差注明：未标 `@pytest.mark.mysql` 用例——十组用例 SQLite 全覆盖，MySQL 专属行为（Enum 约束）由迁移往返验证兜底

## Task 8 · 前端基座 ✅
- [x] 加依赖：react-router-dom / vitest / @testing-library/react / @testing-library/jest-dom / @testing-library/user-event / jsdom；vite.config 加 test 配置（`defineConfig` 改从 `vitest/config` 导入）+ dev proxy `/api → 8000`
- [x] `src/api/client.ts`：Bearer 注入、401 清态回调、403 MUST_CHANGE_PWD 置全局态、ApiError 归一 detail/message/422 数组
- [x] `src/auth/AuthContext.tsx` + `RequireAuth`（未登录跳 /login；must_change_pwd 只渲染改密层）+ `ChangePasswordGate`
- [x] 验证：vitest 守卫用例（未登录跳 /login）

## Task 9 · P01 页面 ✅
- [x] `src/pages/Login.tsx`：登录/注册切换；强制改密层独立组件（P01-1：新密码+确认+强度提示、无关闭入口、成功后 refresh 回业务页）
- [x] 验证：vitest §5-2（只渲染改密层、唯一按钮「修改后继续」）；真机弱口令拦截
- 偏差注明：登录失败走统一 401 文案展示（计划写「400 展示」系笔误，API 实际 401）

## Task 10 · AppShell + P02 页面 ✅
- [x] `src/components/AppShell.tsx`：240px 侧栏（导航未开放置灰 + 账号块=username 兜底 + @username，无切换/无新建）+ 页头完善度
- [x] `src/pages/Profile.tsx`：区块 A + 区块 B 全字段（四组 chips 回车/失焦添加可删、客户端全量校验必填定位、保存 toast、完善度刷新；「用历史文章反算」置灰待 M2）
- [x] 验证：vitest §5-3/4/5 + 真机

## Task 11 · 真机验证 ✅
- [x] 本机起库 + `uvicorn`（8000）+ `vite dev`（5173）（踩坑：compaction 前遗留 uvicorn 占 8000，先 taskkill 再起）
- [x] Playwright 走查（`.stitch/work/m1_walkthrough.mjs`，Edge 有头）：注册→登录→改密守卫→填档案→保存→刷新档案仍在，**13 项全 PASS**
- [x] 后端进程重启复验（`.stitch/work/m1_restart_check.mjs`）：旧数据仍在、token 失效后重登正常、完善度 100%，**2 PASS**
- [x] 截图留档 `.stitch/work/m1-walkthrough/`（9 张 + RESULT.txt + RESTART.txt），关键屏已目检与出图对齐

## Task 12 · 收尾 ✅
- [x] 全量 `uv run pytest`（32 passed）+ `npm run build`（tsc 0 错）+ `npx vitest run`（6 passed）
- [x] 提交：按「规格修订 / 后端 / 前端+收尾」分三笔
- [x] 本计划回填实跑结果（即本文件勾选与偏差注明）
- 偏差注明：走查残留数据已清——dev 库 downgrade/upgrade 重置为新库，并重启后端验证出厂流程（admin/admin123456789 + must_change_pwd=true）可登录
