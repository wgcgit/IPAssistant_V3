# IPAssistant V3.0 · 页面详细描述（供 Stitch 绘制 UI）

| 项 | 内容 |
|---|---|
| 来源 | `IPAssistant_V3.0_PRD.md` |
| 用途 | 逐屏喂给 Stitch 生成低保真 UI，再按本文件验收区块完整性 |
| 版本 | V3.0-UX-02（按页面修改意见修订） |
| 日期 | 2026-12-12 |

---

## 0. 怎么用这份文件

1. **先跑一次全局基调**（第 1 节末尾的 Prompt），拿到侧边导航壳与设计系统，后续所有页面在同一会话里生成，保证一致。
2. **一屏一次 Prompt**。本文件共 21 屏，每屏给一段可直接粘贴的英文 Prompt + 中文区块说明。
3. **多状态页面分开生成**：选题工作台、写稿工作台各 3 态（输入 / 运行中 / 裁决），首页、快照页各 1 态，共 21 屏。
4. Prompt 里只写结构、组件、文案占位，不写产品背景故事——Stitch 会把故事变成插画，而这是工具型后台，不需要插画。
5. 生成后按该页「区块清单」逐条对；缺区比缺样式严重，先补齐结构。
6. 界面文案用中文写入 Prompt；若生成中文乱码，改英文占位再替换。

**标 ⚠️ 的两项是我建议新增、V3.0 PRD 里没有的**（首页工作台、语料体检），你确认后我再补进 PRD。

---

## 1. 全局设计基调

| 维度 | 定调 | 理由 |
|---|---|---|
| 产品形态 | 桌面 Web 后台，1440×900 基准，左侧导航 + 主内容区 | 信息密集的长流程工具，不是移动端消费产品 |
| 视觉语气 | 冷静、致密、工具感；卡片白底 + 极轻阴影 + 1px 分隔线 | 用户每天要看几十张卡、十几张表，装饰越少越好 |
| 留白 | 紧凑。表格行高 44px，区块间距 16/24px | 大留白会让裁决类页面一屏看不完 |
| 圆角 / 阴影 | 8px / `0 1px 2px rgba(16,24,40,.06)` | 统一，不追求个性 |
| 字体 | 中文 PingFang SC / 思源黑体；正文 13px、表格 13px、页标题 20px、标签 12px；数字用等宽对齐 | 指标要能纵向比对 |
| 禁用 | 插画、渐变营销 banner、大图轮播、色块堆叠 | 会挤压信息密度 |

**色彩语义（写进每一屏 Prompt，保持一致）**

| 用途 | 色值 |
|---|---|
| 页面底色 | `#F7F8FA` |
| 卡片底 | `#FFFFFF` |
| 主色 / 主按钮 | `#4F46E5` |
| 正文 / 次要文字 | `#111827` / `#6B7280` |
| 边框 | `#E5E7EB` |
| 采纳·成功 | `#16A34A` |
| 驳回·失败 | `#DC2626` |
| blocked（合规拦截） | `#EA580C` |
| low_confidence（低置信） | `#6B7280` 灰标签 |
| 未发布 | `#F59E0B` |
| 人工放行 | `#7C3AED` 紫标签 |

### 全局导航结构

```
左侧固定导航 240px
├─ 顶部：账号标识（「AI 工具观察」+ 用户名 admin，静态展示，不可切换；单档案，多档案为二期）
├─ 工作台 ⚠️
├─ 选题工作台
├─ 写稿工作台
├─ 资产
│   ├─ 备选选题库
│   ├─ 备选文章库
│   └─ 提词卡
├─ 语料库
│   ├─ 历史文章
│   ├─ 竞品文章
│   └─ 类型标签
├─ 账号档案（内容口径 + 个人合规规则，一账号一档案）
└─ 设置（系统级）
    ├─ 账号与安全
    ├─ 运行记录
    └─ 用户管理（仅 admin 可见）
```

### 全局基调 Prompt（第一步跑这个）

```
Design the design system and app shell for a desktop web admin tool used by a Chinese
video-script creator. Left fixed sidebar 240px, white, thin dividers, seven nav groups:
工作台 / 选题工作台 / 写稿工作台 / 资产 / 语料库 / 账号档案 / 设置, each with a 16px
line icon; a static account identity block pinned at the sidebar top showing the active
account name and the logged-in username; it is informational only, with no dropdown and
no create-profile action. Main area background #F7F8FA, white cards with 8px radius and very subtle
shadow, 1px #E5E7EB dividers, indigo #4F46E5 primary buttons. Typography: 13px body,
20px page titles, 12px tag chips, tabular numerals for metrics. Dense and calm,
no illustrations, no gradients, no marketing banners. Provide the empty page state
and the component tokens: tag chip, status badge, data table row, filter chip,
primary/secondary buttons. Use one dropdown select component for all type filters, and use a centered modal dialog (not a right drawer) for create-tag actions.
```

---

## 2. 页面清单

| 编号 | 页面 | 状态数 | 数据密度 |
|---|---|---|---|
| P00 | 工作台首页 ⚠️ | 1 | 中 |
| P01 | 登录 / 注册 / 强制改密 | 1 屏 3 态 | 低 |
| P02 | 账号档案 | 1 | 中（表单） |
| P03 | 类型标签管理 | 1 | 低 |
| P04 | 历史文章列表 | 1 | 高 |
| P05 | 历史文章详情 / 编辑 | 1 | 中 |
| P06 | 竞品文章列表 | 1 | 高 |
| P07 | 竞品文章详情 / 编辑 | 1 | 中（表单 + 模型分析结果区） |
| P08 | 备选选题库 | 1 | 高 |
| P09 | 备选选题详情 | 1 | 中 |
| P10 | 备选文章库 | 1 | 高 |
| P11 | 备选文章详情 | 1 | 中 |
| P12 | 选题工作台 · 输入 | 1 | 中 |
| P13 | 选题工作台 · 运行中 | 1 | 中 |
| P14 | 选题工作台 · 卡片裁决 | 1 | 极高 |
| P15 | 写稿工作台 · 输入 | 1 | 中 |
| P16 | 写稿工作台 · 运行中 | 1 | 中 |
| P17 | 写稿工作台 · A/B 裁决 | 1 | 极高 |
| P18 | 快照页 | 1 | 低（单栏只读） |
| P19 | 提词卡 | 1 | 中（打印友好） |
| P20 | 运行记录 | 1 | 高 |
| P21 | 设置 | 1 | 低（三 tab，内容口径已并入 P02） |

---

## P00 · 工作台首页 ⚠️

**目的**：每天进系统第一眼回答"今天该干哪三件事"。V3.0 PRD 没有这个页面，但缺了它，用户得自己翻三个库才知道有没有待裁决的东西。

**布局**：单栏主区，自上而下 4 段。

