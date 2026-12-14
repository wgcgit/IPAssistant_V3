/* M3 重启持久检查：uvicorn 重启后——P08 选题仍在、P09 可开、P05 usage 仍在、
 * admin 仍是改后密码（无需再过 pwd-gate）。
 * 运行：node m3_restart_check.mjs .（需重启后的 uvicorn:8000 与 vite:5173）。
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

try {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  // 改后密码直登（不再出现改密层）
  await page.getByLabel('用户名').fill('admin')
  await page.getByLabel('密码').fill('M3walk1Pass99')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  const gate = await page
    .waitForSelector('[data-testid="pwd-gate"]', { timeout: 4_000 })
    .then(() => true)
    .catch(() => false)
  ok('改后密码直登成功（无强制改密层）', !gate)
  await page.waitForSelector('[data-testid="profile-form"]', { timeout: 10_000 })

  // P08 选题仍在
  await page.getByRole('link', { name: '备选选题' }).click()
  await page.waitForSelector('[data-testid="topics-table"]', { timeout: 10_000 })
  const rows = await page.locator('[data-testid="topics-table"] tbody tr').count()
  ok('重启后 P08 选题仍在（2 条）', rows === 2, `rows=${rows}`)
  await shot('20-restart-p08')

  // P09 可开
  await page.locator('[data-testid="topics-table"] tbody tr').first().getByRole('link', { name: '查看' }).click()
  await page.waitForSelector('[data-testid="topic-claim"]', { timeout: 10_000 })
  ok('重启后 P09 详情可开', true)

  // P05 usage 仍在
  await page.getByRole('link', { name: '历史文章' }).click()
  await page.waitForSelector('[data-testid="history-table"]', { timeout: 10_000 })
  await page.locator('[data-testid="history-table"] tbody tr').first().getByRole('button', { name: '查看' }).click()
  await page.waitForURL('**/history/*', { timeout: 10_000 })
  try {
    await page.waitForSelector('[data-testid="usage-list"]', { timeout: 8_000 })
  } catch { /* 空态交给断言 */ }
  const usage = await page.getByTestId('usage-list').count()
  ok('重启后 P05 被引用列表仍在', usage > 0)
  await shot('21-restart-p05-usage')
} catch (err) {
  results.push(`ABORT  ${err}`)
  process.exitCode = 1
  try {
    await shot('98-restart-abort')
  } catch { /* ignore */ }
} finally {
  fs.appendFileSync(path.join(OUT, 'RESULT.txt'), results.join('\n') + '\n')
  console.log(results.join('\n'))
  await browser.close()
}
