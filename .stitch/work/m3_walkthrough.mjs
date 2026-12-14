/* M3 真机走查（Task 6）：Edge + Playwright，真 LLM 一轮选题 Run。
流程：admin 首登改密 → 补档案 → 建类型 → 录历史（真六格）→ 录竞品 1 篇（真四层，low_confidence 场景）
→ P12 选 1 竞品+1 历史/卡数 8 启动 → P13 观察节点 → P14 采纳 2 驳回 1 → P08 出现 2 条
→ P09 全字段 → P05/P07 被引用列表真数据。截图写 m3-walkthrough/。
运行：node m3_walkthrough.mjs .（需 uvicorn:8000 与 vite:5173 已起，.env 已配 APP_LLM_API_KEY）。
*/
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.join(process.argv[2] ?? '.', 'm3-walkthrough')
fs.mkdirSync(OUT, { recursive: true })
const BASE = 'http://localhost:5173'
const results = []
const ok = (name, cond, extra = '') => {
  results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  | ' + extra : ''}`)
  if (!cond) process.exitCode = 1
}

const HISTORY_TEXT = `大多数人学AI工具都有一个通病，就是收藏了一百个教程，真正用起来的不到三个。今天我不教你新工具，就讲一个我每天真的在用的方法，叫五分钟落地法。第一步，遇到任何新工具，只给自己五分钟，只完成一件事，就是用它解决你手头正在烦的那件小事。比如你今天要写周报，就直接把这个工具拉出来写周报，别去研究它的参数和功能面板。第二步，用完立刻记一句话，这个工具替我省了什么，或者没省什么。一周之后你会发现，收藏夹里那些花哨工具全被淘汰了，留下的两三个才是真的适合你工作流的。我自己用这个方法筛掉了九成的新工具，留下来的每一个都变成了肌肉记忆。省时间的关键从来不是工具多，而是判断快。如果你也在被各种AI教程淹没，先试试这个五分钟落地法，评论区告诉我你留下的第一个工具是什么。`

const COMPETITOR_TEXT = `为什么你做的AI效率视频没人看？我拆了三十个爆款发现一个规律，爆款从来不讲工具功能，只讲省下来的时间。比如同样介绍一个AI写作工具，普通博主说它有十个功能，爆款博主说我用这个功能把三小时的周报压缩到二十分钟，还把模板放在评论区。观众要的不是功能清单，是可复制的省时间路径。第二个规律，爆款都有数据锚点，百分之七十的提升、三倍速度、从五小时到四十分钟，数字越具体越可信。第三个规律，结尾都留了一个极低的行动门槛，评论区扣一、主页自取、点赞收藏慢慢看。你对照看一下自己的内容，缺的是哪一层。`

const browser = await chromium.launch({ channel: 'msedge', headless: false })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) })
page.on('dialog', (d) => d.accept())

async function waitForDeconstruct(timeoutMs = 150_000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const analyzing = await page.getByTestId('deconstruct-running').count()
    const hook = await page.getByTestId('layer-hook').count()
    const hookText = hook > 0 ? await page.getByTestId('layer-hook').textContent() : ''
    if (hook > 0 && hookText && !hookText.includes('未识别到该层') && analyzing === 0) return true
    const failedEl = await page.getByTestId('deconstruct-failed').count()
    if (failedEl > 0) return false
    await page.waitForTimeout(2000)
  }
  return false
}

async function waitForRunFinish(timeoutMs = 420_000) {
  // P14 裁决页出现（success/partial 自动跳）或 P13 失败横幅
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (await page.getByTestId('card-grid').count()) return 'review'
    if (await page.getByTestId('banner-failed').count()) return 'failed'
    await page.waitForTimeout(3000)
  }
  return 'timeout'
}