1. 页头：`工作台` + 右侧主按钮 `新建选题`（实心）+ `开始写稿`（描边）
2. 账号摘要条：一行四组文字——账号 `AI 工具观察` / 赛道 / 实测语速 260 字每分 / 档案更新于 12-11（可点进档案页；不设档案名、不设档案版本）
3. 三张待办卡（横排，等宽）：`待裁决选题卡 12 张`、`待采纳稿件 4 篇`、`低置信运行 2 个`；每张带数字大字 + 一句副文案 + 右侧箭头；数字为 0 时卡片变灰、副文案改「暂无」
4. 下半区两栏：左 2/3 为「最近运行」时间线列表（类型 / 状态徽标 / 时间 / 耗时 / 点进详情）；右 1/3 为「语料体检」 ⚠️——竞品文章 N 篇（< 3 标黄）、历史文章 N 篇、类型标签 N 个、未发布备选稿 N 篇

**状态**：新用户空态——待办三卡全部为 0，语料体检全为 0 并给一条引导「先填账号档案 → 再投喂 3 篇竞品文章」，主按钮高亮「去填账号档案」。

**交互**：待办卡点击 → 对应页面并自动带上筛选条件（如点「待裁决选题卡」进 P14 并定位到未裁决那张）；最近运行点击 → P20 运行详情。

```
Design a desktop dashboard screen for a Chinese script-production admin tool.
Left 240px sidebar shell as defined. Main area: page title 工作台 with two buttons
新建选题 (filled indigo, primary) and 开始写稿 (outlined); below a single-line
summary strip with four inline metrics (账号 AI 工具观察, 赛道, 实测语速 260 字每分, 档案更新于 12-11);
then three equal-height stat cards in a row: 待裁决选题卡 12, 待采纳稿件 4, 低置信运行 2,
each with a large number, one-line caption and a right chevron. Bottom split 2:1:
left a vertical activity list titled 最近运行 with status badges (success green,
partial amber, blocked orange, failed red), right a compact panel titled 语料体检 with
four rows of counts and one warning row highlighted amber. Dense, calm, no illustration.
```

---

## P01 · 登录 / 注册 / 强制改密

**布局**：单屏居中卡片 400px，页面底色 `#F7F8FA`，无侧导航。

- 卡片内：产品名 IPAssistant V3.0、一行副标题、用户名输入、密码输入（带显隐切换）、主按钮「登录」、底部「还没有账号？注册」
- 左下角一行灰色小字：部署环境标识，不出现任何初始密码提示

**注册态**：同一卡片切换为「注册」，字段 用户名 / 密码 / 确认密码，主按钮「注册并进入档案」。一个账号自动绑一个档案，注册时不让用户起档案名。

**强制改密态**：登录成功后**不可关闭**的弹层：新密码 / 确认新密码 / 强度提示条 /「修改后继续」，无取消按钮、无右上角关闭。未改密前任何业务页不可进入。

```
Design a centered login screen for a Chinese desktop admin tool, 400px card on a
#F7F8FA background, no sidebar. Card contains product name IPAssistant V3.0, a subtitle
line, username field, password field with a show/hide eye icon, one full-width indigo
primary button 登录, and a small centered link 还没有账号？注册. Minimal, no illustration,
no marketing copy. Also show a compact variant of the same card as a non-dismissible
modal titled 首次登录请修改密码 with two password fields, a password strength bar and
one primary button 修改后继续, with no close icon.
```

---

## P02 · 账号档案

**目的**：一次性填写、低频更新，是选题与写作的底层依据。**一个账号只有一个档案**——所以本页没有档案名，也没有档案切换，用户名即档案归属。这仍是全系统最该被认真填的一页，页面上要明确提示「填得越具体，生成越像你」。

**布局**：两栏——左 主表单（约 720px，随窗口自适应），右 侧栏 300px（口径说明 + 影响范围）。

**区块 A · 账号基本口径**

| 字段 | 控件 | 必填 | 说明 |
|---|---|---|---|
| 赛道 / 领域 | 单行输入 | 是 | 决定选题的方向域 |
| 目标人群 | 多行文本 | 是 | 影响 `deconstruct_audience` 痛点解构 |
| 账号定位与差异化 | 多行文本 | 是 | 影响差异化角度与选题卡的门槛判断 |
| 内容边界（不讲什么） | 多行 + 标签混合 | 是 | 进模型反向约束 |
| 语言习惯与口头禅 | 多行 + 标签混合 | 是 | 进同化参照（像不像我） |
| 实测语速 | 数字 + 单位「字每分」 | 是 | 默认 260，右侧有「用历史文章反算」链接 |
| 单句上限 | 数字 + 单位「字」 | 是 | 默认 30 |
| 系列钩子 / 固定栏目 | 多行 | 否 | 给 package 节点当固定收尾选项 |

**区块 B · 个人合规规则**（原「设置 · 个人规则」并入本页，不单独成页）

| 字段 | 控件 | 必填 | 说明 |
|---|---|---|---|
| 禁用词 | 标签输入（Chip 可删） | 否 | 命中即退回，写稿 compliance 节点用 |
| 价值观底线 | 多行文本 | 否 | 对外承诺、人身攻击、绝对化表述等 |
| 敏感话题清单 | 标签输入（Chip 可删） | 否 | 命中即 blocked，不进备选库 |

**侧栏**：①口径说明「一个账号只对应一个档案，改动不会回溯已发布内容；**多档案（矩阵号）为二期能力，本版不提供新建档案与档案切换**」；②三行「哪项影响哪一步」的提示（目标人群 → 痛点解构；语言习惯 → 同化参照；禁用词 → 合规校验）；③一行灰字「原设置·个人规则已合并到这里，设置页只剩系统项」。

**状态**：未填写时字段右侧显示灰色「影响选题质量」小标；必填未填时保存被阻止并定位到第一处缺失；保存成功顶部 toast；有未保存改动时页头按钮变「保存并离开」。

```
Design a settings-style form page titled 账号档案 for a Chinese desktop admin tool, left
sidebar shell with a static account identity block at top (no profile switcher). Two
columns: left 720px form split into two section cards. Card A 账号基本口径 with labeled
fields — 赛道/领域, 目标人群 (textarea), 账号定位与差异化 (textarea), 内容边界 (tag input
with removable chips), 语言习惯与口头禅 (textarea plus chips), 实测语速 (number + unit 字每分
with a link 用历史文章反算), 单句上限 (number + 字), 系列钩子/固定栏目 (textarea); required
fields marked with a small asterisk. Card B 个人合规规则 with 禁用词 tag chips, 价值观底线
textarea and 敏感话题清单 tag chips. There is no profile-name field and no version history.
Right 300px panel with one explanatory note and three short "which field affects which step"
hint lines. Sticky bottom bar with 保存. Dense, calm, form-heavy.
```

---

## P03 · 类型标签管理

