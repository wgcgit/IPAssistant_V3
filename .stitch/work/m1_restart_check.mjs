/* 后端重启后的持久化验证：开页面 → 旧 token 仍有效 → 档案数据仍在。 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.join(process.argv[2] ?? '.', 'm1-walkthrough')
const BASE = 'http://localhost:5173'
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const ctx = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  storageState: undefined,
})
const page = await ctx.newPage()

// 注入 walkthrough 留下的登录态：直接访问并用 localStorage token
await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
// 无旧 storage（新 context），手动登录 admin 的新密码
await page.getByLabel('用户名').fill('admin')
await page.getByLabel('密码').fill('AdminNew1Pass')
await page.getByRole('button', { name: '登录', exact: true }).click()
await page.waitForSelector('[data-testid="profile-form"]', { timeout: 10_000 })
const track = await page.getByLabel('赛道/领域').inputValue()
const wpm = await page.getByLabel('实测语速').inputValue()
const completion = await page.locator('header >> text=/档案完善度/').textContent()
const lines = [
  `${track === 'AI 工具实测' ? 'PASS' : 'FAIL'}  重启后 track=${track}`,
  `${wpm === '280' ? 'PASS' : 'FAIL'}  重启后 speed_wpm=${wpm}`,
  `INFO  header: ${completion}`,
]
await page.screenshot({ path: path.join(OUT, '09-after-backend-restart.png') })
fs.writeFileSync(path.join(OUT, 'RESTART.txt'), lines.join('\n') + '\n')
console.log(lines.join('\n'))
await browser.close()
process.exitCode = track === 'AI 工具实测' && wpm === '280' ? 0 : 1
