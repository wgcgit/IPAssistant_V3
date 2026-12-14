/* 真机验证：P06 竞品列表「归档状态下拉（全部/活跃中/已归档）+ 归档行可恢复」。
 * 账号用 zhanghang（名下有 5 篇竞品），token 从 .stitch/work/tok.txt 读。
 * 运行：node .stitch/work/verify_archive.mjs . */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.join(process.argv[2] ?? '.', 'verify-archive')
fs.mkdirSync(OUT, { recursive: true })
const BASE = 'http://localhost:5173'
const API = 'http://127.0.0.1:8000'
const token = fs.readFileSync('.stitch/work/tok.txt', 'utf-8').trim()
const results = []
const ok = (name, cond, extra = '') => {
  results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  | ' + extra : ''}`)
  if (!cond) process.exitCode = 1
}

const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }

// 先归档第 6 篇（竞品1），测完恢复
const list = await (await fetch(`${API}/api/articles?origin=competitor&status_filter=all`, { headers: H })).json()
ok('竞品列表可读', list.total === 5, `total=${list.total}`)
const target = list.items[0]
await fetch(`${API}/api/articles/${target.id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ status: 'archived' }) })

const browser = await chromium.launch({ channel: 'msedge', headless: false })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await page.addInitScript((t) => window.localStorage.setItem('ipa_token', t), token)
const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) })

try {
  await page.goto(`${BASE}/competitor`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="competitor-table"]', { timeout: 15000 })

  // ① 默认「全部」：5 篇都在，归档行带标 + 恢复按钮
  const rowsAll = await page.locator('tbody tr').count()
  ok('默认全部显示 5 行', rowsAll === 5, `rows=${rowsAll}`)
  const badge = await page.locator('[data-testid="archived-badge"]').count()
  ok('归档行带「已归档」标', badge === 1, `badge=${badge}`)
  const restoreBtn = await page.locator('[data-testid="restore-btn"]').count()
  ok('归档行有「恢复」按钮', restoreBtn === 1, `restore=${restoreBtn}`)
  await shot('01-all')

  // ② 切「已归档」：只 1 行
  await page.selectOption('[data-testid="archive-filter"]', 'archived')
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 1, null, { timeout: 10000 })
  ok('已归档筛选只剩 1 行', (await page.locator('tbody tr').count()) === 1)
  await shot('02-archived')

  // ③ 切「活跃中」：4 行（归档的不在）
  await page.selectOption('[data-testid="archive-filter"]', 'active')
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 4, null, { timeout: 10000 })
  ok('活跃中筛选为 4 行', (await page.locator('tbody tr').count()) === 4)
  await shot('03-active')

  // ④ 恢复：切回已归档点「恢复」→ 归档行消失
  await page.selectOption('[data-testid="archive-filter"]', 'archived')
  await page.waitForSelector('[data-testid="restore-btn"]', { timeout: 10000 })
  await page.click('[data-testid="restore-btn"]')
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 0, null, { timeout: 10000 })
  ok('恢复后已归档列表为空', (await page.locator('tbody tr').count()) === 0)
  await shot('04-restored')

  // ⑤ 恢复后「活跃中」回到 5 行
  await page.selectOption('[data-testid="archive-filter"]', 'active')
  await page.waitForFunction(() => document.querySelectorAll('tbody tr').length === 5, null, { timeout: 10000 })
  ok('恢复后活跃中为 5 行', (await page.locator('tbody tr').count()) === 5)
  await shot('05-active-after-restore')
} catch (e) {
  results.push(`FAIL  异常：${e.message}`)
  process.exitCode = 1
} finally {
  await browser.close()
  // 兜底：确保没有残留归档
  const after = await (await fetch(`${API}/api/articles?origin=competitor&status_filter=all`, { headers: H })).json()
  const arch = after.items.filter((i) => i.status === 'archived')
  if (arch.length) {
    await fetch(`${API}/api/articles/${arch[0].id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ status: 'active' }) })
    results.push(`NOTE  兜底恢复 ${arch.length} 篇归档`)
  }
  console.log(results.join('\n'))
}
