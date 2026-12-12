# 断点存档 · IPAssistant_V3 Stitch 出图任务（2026-12-12 18:20 左右暂停）

> ✅ **本任务已完结**（2026-12-12）：23 屏全部生成并通过语义验收，产物在 .stitch/designs/。本文保留作管线记录。当前开发断点见 RESUME-dev.md。

用户断网暂停，回来后按「恢复步骤」一节继续。所有路径相对 `d:/Software/ClaudeCodeProject/IPAssistant_V3/.stitch/work/`。

## 目标与已拍板的决定

- 任务：参考 `IPAssistant_V3.0_线框.html` + `IPAssistant_V3.0_页面详细描述_Stitch.md`（V3.0-UX-02），在 Stitch 上生成全部 22 屏（全局基调壳 + P00–P21），对应 Stitch 项目 **IPAssistant_V3**。
- 用户已拍板（AskUserQuestion 选「新建同名项目生成」）：网页建的 IPAssistant_V3（**DESIGN_V2** 型）API 只读，无法自动生成 → 改在 **API 可写的同名新项目**里生成全部屏幕。

## 关键资源（都已存在）

| 项 | 值 |
|---|---|
| 生成目标项目 | `projects/1829072604663856110`（title=IPAssistant_V3，PROJECT_DESIGN 型）← project-id.txt |
| 设计系统 | `assets/5daadafe63a44e57862591b05bea93bd`（ScriptDesk Admin）← ds-id.txt |
| 原网页项目（只读） | `projects/8405559204180499899`（DESIGN_V2）；已用 upload_design_md 放入设计说明节点 `node_10516840878159912853`，别删 |
| 22 条 Prompt | screens.json（shell + P00–P21，逐字取自文档） |
| API 助手 | stitch_api.py（`call <tool> <args.json> <out.json>` / `rest <path> <out>`；DNS 补丁钉死 64.233.189.133） |
| 批量生成器 | run_batch.py（3 路并发、断点安全：gen-Pxx.json 存在且无错即跳过；已修 sys.path 问题） |
| 下载器 | download_designs.py（从 gen-*.json 提取 htmlCode/screenshot 下载地址，解 base64 落到 ../designs/） |

## 当前进度（暂停时点）

- ✅ 基调壳屏已生成成功（gen-shell-result.json，含设计系统创建）
- ⚠️ P00–P21 一张都还没生成——首次批量启动因 `python -I` 的 sys.path 问题秒挂（已修复），**尚未重跑**
- ⬜ 下载、验收（附录 A/B）、汇报、记忆更新 全部未做

## 恢复步骤（联网后照此执行）

1. 先测出口：`curl -sS --max-time 15 --resolve stitch.googleapis.com:443:64.233.189.133 "https://stitch.googleapis.com/" -w "%{http_code}"`
   - 不通则按记忆 stitch-mcp-setup：换 IP——`.132` 会周期性挂，`.133` 也可能轮换；改 stitch_api.py / download_designs.py 顶部 `IP` 常量再测。
2. 重跑批量（幂等）：`cd work && python -I -u run_batch.py --workers 3`（后台跑，21 屏约 15–35 分钟；若有 ERROR/EXC 再重跑一次即可，成功的会自动跳过）
3. 下载：`python -I download_designs.py` → ../designs/ 下 22 组 html+png
4. 验收：Read 逐屏看 PNG + 对照文档附录 A（通用 6 条）/ B（P14/P17/P18/P19/P20/P00/P02/P04/P05/P07/P09/P21 专项）；特别注意：
   - P18 不得出现 diff/对比双栏；P21 不得出现「个人规则」tab；P02 不得出现「档案名/版本历史」；P05/P07 拆解必须只读模型分析；P17 采纳/驳回只在各栏右下角
   - **已知矛盾待向用户指出**：P08 文档正文与线框都用「类型 Chip」，但附录 A 第 3 条要求所有类型筛选必须下拉框——出图按文档正文（Chip）执行，汇报时点出让主理人定夺
5. 汇报（含生成/失败清单、设计系统 ID、两个同名项目的说明）；更新记忆 stitch-design-v2-api-limits.md（若还没写）

## 账号级事实（已验证）

- key/账号/生成能力正常（曾在一临时 PROJECT_DESIGN 项目成功生成并自动建 DS，该项目已删）
- DESIGN_V2 项目对 MCP/REST v1 的 generate/create_design_system 一律 Precondition failed；可用的只有 upload_design_md、update_project、screens:batchCreate（schema 未知、结果不可见，勿再盲试）
- MCP 本会话连不上（stitch 服务器 CONNECT_TIMEOUT），全程走 REST/MCP 端点直连（stitch_api.py）
- 每次生成响应自带 outputComponents（screen 名、htmlCode/screenshot 下载地址、DS），下载端点返回 JSON 包 base64 `dataString`
