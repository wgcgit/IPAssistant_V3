/* M4 重启持久检查：uvicorn 重启后 P17 裁决页仍显示「已采纳」、P16 运行记录仍在。
前置：m4_walkthrough.mjs 已跑完（读 m4-walkthrough/IDS.json）。
运行：node .stitch/work/m4_restart_check.mjs .（vite:5173 已起；uvicorn 已重启完毕后执行）。
*/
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

const { runId, token } = JSON.parse(fs.readFileSync(path.join(OUT, 'IDS.json'), 'utf8'))

// API 侧：run 终态与稿件仍在
const runResp = await fetch(`http://localhost:8000/api/runs/${runId}`, { headers: { Authorization: `Bearer ${token}` } })
const run = await runResp.json()
ok('API run 终态持久', ['success', 'partial', 'blocked'].includes(run.status), run.status)
const artsResp = await fetch(`http://localhost:8000/api/runs/${runId}/articles`, { headers: { Authorization: `Bearer ${token}` } })
const arts = await artsResp.json()
const adopted = arts.items.find((i) => i.status === 'adopted')
ok('API 已采纳稿件持久', !!adopted, adopted ? `${adopted.display_no} ${adopted.title}` : '无')
ok('API 驳回稿已删（items 不含被驳回篇）', arts.items.length === 1, `items=${arts.items.length}`)

const browser = await chromium.launch({ channel: 'msedge', headless: false })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) })
try {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.getByLabel('用户名').fill('alice')
  await page.getByLabel('密码').fill('alice12345')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForSelector('[data-testid="sidebar-nav"]', { timeout: 10_000 })

  await page.goto(`${BASE}/workbench/script/review/${runId}`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="review-columns"]', { timeout: 15_000 })
  ok('UI P17 重启后已采纳标仍在', (await page.getByTestId('adopted-flag-a').count()) === 1)
  await shot('07-p17-restart')
  fs.writeFileSync(path.join(OUT, 'RESULT.txt'), results.join('\n') + '\n')
  console.log(results.join('\n'))
} catch (err) {
  results.push(`FAIL  异常中断: ${err}`)
  fs.writeFileSync(path.join(OUT, 'RESULT.txt'), results.join('\n') + '\n')
  console.error(err)
  process.exitCode = 1
} finally {
  await browser.close()
}
