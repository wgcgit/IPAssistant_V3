/* M3 真机走查·收尾（第三轮已过核心链路：Run→P14 采纳2驳回1→P08→P09）。
 * 本段补：P05/P07 被引用列表真数据 + 全程无初始密码文案。
 * 运行：node m3_walkthrough_finish.mjs .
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
  await page.getByLabel('用户名').fill('admin')
  await page.getByLabel('密码').fill('M3walk1Pass99')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForSelector('[data-testid="profile-form"]', { timeout: 10_000 })
  ok('改后密码直登成功', true)

  // P05 历史被引用列表
  await page.getByRole('link', { name: '历史文章' }).click()
  await page.waitForSelector('[data-testid="history-table"]', { timeout: 10_000 })
  await page.locator('[data-testid="history-table"] tbody tr').first().getByRole('button', { name: '查看' }).click()
  await page.waitForURL('**/history/*', { timeout: 10_000 })
  try {
    await page.waitForSelector('[data-testid="usage-list"]', { timeout: 8_000 })
  } catch { /* 空态也是合法终态，交给下面的断言判 */ }
  const usageP05 = await page.getByTestId('usage-list').count()
  const usageTextP05 = usageP05 > 0 ? await page.getByTestId('usage-list').textContent() : ''
  ok('P05 被引用列表出现 Run 引用', usageP05 > 0 && (usageTextP05 ?? '').includes('Run#'), usageTextP05 ?? '')
  await shot('13-p05-usage')

  // P07 竞品引用记录
  await page.getByRole('link', { name: '竞品文章' }).click()
  await page.waitForSelector('[data-testid="competitor-table"]', { timeout: 10_000 })
  await page.locator('[data-testid="competitor-table"] tbody tr').first().getByRole('button', { name: '查看' }).click()
  await page.waitForURL('**/competitor/*', { timeout: 10_000 })
  try {
    await page.waitForSelector('[data-testid="usage-list"]', { timeout: 8_000 })
  } catch { /* 同上 */ }
  const usageP07 = await page.getByTestId('usage-list').count()
  const usageTextP07 = usageP07 > 0 ? await page.getByTestId('usage-list').textContent() : ''
  ok('P07 引用记录出现 Run 引用', usageP07 > 0 && (usageTextP07 ?? '').includes('Run#'), usageTextP07 ?? '')
  await shot('14-p07-usage')

  ok('全程无初始密码文案', !(await page.content()).includes('admin123456789'))
} catch (err) {
  results.push(`ABORT  ${err}`)
  process.exitCode = 1
  try {
    await shot('97-finish-abort')
  } catch { /* ignore */ }
} finally {
  fs.appendFileSync(path.join(OUT, 'RESULT.txt'), results.join('\n') + '\n')
  console.log(results.join('\n'))
  await browser.close()
}