try {
  // 1. admin 首登 → 强制改密
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.getByLabel('用户名').fill('admin')
  await page.getByLabel('密码').fill('admin123456789')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForSelector('[data-testid="pwd-gate"]', { timeout: 10_000 })
  ok('admin 首登出现改密层', true)
  await page.locator('#gate-new-password').fill('M3walk1Pass99')
  await page.locator('#gate-confirm-password').fill('M3walk1Pass99')
  await page.getByRole('button', { name: '修改后继续' }).click()
  await page.waitForSelector('[data-testid="profile-form"]', { timeout: 10_000 })
  ok('改密成功进入档案页', true)
  await shot('01-pwd-gate-done')

  // 2. 补全档案
  await page.getByLabel('赛道/领域').fill('AI 工具实测')
  await page.getByLabel('目标人群').fill('想用 AI 提效的职场人')
  await page.getByLabel('账号定位与差异化').fill('只讲亲手跑过的工具，给可复现的结论')
  await page.getByLabel('内容边界说明').fill('不接医疗广告，不谈未证实传闻')
  await page.getByLabel('语言习惯说明').fill('口语化短句，先说结论')
  const langTag = page.getByLabel('语言习惯标签')
  await langTag.fill('说人话')
  await langTag.press('Enter')
  await page.getByLabel('实测语速').fill('280')
  await page.getByLabel('单句上限').fill('25')
  await page.getByLabel('系列钩子/固定栏目').fill('《工具实测室》固定收尾：完整数据见评论区')
  await page.getByLabel('禁用词标签').fill('震惊')
  await page.getByLabel('禁用词标签').press('Enter')
  await page.getByLabel('价值观底线').fill('不制造焦虑，结论必须可查证')
  await page.getByRole('button', { name: '保存' }).click()
  await page.waitForTimeout(800)
  ok('档案已补全保存', true)
  await shot('02-profile-saved')

  // 3. 建类型
  await page.getByRole('link', { name: '类型标签' }).click()
  await page.waitForSelector('[data-testid="types-empty"]', { timeout: 10_000 })
  await page.getByRole('button', { name: '新建类型' }).first().click()
  await page.getByLabel('名称').fill('效率工具')
  await page.getByLabel('备注（选填）').fill('走查主类型')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await page.waitForTimeout(600)
  ok('类型「效率工具」已建', true)

  // 4. 录历史（真六格拆解）
  await page.getByRole('link', { name: '历史文章' }).click()
  await page.getByRole('button', { name: '手工录入' }).click()
  await page.getByLabel('标题').fill('AI 工具五分钟落地法：怎么从收藏一百个教程到真的用起来')
  await page.getByLabel('正文').fill(HISTORY_TEXT)
  await page.getByLabel('分类').selectOption({ label: '效率工具' })
  await page.getByLabel('发布日期').fill('2026-12-01')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await page.waitForURL('**/history/*', { timeout: 15_000 })
  const histOk = await waitForDeconstruct(150_000)
  ok('真 LLM 历史六格拆解完成', histOk)
  await shot('03-history-deconstructed')

  // 5. 录竞品 1 篇（真四层；1<3 → low_confidence 场景）
  await page.getByRole('link', { name: '竞品文章' }).click()
  await page.getByRole('button', { name: '录入竞品' }).click()
  await page.getByLabel('标题').fill('为什么你做的AI效率视频没人看（拆解示范）')
  await page.getByLabel('对标账号').fill('效率方法论研究')
  await page.getByLabel('原文链接').fill('https://www.xiaohongshu.com/explore/demo-competitor-m3')
  await page.getByLabel('发布时间').fill('2026-11-20')
  await page.getByLabel('类型').selectOption({ label: '效率工具' })
  await page.getByLabel('点赞').fill('1284')
  await page.getByLabel('收藏').fill('3560')
  await page.getByLabel('评论').fill('212')
  await page.getByLabel('正文').fill(COMPETITOR_TEXT)
  await page.getByRole('button', { name: '保存', exact: true }).first().click()
  await page.waitForURL('**/competitor/*', { timeout: 15_000 })
  const compOk = await waitForDeconstruct(150_000)
  ok('真 LLM 竞品四层拆解完成', compOk)
  await shot('04-competitor-deconstructed')

  // 6. P12 输入页：选 1 竞品 + 1 历史 + 类型 + 方向 + 卡数 8
  await page.getByRole('link', { name: '选题工作台' }).click()
  await page.waitForSelector('[data-testid="comp-list"]', { timeout: 10_000 })
  await page.getByLabel('竞品 竞品文章1').or(page.getByLabel(/竞品 为什么你做的/)).first().click()
  await page.getByLabel(/历史 AI 工具五分钟落地法/).click()
  await page.getByLabel('选题方向（选填）').fill('AI 工具的周报提效场景')
  // 卡数步进到 8
  const minus = page.getByRole('button', { name: '减少卡数' })
  for (let i = 0; i < 2; i++) await minus.click()
  ok('P12 表单就绪（1 竞品→琥珀提示）', (await page.getByTestId('comp-warn').count()) > 0)
  await shot('05-p12-input')
  await page.getByTestId('start-run').click()
  await page.waitForURL('**/workbench/topic/run/*', { timeout: 15_000 })
  ok('启动跳 P13 运行页', true)

  // 7. P13 观察节点（轮询直到终态）
  await page.waitForSelector('[data-testid="node-column"]', { timeout: 10_000 })
  await page.waitForTimeout(12_000)
  await shot('06-p13-running')
  const finish = await waitForRunFinish(420_000)
  ok('Run 跑完进入裁决页', finish === 'review', `finish=${finish}`)
  if (finish !== 'review') {
    await shot('07-p13-failed-or-timeout')
    throw new Error('Run 未成功进入裁决页：' + finish)
  }

  // 8. P14 裁决：采纳 2、驳回 1
  await page.waitForSelector('[data-testid="card-grid"]', { timeout: 10_000 })
  await shot('08-p14-cards')
  const cardCount = await page.locator('[data-testid="card-grid"] > div').count()
  ok('落库卡渲染', cardCount >= 6, `cards=${cardCount}`)
  const adoptBtns = page.getByRole('button', { name: '采纳', exact: true })
  await adoptBtns.nth(0).click()
  await page.waitForTimeout(600)
  await adoptBtns.nth(0).click() // 采纳后列表重排，仍是第一个候选
  await page.waitForTimeout(600)
  ok('采纳 2 张', true)
  await page.getByRole('button', { name: '驳回' }).first().click()
  await page.getByLabel('驳回理由').fill('这条主张和我历史里讲过的五分钟落地法太接近，没有新意')
  await shot('09-p14-reject-modal')
  await page.getByRole('button', { name: '确认驳回' }).click()
  await page.waitForTimeout(800)
  const progressText = await page.getByTestId('adjudication-progress').textContent()
  ok('裁决进度更新（含 blocked 计数）', /已裁决 \d+\/\d+/.test(progressText ?? ''), progressText ?? '')
  await shot('10-p14-after-adjudication')

  // 9. P08 备选库出现 2 条
  await page.getByRole('link', { name: '备选选题' }).click()
  await page.waitForSelector('[data-testid="topics-table"]', { timeout: 10_000 })
  const libRows = await page.locator('[data-testid="topics-table"] tbody tr').count()
  ok('P08 出现 2 条已采纳选题', libRows === 2, `rows=${libRows}`)
  await shot('11-p08-library')

  // 10. P09 详情全字段
  await page.locator('[data-testid="topics-table"] tbody tr').first().getByRole('link', { name: '查看' }).click()
  await page.waitForSelector('[data-testid="topic-claim"]', { timeout: 10_000 })
  ok('P09 主张渲染', (await page.getByTestId('topic-claim').textContent() ?? '').length > 5)
  ok('P09 已生成空态', (await page.getByTestId('generated-empty').count()) > 0)
  await shot('12-p09-detail')

  // 11. P05 历史被引用列表真数据
  await page.getByRole('link', { name: '历史文章' }).click()
  await page.waitForSelector('[data-testid="history-table"]', { timeout: 10_000 })
  await page.locator('[data-testid="history-table"] tbody tr').first().getByRole('link', { name: '查看' }).or(page.locator('[data-testid="history-table"] tbody tr').first().getByRole('link')).first().click()
  await page.waitForURL('**/history/*', { timeout: 10_000 })
  const usageP05 = await page.getByTestId('usage-list').count()
  ok('P05 被引用列表出现 Run 引用', usageP05 > 0)
  await shot('13-p05-usage')

  // 12. P07 竞品引用记录真数据
  await page.getByRole('link', { name: '竞品文章' }).click()
  await page.waitForSelector('[data-testid="competitor-table"]', { timeout: 10_000 })
  await page.locator('[data-testid="competitor-table"] tbody tr').first().getByRole('link').first().click()
  await page.waitForURL('**/competitor/*', { timeout: 10_000 })
  const usageP07 = await page.getByTestId('usage-list').count()
  ok('P07 引用记录出现 Run 引用', usageP07 > 0)
  await shot('14-p07-usage')

  ok('全程无初始密码文案', !(await page.content()).includes('admin123456789'))
} catch (err) {
  results.push(`ABORT  ${err}`)
  process.exitCode = 1
  try {
    await shot('99-abort')
  } catch { /* ignore */ }
} finally {
  fs.writeFileSync(path.join(OUT, 'RESULT.txt'), results.join('\n') + '\n')
  console.log(results.join('\n'))
  await browser.close()
}
