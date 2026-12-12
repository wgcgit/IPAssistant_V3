/* M2 重启验证：后端重启后，走查数据仍在、会话仍有效。 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.join(process.argv[2] ?? '.', 'm2-walkthrough')
const BASE = 'http://localhost:5173'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.on('dialog', (d) => d.accept())

await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
await page.getByLabel('用户名').fill('m2walk1')
await page.getByLabel('密码').fill('M2walk1Pass99')
await page.getByRole('button', { name: '登录', exact: true }).click()
await page.waitForURL('**/profile', { timeout: 10_000 })

await page.goto(`${BASE}/history`, { waitUntil: 'networkidle' })
await page.waitForSelector('[data-testid="history-table"]', { timeout: 10_000 })
const rows = await page.locator('[data-testid="history-table"] tbody tr').count()
const title = await page.locator('[data-testid="history-table"] tbody tr td').first().textContent()
await page.goto(`${BASE}/types`, { waitUntil: 'networkidle' })
const typeRows = await page.locator('[data-testid="types-table"] tbody tr').count()
await page.screenshot({ path: path.join(OUT, '10-after-restart.png') })

const lines = [
  `${rows === 1 ? 'PASS' : 'FAIL'}  重启后历史文章仍在 rows=${rows} title=${title}`,
  `${typeRows === 2 ? 'PASS' : 'FAIL'}  重启后类型标签仍在 rows=${typeRows}`,
]
fs.writeFileSync(path.join(OUT, 'RESTART.txt'), lines.join('\n') + '\n')
console.log(lines.join('\n'))
await browser.close()
process.exitCode = rows === 1 && typeRows === 2 ? 0 : 1