**布局**：单栏，主区撑满。页头 `类型标签` + 主按钮 `新建类型`；下一行浅灰提示条：**「V3.0 阶段类型仅用于归类与筛选，不影响生成内容与评分」**——这句必须有，否则用户会误以为它约束生成。

**列表**：占据右侧整块区域、上下撑满到页面底边（行数少时也铺满，不留大片空白），表格形态：

| 列 | 说明 |
|---|---|
| 标签名 | 主文字，≤20 字 |
| 备注 | 次要灰字，≤100 字 |
| 被引用次数 | 右对齐等宽数字 |
| 状态 | 徽标 启用 / 停用 |
| 操作 | 行尾文字按钮 编辑 / 停用 |

**新建 / 编辑用弹出层**：居中 modal（480px），遮罩覆盖主区；字段 名称（≤20 字）/ 备注（≤100 字，选填）/ 状态开关；底部左侧一行灰字「更多约束能力（结构偏好、证据要求、评分权重）将在后续版本开放」，右侧 `取消` / `保存`。列表页不内嵌新建表单，也不使用右侧抽屉。

**空态**：列表区居中空态——「还没有任何类型标签。你写什么、怎么写，先从手建 3–5 个标签开始」+ 主按钮。不提供任何预置类型。

```
Design a list-management page titled 类型标签 in a Chinese desktop admin tool. Top: page
title plus primary button 新建类型, and directly below a pale gray info bar stating that
tags are for grouping only. The list must fill the whole right content area edge to edge
and stay balanced when there are few rows: a full-width data table with columns 标签名,
备注, 被引用次数 (right-aligned tabular number), 状态 (启用/停用 pill), 操作 (text buttons
编辑 停用). Include an empty state variant centered in the list area with one primary
button. Also show a centered 480px modal dialog for creating a tag — name field, optional
remark field, status switch, a gray footnote at bottom left, and 取消 / 保存 buttons. No
right-side drawer.
```

---

## P04 · 历史文章列表

**布局**：导航 + 主区（页头 / 工具栏 / 表格 / 分页条）。

**工具栏**：`类型` **下拉框**（单选，含「全部类型」，不再用 Chip 组）｜搜索框（标题关键词）｜`排序` 下拉（发布日期 / 字数 / 被引用次数）。**不设状态筛选**（历史文章一律是已发布内容），**不设发布日期筛选**，日期只在表格里展示。

**表格列**：标题（可点，主文字）｜类型 Chip｜发布日期｜字数｜时长｜被引用 N 次｜操作（查看 / 编辑 / 删除）。**不出现版本数列**。

**行内强调**：`origin=generated` 的行（由生成稿发布回流）在标题前加一个 8px 圆点 + `生成` 灰标，与手工录入区分。

**状态**：空态「还没有历史文章，先手工录入一篇，或者去写稿工作台生成第一篇」；筛选无结果态（保留工具栏，中央一句「没有匹配的文章，清除筛选」）。

```
Design a data-table page titled 历史文章 in a Chinese desktop admin tool with the
240px sidebar shell. Header with title and primary button 手工录入. A toolbar row with
exactly three controls: a dropdown select for 类型 (default 全部类型), a search input,
and a sort dropdown. Do not include a status segmented control and do not include a date
range filter. Table columns 标题, 类型, 发布日期, 字数, 时长, 被引用, 操作 — no version-count
column; rows are 44px tall, thin dividers, numbers right-aligned with tabular figures;
one row is prefixed with a small dot and a gray 生成 badge. Footer with pagination and a
total count. Include the empty state variant.
```

---

## P05 · 历史文章详情 / 编辑

**布局**：左右两栏——左 正文区（约 60%，**纯文本，不拆段、不带段标签**），右 信息栏 340px。

**左栏（人工可填的只有两个）**：

| 字段 | 说明 |
|---|---|
| 标题 | 单行输入，可直接改 |
| 正文 | 多行文本域，整篇口播稿原文，段落之间空行即可，**不拆成钩子 / 共鸣 / 主张 / 论证 / 金句 / 行动** |

**右栏自上而下**（键值对形态，字段名灰色在左、值在右）：

1. 基本信息：`分类` / `字数` / `时长` / `发布日期` / `来源`
2. **被引用列表**（重点入口）：`被 Run#R12 的选题引用`、`被 S-004 的稿件引用`，每条带时间，全部**新 tab 打开**

**下方整宽区块 · 模型分析结果**（自动生成、只读、带 `模型分析` 小标与右上「重新分析」按钮）：六格卡片——钩子 / 共鸣场景 / 主张 / 论证 / 金句 / 行动指令。每格只有一句模型给出的判断，不可编辑。区块底部一句说明：这些是系统调用模型对正文做的拆解，写稿与选题时作为同化参照使用，人工不填写。

**无版本管理**：本页不出现版本号、版本下拉与版本列表。文章可随意修改，系统不记录每次改动内容；**被引用时保存的是不可变快照**（快照页 P18）。页头只有 `删除` 与 `编辑`。

**编辑态**：标题与正文切为可编辑，页头按钮变 `取消` / `保存`，底部灰字提示「保存后模型分析将重新生成，已生成的快照不受影响」。

```
Design an article detail page in a Chinese desktop admin tool, 240px sidebar shell. Two
columns: left a wide document card containing only a 标题 field and a plain 正文 text area
with paragraph spacing — no section labels such as 钩子 or 论证. Right a 340px panel as
key-value rows: 分类, 字数, 时长, 发布日期, 来源, then a titled list 被引用 with two entries
each showing a timestamp and an external-link icon. Below the two columns a full-width
section card titled 模型分析结果 marked as automatically generated and read-only, with a
重新分析 button at its top right; it holds six small read-only judgment cards labeled 钩子,
共鸣场景, 主张, 论证, 金句, 行动指令, each tagged 模型分析, plus one explanatory footnote.
There is no version number, no version dropdown and no version history anywhere. Also show
the editing variant: 标题 and 正文 become editable, header buttons 取消 / 保存.
```

---

## P06 · 竞品文章列表

布局同 P04，但多一个关键提示。

**页头**：`竞品文章` + 主按钮 `录入竞品` + 次按钮 `待采集清单`（点击展开缺口提示）。

**工具栏**：对标账号 **下拉框**（含「全部账号」）｜**类型下拉框**（含「全部类型」，不再用 Chip 组）｜搜索框。**不设拆解完整度筛选**——完整度只作为表格列里的状态展示（保留完整 / 缺层两态徽标）。

**表格列**：标题｜对标账号｜互动数据（点赞/收藏/评论 三数字并排，用 · 分隔）｜类型 Chip｜拆解完整度（四格小方块 hook/structure/evidence/conversion，缺层为空心）｜原文链接（外链图标）｜操作。

**行内规则**：拆解缺层的那一行在末尾加 `低置信` 灰标。

