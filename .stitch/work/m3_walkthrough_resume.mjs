/* M3 真机走查·续跑（第一轮 generate 因网关 60s 读超时失败，超时已调 300s）。
 * 前置：admin 改密/档案/类型/历史+竞品拆解已完成（见 m3-walkthrough/RESULT.txt 前 8 行 PASS）。
 * 本段：P12 启动新一轮 → P13 观察节点 → P14 采纳 2 驳回 1 → P08/P09 → P05/P07 → 截图。
 * 运行：node m3_walkthrough_resume.mjs .
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.join(process.argv[2] ?? '.', 'm3-walkthrough')
const BASE = 'http://localhost:5173'
const results = []
const ok = (name, cond, extra = '') => {
  results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  | ' + extra : ''}`)
  if (!cond) process.exitCode = 1
}

const browser = await chromium.launch({ channel: 'msedge', headless: false })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) })
page.on('dialog', (d) => d.accept())

async function waitForRunFinish(timeoutMs = 900_000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (await page.getByTestId('card-grid').count()) return 'review'
    if (await page.getByTestId('banner-failed').count()) return 'failed'
    await page.waitForTimeout(3000)
  }
  return 'timeout'
}

try {
  // 改后密码直登
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.getByLabel('用户名').fill('admin')
  await page.getByLabel('密码').fill('M3walk1Pass99')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForSelector('[data-testid="profile-form"]', { timeout: 10_000 })
  ok('改后密码直登成功', true)

  // P12：1 竞品 + 1 历史，卡数 8
  await page.getByRole('link', { name: '选题工作台' }).click()
  await page.waitForSelector('[data-testid="comp-list"]', { timeout: 10_000 })
  await page.getByLabel(/竞品 为什么你做的/).click()
  await page.getByLabel(/历史 AI 工具五分钟落地法/).click()
  await page.getByLabel('选题方向（选填）').fill('AI 工具的周报提效场景')
  const minus = page.getByRole('button', { name: '减少卡数' })
  for (let i = 0; i < 2; i++) await minus.click()
  ok('P12 表单就绪（1 竞品→琥珀提示）', (await page.getByTestId('comp-warn').count()) > 0)
  await shot('05-p12-input')
  await page.getByTestId('start-run').click()
  await page.waitForURL('**/workbench/topic/run/*', { timeout: 15_000 })
  ok('启动跳 P13 运行页', true)

  await page.waitForSelector('[data-testid="node-column"]', { timeout: 10_000 })
  await page.waitForTimeout(25_000)
  await shot('06-p13-running')
  const finish = await waitForRunFinish(900_000)
  ok('Run 跑完进入裁决页', finish === 'review', `finish=${finish}`)
  if (finish !== 'review') {
    await shot('07-p13-failed-or-timeout')
    throw new Error('Run 未成功进入裁决页：' + finish)
  }

  // P14 裁决：采纳 2、驳回 1
  await page.waitForSelector('[data-testid="card-grid"]', { timeout: 10_000 })
  await shot('08-p14-cards')
  const cardCount = await page.locator('[data-testid="card-grid"] > div').count()
  ok('落库卡渲染', cardCount >= 6, `cards=${cardCount}`)
  const adoptBtns = page.getByRole('button', { name: '采纳', exact: true })
  await adoptBtns.nth(0).click()
  await page.waitForTimeout(800)
  await adoptBtns.nth(0).click()
  await page.waitForTimeout(800)
  ok('采纳 2 张', true)
  await page.getByRole('button', { name: '驳回' }).first().click()
  await page.getByLabel('驳回理由').fill('这条主张和我历史里讲过的五分钟落地法太接近，没有新意')
  await shot('09-p14-reject-modal')
  await page.getByRole('button', { name: '确认驳回' }).click()
  await page.waitForTimeout(800)
  const progressText = await page.getByTestId('adjudication-progress').textContent()
  ok('裁决进度更新', /已裁决 \d+\/\d+/.test(progressText ?? ''), progressText ?? '')
  await shot('10-p14-after-adjudication')

  // P08 备选库 2 条
  await page.getByRole('link', { name: '备选选题' }).click()
  await page.waitForSelector('[data-testid="topics-table"]', { timeout: 10_000 })
  const libRows = await page.locator('[data-testid="topics-table"] tbody tr').count()
  ok('P08 出现 2 条已采纳选题', libRows === 2, `rows=${libRows}`)
  await shot('11-p08-library')

  // P09 详情
  await page.locator('[data-testid="topics-table"] tbody tr').first().getByRole('link', { name: '查看' }).click()
  await page.waitForSelector('[data-testid="topic-claim"]', { timeout: 10_000 })
  ok('P09 主张渲染', (await page.getByTestId('topic-claim').textContent() ?? '').length > 5)
  ok('P09 已生成空态', (await page.getByTestId('generated-empty').count()) > 0)
  await shot('12-p09-detail')

  // P05 历史被引用列表
  await page.getByRole('link', { name: '历史文章' }).click()
  await page.waitForSelector('[data-testid="history-table"]', { timeout: 10_000 })
  await page.locator('[data-testid="history-table"] tbody tr').first().getByRole('link').first().click()
  await page.waitForURL('**/history/*', { timeout: 10_000 })
  ok('P05 被引用列表出现 Run 引用', (await page.getByTestId('usage-list').count()) > 0)
  await shot('13-p05-usage')

  // P07 竞品引用记录
  await page.getByRole('link', { name: '竞品文章' }).click()
  await page.waitForSelector('[data-testid="competitor-table"]', { timeout: 10_000 })
  await page.locator('[data-testid="competitor-table"] tbody tr').first().getByRole('link').first().click()
  await page.waitForURL('**/competitor/*', { timeout: 10_000 })
  ok('P07 引用记录出现 Run 引用', (await page.getByTestId('usage-list').count()) > 0)
  await shot('14-p07-usage')

  ok('全程无初始密码文案', !(await page.content()).includes('admin123456789'))
} catch (err) {
  results.push(`ABORT  ${err}`)
  process.exitCode = 1
  try {
    await shot('99-abort-resume')
  } catch { /* ignore */ }
} finally {
  fs.appendFileSync(path.join(OUT, 'RESULT.txt'), '--- resume ---\n' + results.join('\n') + '\n')
  console.log(results.join('\n'))
  await browser.close()
}
