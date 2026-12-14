# M6 工作台首页与设置收尾 · 实施计划

- 日期：2026-12-13
- 规格来源：`docs/superpowers/specs/2026-12-13-m6-workbench-settings-design.md`（定稿 068f977，拍板①–⑧）
- 验收基线：pytest 119 / vitest 34 / build 0 错

## Task 1 · 后端基座（summary + me 扩展）✅（5658982，6 组新测试全量绿）

- [x] `UserMeOut` 补 `last_login_at: str | None`（`auth.py` me 端点，实现同 AdminUserOut）
- [x] misc.py 新增 `GET /api/summary`（`require_password_changed` 鉴权）：
  - 四类计数一律 `profile_id` 过滤：pending_topic_cards=topics(candidate)、pending_drafts=articles(generated+draft)、low_confidence_runs=runs(low_confidence=1 AND status IN success,partial)、corpus{competitor=active、history、types=active、unpublished_backup=adopted}
  - 定位 id：pending_topic_run_id（有 candidate 的最新 topic run）/ pending_draft_run_id（有 draft 的最新 script run，终态），无则 None
  - 摘要条：account=username、track、speed_wpm、profile_updated_at（恒非空）
- [x] 后端测试 ~6 组：空库全 0；各态计数与定位 id；profile 隔离（B 看 A 全 0，含 article_types）；me() 含 last_login_at；must_change_pwd 会话打 summary 403/423（同既有数据面口径）
- [x] 全量 pytest 回归（基线 119 → 预期 +6）

## Task 2 · 前端两页 + 壳与路由 ✅（5658982）

- [x] api types/client：SummaryOut、MeInfo.last_login_at、getSummary()
- [x] P00 `WorkbenchPage`（/workbench）：页头两按钮；摘要条（track==="" → 「还没填档案 →」）；三待办卡（0 灰态无箭头；点击按拍板③跳转）；最近运行（复用 /api/runs?page_size=8，行点击 → /runs?run={id}，底部「查看全部 →」）；语料体检（竞品<3 标黄「建议至少 3 篇」）；空态（三卡全 0 且语料全 0）专属引导行 + 高亮「去填账号档案」
- [x] P21 `SettingsPage`（/settings）：三 tab；tab 栏下灰字提示；tab1 账号与安全（用户名+角色徽标/改密三字段 → change-password，成功 toast，422 透传/「旧密码不正确」；最近登录时间；脚注）；tab2 运行记录摘要+进入 → /runs；tab3 用户管理（仅 admin 渲染：表格 用户名/角色/状态/最近登录/档案完善度 + 新建用户弹层（≥10 位含字母数字提示）+ 停用/启用 confirm + 脚注）
- [x] 壳：App.tsx 加 /workbench、/settings 路由；`/` 与 `*` 兜底 → /workbench；AppShell 启用「工作台」「设置」NavLink
- [x] Login.tsx 落点拆分：登录成功 → /workbench；注册成功 → /profile（拍板⑦）
- [x] P20 RunHistoryPage：low_confidence 行加「低置信」灰标（lowconf token）

## Task 3 · 前端测试 ✅（vitest 39/39 + build 0 错，5658982）

- [x] `m6.test.tsx` ~4 组：P00 三卡/灰态/空态引导/点击带 id/track="" 引导文案；语料体检 <3 标黄；最近运行 ?run=；P21 三 tab、改密 422 与成功流、admin tab 可见性、新建 409 透传、停用 confirm；P20 低置信灰标；路由用例（/ 与 * → /workbench、登录落 /workbench、注册落 /profile）
- [x] tsc + build 零错；全量 vitest 回归（基线 34 → 预期 +5 左右）

## Task 4 · 真机走查（简版）✅（主 16+续 8+重启持久 4 全过，m6-walkthrough/）

- [x] 出厂空态截图 → API 预置档案+3 竞品+一轮选题 → P00 计数非 0、竞品体检绿 → P21 改密 + admin 新建用户 + 停用启用 → 重启持久抽查 → 截图 `m6-walkthrough/` → 库重置出厂

## Task 5 · 收尾 ✅

- [x] 全量 pytest 125 + vitest 39 + build 0 错；提交（实现 5658982）；计划回填；RESUME-dev.md + 记忆更新（全项目收官 → 发收尾语，见「已完成追加：M6」）