```
Design a competitor-content table page titled 竞品文章 in a Chinese desktop admin tool,
240px sidebar. Header: title, primary button 录入竞品, secondary button 待采集清单.
Toolbar with three controls only: an account dropdown select, a 类型 dropdown select
(default 全部类型), and a search input — no completeness segmented control.
Table columns 标题, 对标账号, 互动数据 (three inline numbers separated by dots), 类型,
拆解完整度 (four small squares labeled hook/structure/evidence/conversion where missing
ones render as hollow outlines), 原文链接 (link icon), 操作. One row shows a gray 低置信
badge. Dense table styling, tabular numerals.
```

---

## P07 · 竞品文章详情 / 编辑

**布局**：单栏，三段卡片。

1. 卡片「基础信息」：标题 / 对标账号 / 原文链接 / 发布时间 / 类型标签（下拉）/ 互动数据（点赞 · 收藏 · 评论 三个数字输入并排）
2. 卡片「文章内容」：只有一个 `标题` 与一个 `正文` 多行文本域——粘贴口播稿原文即可，**不要求人工拆段**；卡片右上角灰字「粘贴原文即可，不需要人工拆段」
3. 卡片「模型分析 · 爆款四层拆解」：**只读**，四格——`hook 钩子` / `structure 结构` / `evidence 证据` / `conversion 转化`，每格一句模型判断 + `模型分析` 小标；卡片右上角有「重新分析」按钮。**这四格不再是可以手填的文本域**。底部说明「拆解由系统调用模型生成，人工只提供标题、正文、链接与互动数据」。缺层时该格显示「未识别到该层」+ `低置信` 灰标，而不是让用户手填补齐。
4. 卡片「引用记录」：被哪些 Run 引用过，列表形式
5. 底部吸底条：保存 / 保存并去选题

**保存副作用**：保存标题或正文会触发一次模型重新分析并立即刷新拆解结果（不阻塞保存）。

```
Design a competitor article detail form page in a Chinese desktop admin tool with the
240px sidebar. Stacked white section cards. Card 1 基础信息: 标题, 对标账号, 原文链接,
发布时间, 类型标签 dropdown, and three inline number inputs 点赞 收藏 评论. Card 2 文章内容:
a 标题 field and one large 正文 textarea for the pasted transcript, with a muted top-right
hint saying no manual segmentation is needed. Card 3 模型分析 · 爆款四层拆解: read-only, four
judgment cells labeled hook 钩子, structure 结构, evidence 证据, conversion 转化, each
rendering one model sentence with a 模型分析 tag and no textarea, plus a 重新分析 button at
the card's top right and a footnote that the model produces this analysis. Card 4 引用记录
listing two runs. Sticky bottom action bar with 保存 and 保存并去选题.
```

---

## P08 · 备选选题库

**布局**：单栏表格页，结构与 P04 一致，但状态列是本页重点。

**表格列**：T 编号｜一句话主张（单行截断 + hover 展开）｜类型 Chip｜四维分（四个 8px 微型条 + 总分数字）｜**已生成 N 篇**（数字 + 小进度点）｜状态徽标（未生成 / 生成中 / 已生成 N 篇）｜最近生成时间｜操作（查看 / 用它写稿）。

**工具栏**：类型**下拉框**（含「全部类型」，与附录 A 口径对齐）、状态分段控件（全部 / 未生成 / 已生成）、搜索。

**行内规则**：`生成中` 行在状态处显示跳动点 + 该行操作禁用。

```
Design a table page titled 备选选题库 in a Chinese desktop admin tool, 240px sidebar.
Toolbar with a type dropdown select (default 全部类型), segmented control 全部/未生成/已生成,
search input. Table columns: T 编号, 一句话主张 (single line truncated), 类型, 四维分 (four
tiny horizontal 8px bars followed by a bold total score), 已生成 N 篇 (number plus small dot
indicators), 状态 badge (未生成 / 生成中 with pulsing dot / 已生成 3 篇), 最近生成时间, 操作
with 查看 and 用它写稿. Dense table, tabular numerals, thin dividers.
```

---

## P09 · 备选选题详情

**布局**：上 主张区（大字，视觉主角）→ **基本信息区（全量，键值对）** → 中 三列信息 → 下 已生成稿件列表。

1. 主张区：`一句话主张 · T-012` 小标 + 22px 加粗句子 + 类型 Chip + 状态徽标 + 右侧「查看来源运行」次按钮 / 「用它写稿」主按钮
2. **基本信息区（本页必须给全，不许省略）**——四列键值对，共 8 个单值 + 2 个跨两列的长值：

| 字段 | 值示例 | 备注 |
|---|---|---|
| 编号 | T-012 | |
| 类型 | 方法论 | Chip |
| 状态 | 已生成 3 篇 | 徽标，只有三态：未生成 / 生成中 / 已生成 N 篇 |
| 已生成数量 | 3 篇 · 可无限复用 | 与状态同源 |
| 四维总分 | 3.8 / 5 · 达标 | 门槛 ≥3.6 |
| 来源运行 | Run#R19 | 可点，新 tab 进 P20 |
| 创建时间 | 2026-12-09 10:30 | |
| 最近生成 | 2026-12-10 16:20 | |
| 四维明细 | 痛点 4 / 差异 4 / 可讲 3 / 钩子 4 | 跨两列，四段进度条 + 数字 |
| 风险说明 | 与 T-010 角度接近，注意区分讲法 | 跨两列，带 `模型说的` 小标 |

3. 三列：①三个标题方向（三行，每行前有钩子类型小标：冲突 / 利益 / 好奇）②差异化角度（"别人怎么讲 → 我怎么讲"两段对照）③痛点引用（带编号的引文）+ 对标引用（快照 Chip，点击进 P18）
4. 已生成稿件列表：S 编号 / 版本 / 字数 / 时长 / 状态 / 时间，每行可新 tab 打开 P11；未通过的运行只显示状态，不给正文入口

```
Design a topic detail page in a Chinese desktop admin tool, 240px sidebar. Top hero block:
small label 一句话主张 · T-012, a bold 22px claim sentence, a type chip, a status badge, and
two buttons on the right 查看来源运行 (outlined) and 用它写稿 (primary). Directly below, a
full-width card titled 基本信息 laid out as a four-column key-value grid holding 编号, 类型,
状态, 已生成数量, 四维总分, 来源运行, 创建时间, 最近生成, plus two spans-across-two-columns
fields: a four-bar score strip 四维明细 and a 风险说明 line tagged 模型说的. Then three equal
columns: 三个标题方向 (three stacked rows prefixed by 冲突/利益/好奇 tags), 差异化角度 (two
short compared paragraphs 别人怎么讲 and 我怎么讲), 痛点与对标引用 (a quoted pain line with an
ID plus chip-style snapshot buttons). Bottom a compact table 已生成稿件 with columns S 编号,
版本, 字数, 时长, 状态, 时间.
```

---

## P10 · 备选文章库

**布局**：表格页。**页头必须有状态说明**：一行浅灰提示「已采纳 = 合格稿；标记已发布后进入历史文章视图，仍是同一条目」。

