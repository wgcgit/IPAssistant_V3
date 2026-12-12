# M1 实施计划 · 账号与档案

| 项 | 内容 |
|---|---|
| 规格 | `docs/superpowers/specs/2026-12-12-m1-auth-profile-design.md`（已评审通过的版本为准） |
| 交付形态 | 垂直切片：后端 API + P01/P02 前端 + 路由守卫，完成即可真机登录、填档案 |
| 验收映射 | PRD §7-14（首登强改密）、§7-15（1:1 + 数据隔离）、§7-19（档案页无版本痕迹） |
| 状态 | 进行中（勾选框随实现逐格回填；偏离规格处当行注明） |

## Task 0 · 本机库脚本移植
- [ ] `scripts/setup-local-db.ps1`：从 V2 移植，库名 `ipassistant_v3`，幂等（存在即跳过），沿用本机 MySQL `D:\Software\MySQL\mysql-9.2.0-winx64`
- [ ] 验证：脚本跑两遍第二遍无副作用；`SHOW DATABASES` 可见

## Task 1 · ORM 模型 + 首个迁移
- [ ] `app/models/user.py` / `profile.py` / `session.py`（列定义=规格 §1；JSON 列用 `sa.JSON`）
- [ ] `app/models/__init__.py` 汇总导出，供 Alembic `target_metadata` 拾取
- [ ] `migrations/versions/0001_m1_users_profiles_sessions.py`（手写，不用 autogen，命名约定走 Base.metadata）
- [ ] 验证：`uv run alembic upgrade head` 在本机库成功；`downgrade base` 可回滚

## Task 2 · 安全原语与守卫
- [ ] `app/core/security.py`：bcrypt hash/verify（passlib 不引入，直接 bcrypt 库或 argon2？——**定：bcrypt 经 `bcrypt` 包**，60 格式哈希）；`generate_token()`（secrets.token_urlsafe(32)）+ `hash_token()`（SHA-256 hex）
- [ ] `app/core/deps.py`：`get_current_user` / `require_password_changed` / `require_admin`（行为=规格 §2 守卫）
- [ ] 验证：单元测试——哈希可验证、token 哈希稳定、错误密码 False

## Task 3 · Pydantic 模型
- [ ] `app/schemas/auth.py`：RegisterIn/LoginIn/ChangePasswordIn/TokenOut/UserOut
- [ ] `app/schemas/profile.py`：ProfileOut（**不含 profile_version**）/ProfileUpdateIn（混合字段 `{text,tags}` 校验、speed_wpm 50–500、max_sentence_len 10–100）
- [ ] 验证：非法输入 422 用例进 T7

## Task 4 · 认证 API + 服务
- [ ] `app/services/auth_service.py`：register（事务建 user+profile）、login（锁逻辑：failed+1、≥5 锁 10min、成功清零）、issue_session、change_password（must_change_pwd 分支、撤销其它会话）、revoke_session(s)
- [ ] `app/api/auth.py`：register/login/logout/me/change-password 五路由（行为=规格 §2 表）
- [ ] `app/bootstrap.py`：启动幂等建 admin（初始密码不落日志）；挂 FastAPI lifespan
- [ ] 验证：见 Task 7 用例 3/4/5/10

## Task 5 · 档案 API
- [ ] `app/api/profile.py`：GET/PUT（守卫：会话+已改密）；PUT 内容有变才 +1 版本
- [ ] 验证：用例 8（响应无 profile_version 字段）

## Task 6 · Admin 用户管理 API
- [ ] `app/api/admin_users.py`：列表/建号/PATCH 停用启用（停用撤会话）
- [ ] 验证：用例 6

## Task 7 · 后端测试
- [ ] `tests/conftest.py`：service 层用 SQLite aiosqlite？——**定：同步 SQLAlchemy，SQLite 内存 `sqlite://`（JSON 列兼容）**；API 测试用 TestClient + dependency_overrides 换会话工厂；MySQL 专属用例标 `@pytest.mark.mysql` 本机跑
- [ ] 规格测试清单 10 组逐条落 `tests/test_auth.py` / `test_profile.py` / `test_admin_users.py`
- [ ] 验证：`uv run pytest` 全绿；`uv run pytest -m mysql` 单独跑（需本机库）

## Task 8 · 前端基座
- [ ] 加依赖：react-router-dom / vitest / @testing-library/react / jsdom；vite.config 加 test 配置
- [ ] `src/api/client.ts`：Bearer 注入、401 清态跳 /login、403 MUST_CHANGE_PWD 置全局态
- [ ] `src/auth/AuthContext.tsx` + 路由守卫组件
- [ ] 验证：vitest 守卫用例（未登录跳 /login）

## Task 9 · P01 页面
- [ ] `src/pages/Login.tsx`：登录/注册切换 + 强制改密不可关闭弹层（按 `.stitch/designs/P01-0.png` / `P01-1.png`）
- [ ] 验证：登录→400 展示；改密层无关闭入口（快照级样式对齐即可，细像素不追）

## Task 10 · AppShell + P02 页面
- [ ] `src/AppShell.tsx`：240px 侧栏（账号块=显示名兜底 username + 用户名；未开放菜单置灰）
- [ ] `src/pages/Profile.tsx`：区块 A + 区块 B 全字段（chips 可增删、必填拦截定位、保存 toast）
- [ ] 验证：真机流程（见 Task 11）

## Task 11 · 真机验证
- [ ] 本机起库 + `uvicorn`（8000）+ `vite dev`（5173）
- [ ] Playwright 走查：注册→登录→改密守卫→填档案→保存→重启后档案仍在
- [ ] 验收 §7-14 路由断言：must_change_pwd 未改密前业务页不可渲染
- [ ] 截图留档 `.stitch/work/m1-walkthrough/`

## Task 12 · 收尾
- [ ] 全量 `uv run pytest` + `npm run build` + `npx vitest run`
- [ ] 提交（一个 M1 提交或按 Task 分批，视颗粒度）
- [ ] 本计划回填实跑结果；偏差处逐条注明（计划与实现逐字同步，约定文档 §8）
