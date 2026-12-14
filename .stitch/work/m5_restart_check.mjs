/* M5 重启持久检查：uvicorn 重启后 已发布稿件 v2/发布态持久、历史并入仍在、运行记录仍在。
前置：m5_walkthrough.mjs 已跑完（读 m5-walkthrough/IDS.json），uvicorn 已重启完毕。
运行：node .stitch/work/m5_restart_check.mjs .
*/
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.join(process.argv[2] ?? '.', 'm5-walkthrough')
const BASE = 'http://localhost:5173'
const results = []
const ok = (name, cond, extra = '') => {
  results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  | ' + extra : ''}`)
  if (!cond) process.exitCode = 1
}

const { runId, articleId, token } = JSON.parse(fs.readFileSync(path.join(OUT, 'IDS.json'), 'utf8'))

// API 侧：稿件状态/版本/发布时间持久；运行持久；两口径在列
const art = await (await fetch(`http://localhost:8000/api/articles/${articleId}`, { headers: { Authorization: `Bearer ${token}` } })).json()
ok('API 稿件持久', !!art.id, art.id ? `status=${art.status}` : '无')
ok('API 发布态持久', art.status === 'published')
ok('API 当前版本=v2', art.version?.version_no === 2, `version_no=${art.version?.version_no}`)
ok('API published_at 非空', !!art.published_at, String(art.published_at))
const gen = await (await fetch('http://localhost:8000/api/articles?origin=generated', { headers: { Authorization: `Bearer ${token}` } })).json()
ok('API generated 列表含已发布稿', gen.items.some((i) => i.id === articleId && i.status === 'published'), `total=${gen.total}`)
const hist = await (await fetch('http://localhost:8000/api/articles?origin=history', { headers: { Authorization: `Bearer ${token}` } })).json()
ok('API history 口径并入已发布稿', hist.items.some((i) => i.id === articleId), `total=${hist.total}`)
const run = await (await fetch(`http://localhost:8000/api/runs/${runId}`, { headers: { Authorization: `Bearer ${token}` } })).json()
ok('API 选题 Run 终态持久', ['success', 'partial'].includes(run.status), run.status)

const browser = await chromium.launch({ channel: 'msedge', headless: false })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) })
try {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.getByLabel('用户名').fill('alice')
  await page.getByLabel('密码').fill('alice12345')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForSelector('[data-testid="sidebar-nav"]', { timeout: 10_000 })

  await page.goto(`${BASE}/backup`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="backup-table"]', { timeout: 10_000 })
  await page.getByTestId(`status-${articleId}`).getByText('已发布').waitFor({ timeout: 10_000 })
  ok('UI P10 重启后已发布徽标仍在', true)
  ok('UI P10 版本列显示 v2', ((await page.locator(`[data-testid="backup-row-${articleId}"]`).textContent()) ?? '').includes('v2'))
  await shot('18-p10-restart')

  await page.goto(`${BASE}/runs`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="runs-table"]', { timeout: 10_000 })
  ok('UI P20 运行记录持久', (await page.locator('[data-testid="runs-table"] tbody tr').count()) >= 2)
  await shot('19-p20-restart')

  fs.writeFileSync(path.join(OUT, 'RESTART_RESULT.txt'), results.join('\n') + '\n')
  console.log(results.join('\n'))
} catch (err) {
  results.push(`FAIL  异常中断: ${err}`)
  fs.writeFileSync(path.join(OUT, 'RESTART_RESULT.txt'), results.join('\n') + '\n')
  console.error(err)
  process.exitCode = 1
} finally {
  await browser.close()
}