**表格列**：S 编号｜标题｜类型 Chip｜来源选题（T 编号，可点）｜当前版本 v2｜字数｜时长｜状态徽标（已采纳 / 已发布）｜操作（查看 / 修订 / **标记已发布** / 导出提词卡）。

**关键交互**：`标记已发布` 为行内文字按钮，点击弹二次确认（不是长表单）：

```
将把这条稿件标记为已发布。
· 正文不变，不产生新版本
· 会同时出现在「历史文章」视图里，供以后选题与写稿参考
[取消] [确认标记]
```

已发布的行，按钮变灰文字「已发布」不可再点。

```
Design a table page titled 备选文章库 in a Chinese desktop admin tool, 240px sidebar.
Under the title a pale gray one-line note explaining 已采纳 and 已发布. Table columns:
S 编号, 标题, 类型, 来源选题 (T-code link), 当前版本, 字数, 时长, 状态 badge
(已采纳 amber / 已发布 green), 操作 with text buttons 查看 修订 标记已发布 导出提词卡.
Also show a small centered confirmation dialog titled 将把这条稿件标记为已发布 with two
bullet lines and buttons 取消 / 确认标记.
```

---

## P11 · 备选文章详情

**布局**：左 正文（60%）+ 右 信息栏 340px + 下方整宽模型分析区。

**左栏（人工可填的只有两个）**：`标题` 单行输入、`正文` 多行文本域（整篇口播稿原文，段落之间空行即可）。**不拆成钩子 / 结构 / 证据 / 转化等段标签**。

**右栏自上而下**（键值对形态）：

1. 基本信息：S 编号、状态徽标（已采纳 / 已发布）、类型 Chip、来源选题（可点，新 tab）、当前版本（备选稿保留 v1/v2/v3，因为修订要出新版本）
2. 指标卡：字数 / 预估时长（带达标徽标 ±5%）/ 单句超标率 / 书面词命中 / 模板句复用率——**超标项标红，达标项标绿**
3. **参考文章**（核心入口）：N 条快照卡片，每条标题 + `快照 12-10 16:40 · 基于 v3` + 状态点（原文已改=黄点 / 一致=绿点），点击进 P18
4. 操作：修订（生成新版本）/ 标记已发布 / 导出提词卡

**下方整宽区块 · 模型分析结果**（自动生成、只读）：采用结构（structure_type 中文名）/ 结构选择理由（若为「模型随机」则必须给理由）/ 合规结论（带 `系统判的` 小标）。三格各一句，不可编辑。底部说明：结构、理由与合规结论均由模型与规则产出，人工只改正文；正文改动后指标与结论同步重算。

**修订态**：右栏顶部变版本列表 v1/v2/v3（当前可编辑），正文区可编辑；底部吸底条「保存为新版本 · 将重算指标」。

```
Design a script detail page in a Chinese desktop admin tool, 240px sidebar. Left 60% card
containing only a 标题 field and one plain 正文 textarea with paragraph spacing — no section
labels inside the body. Right 340px panel as key-value rows: S code, status badge, type
chip, link to source topic, current version dropdown, then a metrics card with five rows
字数/预估时长/单句超标率/书面词命中/模板句复用率 where passing values are green and
exceeding ones red, then a 参考文章 list of snapshot cards each with a title, a timestamp
and a colored status dot, then action buttons 修订 标记已发布 导出提词卡. Below both columns a
full-width read-only card 模型分析结果 with three judgment cells 采用结构 / 结构选择理由 /
合规结论, each tagged 模型分析 or 系统判的, plus a footnote. Variant: editing state with a
version list v1/v2/v3 at the top of the panel and a sticky bar 保存为新版本 · 将重算指标.
```

---

## P12 · 选题工作台 · 输入

**布局**：单栏，两段式。

1. **顶部步骤条**（横向 4 步）：`配置输入 → 运行中 → 卡片裁决 → 入库`，当前第 1 步高亮
2. **表单区**（一张大卡）：
   - 竞品文章选择：多选列表（搜索 + 勾选，行内显示标题 / 账号 / 互动数据）；已选 N 篇时顶部显示绿色「达到建议数量」，< 3 篇显示琥珀色提示「建议至少 3 篇，不足会降低置信度」
   - 历史文章选择：同构多选，选填，提示「用于保持你的语言风格，并避免重复自己」
   - 文章类型：下拉（必填）
   - 对标账号：连接式输入（可从已有账号联想），选填
   - 选题方向：多行文本，≤200 字，带字数计数
   - 本轮卡数：数字步进器，默认 10，范围 8–12
3. **底部吸底条**：左「本次将消耗约 N 次模型调用」，右主按钮 `开始生成选题`

```
Design the first step of a topic generation wizard in a Chinese desktop admin tool,
240px sidebar. A horizontal 4-step stepper at top: 配置输入 (active) → 运行中 → 卡片裁决
→ 入库. Main form card with: a multi-select article picker for 竞品文章 (search field,
checkbox rows showing title, account, engagement numbers, selected chips above), a second
identical picker for 历史文章 marked optional, a select for 文章类型, a tag-style input for
对标账号, a textarea 选题方向 with character counter, a stepper for 本轮卡数 set to 10.
Amber hint when fewer than 3 competitors selected. Sticky bottom bar with a muted note
about model call cost and one primary button 开始生成选题.
```

---

## P13 · 选题工作台 · 运行中

**布局**：两栏——左 320px 节点进度（竖向步骤条），右 实时输出。

1. 左栏 8 个节点：`read_profile`、`deconstruct_audience`、`collect`、`deconstruct_viral`、`cluster_demand`、`generate`、`score`、`gate1`。每行：状态图标（待运行灰圈 / 运行中旋环 / 成功绿勾 / 失败红叉 / blocked 橙盾）+ 中文名 + 右侧耗时；失败的节点下方缩进显示错误文案与 `重试 2/3` 小字
2. 右栏：顶部状态横幅（运行中：靛蓝；失败：红；低置信：灰），下方为流式追加的输出块——需求簇摘要、逐篇骨架拆解结果、生成进度「第 6 / 10 张」
3. 右上角操作：`取消运行`（运行中可见）

```
Design a running-state pipeline screen in a Chinese desktop admin tool, 240px sidebar.
Left 320px vertical stepper with eight nodes labeled read_profile, deconstruct_audience,
collect, deconstruct_viral, cluster_demand, generate, score, gate1; each row shows a
status icon (pending gray ring, running spinner, success green check, failed red cross,
blocked orange shield), a duration on the right; one failed node shows an indented error
line with 重试 2/3. Right area: a colored status banner at top and below it a streaming
output log with mixed blocks — a cluster summary, per-article skeleton results, and a
progress line 第 6 / 10 张. A subtle 取消运行 button top-right.
```

---

## P14 · 选题工作台 · 卡片裁决

