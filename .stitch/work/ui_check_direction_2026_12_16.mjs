/* 2026-12-16 主理人「选题方向上限改为 1000 字」真机验收（Playwright）。
 * 查：① 输入框 maxlength=1000 ② 计数器显示 /1000 ③ 输 250 字不被截断 ④ 贴 1200 字被截到 ≤1000
 * 运行：node .stitch/work/ui_check_direction_2026_12_16.mjs <TOKEN> [BASE] [OUT] */
import { chromium } from 'file:///D:/Software/ClaudeCodeProject/WorkTools/node_modules/playwright/index.mjs'
import fs from 'node:fs'
import path from 'node:path'

const TOKEN = process.argv[2]
if (!TOKEN) {
  console.error('用法：node ui_check_direction_2026_12_16.mjs <TOKEN> [BASE] [OUT]')
  process.exit(2)
}
const BASE = process.argv[3] || 'http://localhost:5173'
const OUT = path.join(process.argv[4] || '.', 'ui-check-direction-1216')
fs.mkdirSync(OUT, { recursive: true })
const results = []
const ok = (name, cond, extra = '') => {
  results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  | ' + extra : ''}`)
  if (!cond) process.exitCode = 1
}

const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
await ctx.addInitScript((t) => {
  window.localStorage.setItem('ipa_token', t)
}, TOKEN)
const page = await ctx.newPage()

await page.goto(`${BASE}/workbench/topic`, { waitUntil: 'networkidle' })
await page.waitForSelector('[data-testid="comp-list"]', { timeout: 20000 })

const box = page.locator('#topic-direction')
const maxLength = await box.getAttribute('maxlength')
ok('方向输入框 maxlength=1000', maxLength === '1000', String(maxLength))

const count = page.locator('[data-testid="direction-count"]')
ok('计数器显示 /1000', (await count.innerText()).includes('/1000'), await count.innerText())

// 输 250 字（旧的 200 上限会在这里被截断）
await box.click()
await box.fill('话'.repeat(250))
await page.waitForTimeout(300)
const v250 = await box.inputValue()
ok('输 250 字不被截断', v250.length === 250, `长度=${v250.length}`)
ok('计数器同步为 250/1000', (await count.innerText()).includes('250/1000'), await count.innerText())

// 贴 1200 字 → 浏览器 maxlength 截到 ≤1000
await box.fill('')
await page.evaluate(() => {
  const el = document.querySelector('#topic-direction')
  el.focus()
})
await box.fill('话'.repeat(1200))
await page.waitForTimeout(300)
const v1200 = await box.inputValue()
ok('贴 1200 字被截到 ≤1000', v1200.length <= 1000, `长度=${v1200.length}`)
ok('计数器同步为截断后的长度', (await count.innerText()).includes(`/${v1200.length}`), await count.innerText())

await page.screenshot({ path: path.join(OUT, 'direction-1000.png') })

await browser.close()
const out = results.join('\n')
fs.writeFileSync(path.join(OUT, 'result.txt'), out, 'utf8')
console.log(out)
console.log(`\n截图目录：${OUT}`)
