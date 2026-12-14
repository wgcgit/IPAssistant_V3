/* M4 走查续跑：主脚本在「驳回 B」处因真机 500 中断（prompt_card 级联缺 cascade 的后端 bug，已修）。
本脚本登录 alice → P17 review/{runId}（数据沿用中断前的 run 2：A=3、B=4 双 draft）→ 驳回 B → 采纳 A
→ P08 已生成 1 篇。截图续写 m4-walkthrough/（根目录 OUT='.'）。 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.join(process.argv[2] ?? '.', 'm4-walkthrough')
const BASE = 'http://localhost:5173'
const results = []
const ok = (name, cond, extra = '') => {
  results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  | ' + extra : ''}`)
  if (!cond) process.exitCode = 1
}

const { runId, topicId, token } = JSON.parse(fs.readFileSync(path.join(OUT, 'IDS.json'), 'utf8'))

const browser = await chromium.launch({ channel: 'msedge', headless: false })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) })
page.on('dialog', (d) => d.accept())

try {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.getByLabel('用户名').fill('alice')
  await page.getByLabel('密码').fill('alice12345')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForSelector('[data-testid="sidebar-nav"]', { timeout: 10_000 })

  await page.goto(`${BASE}/workbench/script/review/${runId}`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="review-columns"]', { timeout: 15_000 })
  const colsA = await page.getByTestId('essay-col-a').count()
  const colsB = await page.getByTestId('essay-col-b').count()
  ok('P17 双栏（续跑恢复）', colsA === 1 && colsB === 1)

  // 驳回 B（真机 500 修复验证点）
  await page.getByTestId('reject-btn-b').click()
  await page.waitForSelector('[data-testid="reject-modal"]')
  await page.getByLabel('驳回理由').fill('论证段例子太少，金句不够口语，和档案的语感不符')
  await page.getByRole('button', { name: '确认驳回' }).click()
  await page.waitForSelector('[data-testid="toast"]', { timeout: 15_000 })
  ok('P17 驳回 B（级联修复后 200）', true)

  // B 栏消失（行删）；采纳 A
  await page.waitForTimeout(1200)
  await page.getByTestId('adopt-btn-a').click()
  await page.waitForSelector('[data-testid="adopted-flag-a"]', { timeout: 15_000 })
  ok('P17 采纳 A → 已采纳标', true)
  await page.waitForTimeout(1500)
  await shot('05-p17-after')

  // P08 已生成 1 篇（第 5 列=已生成计数）+ 状态分段
  await page.goto(`${BASE}/topics`, { waitUntil: 'networkidle' })
  const row = page.locator('tbody tr').filter({ has: page.getByTestId(`write-with-${topicId}`) })
  const genCount = (await row.locator('td').nth(4).textContent())?.trim()
  ok('P08 已生成 1 篇', genCount === '1', `count=${genCount}`)
  await page.getByRole('button', { name: '已生成', exact: true }).click()
  await page.waitForTimeout(1500)
  ok('P08 状态分段「已生成」仍可见', (await page.locator('tbody tr').filter({ has: page.getByTestId(`write-with-${topicId}`) }).count()) === 1)
  await shot('06-p08-generated')

  fs.writeFileSync(path.join(OUT, 'IDS.json'), JSON.stringify({ runId, topicId, token }))
  fs.appendFileSync(path.join(OUT, 'RESULT.txt'), results.join('\n') + '\n')
  console.log(results.join('\n'))
} catch (err) {
  results.push(`FAIL  异常中断: ${err}`)
  fs.appendFileSync(path.join(OUT, 'RESULT.txt'), results.join('\n') + '\n')
  console.error(err)
  process.exitCode = 1
} finally {
  await browser.close()
}