**这是全系统信息最密的一屏。** 目标是让用户 10 秒能判一张卡。

**布局**：
- 顶部工具条：`已裁决 3 / 10` 进度条 + `批量采纳全部未裁决`（次要按钮）+ `导出本轮结果`
- 主体：**三列卡片网格**（1400px 内每列约 440px），卡片高度自适应，同排等高
- 每张卡自上而下：
  1. 卡头：序号 `#03` + 类型 Chip + 状态点（candidate 灰 / blocked 橙）
  2. **一句话主张**（16px 加粗，最多 3 行）
  3. **三个标题方向**：三行，行首钩子小标（冲突 / 利益 / 好奇），行尾一个细小复制图标
  4. **差异化角度**：小标题 + 两行对照文字（别人怎么讲 / 我怎么讲），浅灰底块
  5. 痛点引用：引文样式（左侧 2px 竖线 + 灰色小字 + 编号）
  6. 对标引用：Chip，带快照图标，点击进 P18
  7. **四维分**：四条 6px 横向条（名称 + 分值），右下角总分大字（如 3.8，颜色随门槛：达标绿 / 未达标红）
  8. **风险说明**：每条一行，前缀徽标区分——`模型说的`（灰蓝）、`系统判的`（橙）
  9. 卡底操作：`采纳`（绿描边）+ `驳回`（红文字）+ 右下角「已生成 0 篇」
- **blocked 卡**：整卡加 12% 橙灰遮罩，卡底操作只剩「查看拦截原因」，不可采纳

**驳回弹层**：小居中卡片——标题「驳回这张卡」、理由多行输入（≥10 字，实时计数）、一行灰字「驳回理由不会展示在列表里，但会让下一轮生成避开它」、按钮 `取消 / 确认驳回`。

```
Design the review step of a topic generation wizard in a Chinese desktop admin tool,
240px sidebar. Top toolbar: a progress line 已裁决 3 / 10 with a thin progress bar, a
secondary button 批量采纳全部未裁决, an export button. Main area: a 3-column grid of
topic cards. Each card: header with #03 and a type chip and a status dot; a bold 16px
claim line; three stacked title-direction rows each prefixed by a small tag 冲突/利益/好奇
and a copy icon; a pale gray block 差异化角度 with two compared lines 别人怎么讲 and
我怎么讲; a quoted pain line with an ID; a reference chip with a snapshot icon; a four-row
score strip of thin bars with a large total score at bottom-right colored green when
passing; a risk list where each item carries a small badge 模型说的 (slate) or 系统判的
(orange); footer buttons 采纳 (outlined green) and 驳回 (red text). One card is dimmed with
an orange overlay and shows a single 查看拦截原因 button.
```

---

## P15 · 写稿工作台 · 输入

**布局**：同 P12 的步骤条 + 表单卡，步骤条 4 步：`选择选题 → 配置 → 运行中 → 双稿裁决`（本页高亮第 2 步）。

表单：

| 输入项 | 控件 | 说明 |
|---|---|---|
| 选题 | 卡片式选择器（点开弹「备选选题库」选择层，显示主张 + 类型 + 已生成 N 篇） | 必选，选中后回填主张预览 |
| 目标时长 | 分段控件 60 / 90 / 120 / 180 / 240 + `自定义`数字 | 必填；选完下方显示「预计字数 ≈ 312 字」 |
| structure_type | 8 个可点选卡片 + 首张「模型随机」（带一行小字「由模型按主张与时长选，并给出理由」） | 必选 |
| 参考文章（同化） | 弹层多选：**默认展示全部历史文章 + 全部备选文章**，未发布行带琥珀色 `未发布` 标 | 选填，建议 2–5 篇 |
| 参考文章（异化） | 弹层多选：竞品文章 | 选填，建议 0–3 篇 |
| 补充口径 | 单行文本 ≤100 字 | 选填 |

**关键提示**（页面内必须写清，否则用户不知道两个参考区为何分开）：两个参考区各带一行说明——同化区「保持你的语言风格，避免重复自己讲过的论点」；异化区「借爆款骨架，避开它们已占的角度」。

```
Design the configuration step of a script writing wizard in a Chinese desktop admin tool,
240px sidebar. A 4-step stepper 选择选题 (done) → 配置 (active) → 运行中 → 双稿裁决.
Form card: a topic selector card showing the claim and type with an 更改 link; a segmented
duration control 60/90/120/180/240 plus 自定义 with a computed line 预计字数 ≈ 312 字;
a grid of nine selectable structure cards, the first one labeled 模型随机 with a small
caption; two separate reference pickers, one labeled 参考文章（同化） explaining style
consistency with an amber 未发布 badge on some rows, another labeled 参考文章（异化）
explaining competitor skeleton borrowing; a single-line 补充口径 input. Sticky bottom bar
with one primary button 开始写稿.
```

---

## P16 · 写稿工作台 · 运行中

**布局**：左 300px 竖向 6 节点（`claim` / `structure` / `colloquial` / `timing` / `compliance` / `package`），右 双栏预演区（左右各一块空白稿位，随节点推进逐段填充：先出骨架段落标题，再填正文）。

**特殊态：claim 二选一**——节点失败时，右栏整体被一块居中面板覆盖：

```
模型给出了两个并列主张，请选一个继续
[ 主张 A：……（14px 加粗） ]  [ 主张 B：…… ]
说明：不做选择无法继续；选定后将从 structure 节点续跑，已完成的节点不会重跑。
```

**特殊态：timing 未达标**——右栏顶部红条「偏离目标 +31%，将退回重写（第 1 / 2 次）」。
**特殊态：compliance 命中**——横幅橙色，列出命中项，每项带 `模型说的 / 系统判的` 徽标。

```
Design the running state of a script writing wizard in a Chinese desktop admin tool,
240px sidebar. Left 300px vertical stepper with six nodes claim, structure, colloquial,
timing, compliance, package with status icons and durations. Right area: two side-by-side
empty document frames labeled 稿 A and 稿 B that fill progressively with section headings
then paragraphs. Also show an overlay variant for a decision block titled 模型给出了两个
并列主张，请选一个继续 containing two large selectable claim options and a small
explanatory line, plus two banner variants: a red banner showing a timing deviation and
an orange banner listing compliance hits with small badges.
```

---

## P17 · 写稿工作台 · A/B 裁决

**布局**：顶部固定「共用主张」条 → 主体左右等宽双栏 → 栏底右下角成对按钮 → 底部吸底条。

1. 顶部主张条：小标「本轮共用主张」+ 加粗句子（两篇同源，必须显眼，否则用户会误以为两篇是不同主题）
2. 每栏顶部：只有 `稿 A` / `稿 B` + structure_type Chip，**不放采纳按钮**（采纳统一放栏底右下，避免阅读时误触）
3. 六段正文：每段前有段标签（钩子 / 共鸣 / 主张 / 论证 / 金句 / 行动）+ 该段预计秒数（灰色小字）
4. 指标条（两栏对齐同一行）：字数 / 预估时长（达标绿、未达标红）/ 单句超标率 / 书面词 / 复用率——**两篇差异超过阈值的项高亮**
5. **栏底右下角固定 `驳回`（红描边）+ `采纳`（绿实心）一对按钮**，两栏都各有一对、位置严格对称；同一行左端是「本轮未通过项」摘要（灰字），按钮永远在右端
6. 底部吸底条：右侧 `导出提词卡`（仅在至少采纳一篇后可用），左侧灰字提示「已采纳一篇，可直接导出；两篇都不采纳则整轮失败」

**状态**：**两栏各自独立采纳/驳回，互不锁定**（2026-12-15 主理人拍板：两篇都可以采纳，覆盖原「单栏采纳后另一栏置灰『本轮已锁定』」规则）；两栏都未操作时导出按钮禁用；blocked 的稿在该栏里整栏降透明度且采纳按钮禁用（只有驳回可用）。

```
Design the comparison step of a script writing wizard in a Chinese desktop admin tool,
240px sidebar. A pinned top strip labeled 本轮共用主张 with one bold claim sentence.
Below two equal columns 稿 A and 稿 B, each header holds only the draft label and a
structure-type chip — no action button in the header. Each column shows six labeled
paragraph blocks each with a small gray duration estimate, then an aligned metrics row of
five items with green/red status colors where values differing between columns are
highlighted, and finally one bottom row per column where a muted failure-summary line sits
on the left and a pair of buttons sits flush at the far right: 驳回 (red outline) then 采纳
(green filled). Buttons in the two columns must be perfectly aligned on the same baseline.
A sticky bottom bar shows a disabled-until-adopted 导出提词卡 button at its right and a muted
hint on the left. Dense reading layout, generous line height for the document text only.
```

---

## P18 · 快照页

**这是"证据链"的可视化落点。不做逐句对比。**

**布局**：顶部工具条 + **单栏只读正文**（最大宽度 860px，不做左右对比双栏）。

1. 工具条：左面包屑 `S-011 → 参考文章 → 快照` + 灰字 `快照生成于 2026-12-10 16:40 · 存于 Run#R18`；右侧按钮组只有两个：`查看原文 ↗`（外链，新 tab 打开原平台原文页）、`返回稿件`
2. 单栏正文：只读、极浅灰底（`#FAFAFA`）、左上角固定黄条 `这是快照，不随原文变化`，正文按段落正常排版
3. 底部一行说明：原文被修改或删除都不影响这条快照；本轮写稿与复算只读快照；要看最新内容点右上「查看原文」

**不出现**：原文对比双栏、逐句 diff、新增/删除高亮、变更幅度 `改动 12 / 48 句`、原文已删除空态（这些由外链替代）。

```
Design a snapshot page in a Chinese desktop admin tool, 240px sidebar. Top toolbar: a
breadcrumb S-011 → 参考文章 → 快照 with a muted timestamp line, and exactly two buttons on
the right 查看原文 ↗ (external link, opens the original post in a new tab) and 返回稿件.
Below it a single centered read-only text pane, max width 860px, very pale gray background,
with a pinned amber strip at its top reading 这是快照，不随原文变化 and normal paragraph
typography. One muted footnote under the pane. Do not include a side-by-side comparison
pane, a sentence-level diff, added/removed highlighting, or a change-amount counter.
```

---

## P19 · 提词卡

**目的**：打印出来放在手机或提词器旁边照着念。**必须针对打印优化**。

**布局**：单栏，最大宽度 820px 居中；页头左侧标题 + 右侧 `导出 Markdown` / `打印` / `复制全文`。打印时隐藏侧导航、按钮与阴影。

1. 头部信息条：稿件标题 / S 编号 v3 / 预估时长 1 分 58 秒 / 字数 312 / 语速 260 字每分
2. 主表（六段一行，每行一段）：

| 段落 | 首句提示 | 预计秒数 | 累计时间 | 换气点 | 强调词 |
|---|---|---|---|---|---|

   - 首句提示用 14px 加粗；预计秒数右对齐等宽数字；换气点显示为 `▾` 符号位置；强调词用浅黄底标记
3. 页脚风险提示（仅高敏感类型或人工放行稿件出现）：橙底小条 `本稿含人工放行/高风险内容，发布前请人工核对事实与合规`

```
Design a print-friendly teleprompter card page in a Chinese desktop admin tool, single
column 820px centered, no sidebar visible in the print variant. Header line with script
title, S code and version, estimated duration, word count, speaking rate. Main table with
columns 段落, 首句提示, 预计秒数, 累计时间, 换气点, 强调词 — six rows, first-column
section labels, bold first-line prompts, right-aligned tabular seconds, small ▾ marks in
the breathing column, light yellow highlight on emphasis words. Top-right buttons 导出
Markdown 打印 复制全文. A conditional amber footer strip about manual review.
```

---

## P20 · 运行记录

**布局**：表格页 + 右侧详情抽屉。

**表格列**：Run ID（`#R12`）｜类型（选题 / 写稿）｜状态徽标（success / partial / blocked / failed）｜发起时间｜耗时｜节点进度（8 或 6 个 6px 小方块，按状态着色）｜token｜操作（查看节点 / 复用快照重跑）。

**详情抽屉（480px）**：
1. 头部：Run ID、类型、状态、耗时、token
2. 节点列表：序号 + 节点名 + 状态 + 耗时 + 重试次数 + 错误码
3. **产物区**：状态为 success 时显示入口链接；partial / blocked / failed 时显示一行灰字 `未采纳产物不对外展示`，不给任何正文入口（对应 PRD 的"用户不可查看但系统记录"）
4. 底部：`复用输入快照重跑`（主按钮）

```
Design a run-history page in a Chinese desktop admin tool, 240px sidebar. A table with
columns Run ID, 类型, 状态 badge (success/partial/blocked/failed in green/amber/orange/red),
发起时间, 耗时, 节点进度 (a row of tiny 6px squares colored by node status), token,
操作 with 查看节点 and 复用快照重跑. Also show a 480px right drawer with a header summary,
a node list with status, duration, retry count and error code, a muted line stating that
unadopted outputs are not displayed, and one primary button 复用输入快照重跑.
```

---

## P21 · 设置

**先回答"和 P02 是不是重复"**：原来重复的是「个人规则」——它和 P02 的「禁用词与价值观底线」是同一批内容口径。处理结论：**个人规则并入 P02，不再单独成页**；本页只保留系统级三件事，因此两页不重复、也不需要再合并成一页。

**布局**：左侧导航下的二级 tab 页（3 个 tab）：`账号与安全` / `运行记录` / `用户管理（仅 admin 可见）`。页头下方一行浅灰提示「禁用词、价值观底线等内容口径统一放在账号档案，本页不再重复」。

- **账号与安全**：当前用户名 + 角色、修改密码（旧 / 新 / 确认）、最近登录时间与设备；一行灰字「首次登录已强制改密，初始密码不再可用，也不在任何页面出现」
- **运行记录**：一行摘要 + `进入` 链接跳 P20（不在本页重复第二张运行表）
- **用户管理**（仅 admin 可见）：用户表格（用户名 / 角色 / 最近登录）+「新建用户」；底部灰字「一个用户对应一个账号档案，不设档案切换」

```
Design a settings page with a secondary tab bar in a Chinese desktop admin tool, 240px
sidebar. Exactly three tabs: 账号与安全 / 运行记录 / 用户管理. Under the tab bar a pale gray
note line explaining that content rules such as banned words live in 账号档案 instead. Show
the first tab: current account with role, a three-field password change row, last-login line
and one muted footnote. Also show a compact 用户管理 table with columns 用户名, 角色, 最近登录
and a 新建用户 button plus a footnote. Do not include a 个人规则 tab or a banned-words input.
```

---

## 附录 A · 每屏通用验收（生成后逐条核对）

1. 左侧导航与顶部**静态账号标识**（账号名 + 用户名，无下拉、无新建档案）是否在（除登录页）；
2. 页头是否有标题 + 主操作按钮，且主操作只有一个（不出现两个实心主按钮）；
3. 表格页是否有工具栏与页脚（分页 + 总数）；所有「类型筛选」是否都用**下拉框**（不得再出现类型 Chip 组或分段控件）；
4. 状态徽标是否按语义色使用（采纳绿 / 驳回红 / blocked 橙 / 低置信灰 / 未发布琥珀）；
5. 数字是否右对齐并使用等宽数字；
6. 是否出现了插画、渐变、营销文案（出现即删）。

## 附录 B · 关键页面专项验收

| 页面 | 专项检查 |
|---|---|
| P14 卡片裁决 | 一张卡在 1440 宽三列布局下不出现横向滚动；风险徽标 `模型说的` 与 `系统判的` 视觉可区分；blocked 卡不可采纳 |
| P17 A/B 裁决 | 两栏指标严格同行对齐；`采纳` 与 `驳回` 只出现在各栏**右下角**且两栏在同一基线上（栏顶不得有采纳按钮）；共用主张条固定不随滚动消失 |
| P18 快照页 | 只有单栏只读正文 + 固定"这是快照"黄条；右侧只有 `查看原文 ↗` 与 `返回稿件` 两个按钮；**不得出现对比双栏、逐句 diff、变更幅度计数** |
| P19 提词卡 | 打印预览下侧导航与按钮消失，表格不跨页断行 |
| P20 运行记录 | 未采纳产物的抽屉里没有任何正文入口 |
| P00 工作台 ⚠️ | 三张待办卡数字为 0 时正确退化，不显示空壳 |
| P02 账号档案 | 不出现「档案名」字段、不出现档案切换器、不出现档案版本历史；「个人合规规则」区块必须在本页 |
| P04 历史文章列表 | 工具栏只有 类型下拉 / 搜索 / 排序 三项；无状态筛选、无日期筛选、无版本数列 |
| P05 历史文章详情 | 左栏只有 标题 + 正文 两个可填项，正文无段标签；右栏分类/字数/时长是键值对；模型分析区明确标 `模型分析` 且不可编辑；全页无版本号 |
| P07 竞品文章详情 | 四层拆解为只读模型结果，不得渲染成四个可填文本域 |
| P09 备选选题详情 | 基本信息 8 个单值 + 四维明细 + 风险说明全部齐备，缺一项即不合格 |
| P21 设置 | 只有 3 个 tab；不得出现 `个人规则` tab 或禁用词输入框 |

## 附录 C · 组件词汇对照（写 Prompt 时统一用词）

| 中文 | Prompt 用词 |
|---|---|
| 状态徽标 | status badge |
| 标签 Chip | tag chip |
| 分段控件 | segmented control |
| 步骤条 | stepper |
| 节点进度方块 | node status squares |
| 侧滑抽屉 | slide-out drawer |
| 吸底操作条 | sticky bottom action bar |
| 空态 | empty state |
| 卡片网格 | card grid |
| 弹出层 / 弹窗 | centered modal dialog |
| 快照卡片 | snapshot card |
| 键值对行 | key-value row |
| 只读分析卡 | read-only analysis card |
| 达标 / 超标 | passing / exceeding |

## 附录 D · 本轮修订记录（V3.0-UX-01 → V3.0-UX-02）

| 屏 | 原设计 | 改为 | 原因 |
|---|---|---|---|
| P02 | 有档案名、有档案版本历史、个人规则在设置 | 一账号一档案，无档案名、无版本历史；个人规则并入本页「个人合规规则」 | 一个账号只有一个档案，档案名与版本都无意义 |
| P03 | 卡片式列表、右侧抽屉新建 | 列表撑满主区整块区域、新建改居中弹层 | 抽屉占宽度且新建是低频动作 |
| P04 | 类型 Chip 组 + 状态筛选 + 日期筛选 + 版本数列 | 类型下拉；去掉状态与日期筛选、去掉版本数列 | 历史文章一律已发布；无版本管理 |
| P05 | 正文分六段带段标签；右栏版本选择器 | 只有标题 + 正文；右栏键值对；六格模型分析只读区 | 拆解是模型产物，不该让用户手填；无版本 |
| P06 | 类型 Chip 组 + 拆解完整度分段控件 | 类型下拉；完整度只作列内徽标 | 统一用下拉，减少筛选控件 |
| P07 | 四层拆解是可填文本域 | 四层拆解改为只读模型分析 + 重新分析 | 同上 |
| P09 | 四维分只在横条，基本信息不全 | 新增全量基本信息键值区（8 单值 + 2 跨列） | 详情页要把选题信息一次给全 |
| P08 | 类型 Chip 组筛选 | 类型改下拉框（含「全部类型」） | 与附录 A「类型筛选一律下拉」口径对齐（V3.0-UX-02 补） |
| P11 | 正文分六段带标签 | 只有标题 + 正文；新增只读模型分析区 | 同上 |
| P17 | 采纳在栏顶，驳回在栏底左 | 采纳与驳回都收到各栏右下角 | 避免阅读时误触、两栏对称 |
| P18 | 双栏 + 逐句 diff + 变更幅度 | 单栏只读快照 + 原文外链 | 对比价值低、实现成本高 |
| P21 | 4 tab（含个人规则） | 3 tab；个人规则并入 P02 | 与 P02 内容口径重复 |
| 全局 | 侧栏顶部档案切换器 | 静态账号标识（账号名 + 用户名） | 一账号一档案后切换失效 |
| 全局 | 多档案（矩阵号）能力 | **V3.0 只做单档案，多档案移二期**：不提供新建档案、切换、跨档案对比；`user` 与 `profile` 按 1:1 处理 | 当前账号只有一个 IP，多档案先不铺开 |
