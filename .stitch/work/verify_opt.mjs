/* 三项验收优化真机验证：①P12 避让开关（默认开/可关/不出现历史多选）②P15 标签改名 ③侧栏常驻。
只验 UI 渲染与交互，不跑真 LLM。结果打印+截图 verify-opt/。
运行：node .stitch/work/verify_opt.mjs .（需登录账号：用 API 现场注册一个） */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.join(process.argv[2] ?? '.', 'verify-opt')
fs.mkdirSync(OUT, { recursive: true })
const BASE = 'http://localhost:5173'
const API = 'http://localhost:8000'
const results = []
const ok = (name, cond, extra = '') => {
  results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  | ' + extra : ''}`)
  if (!cond) process.exitCode = 1
}

// 现场注册验收账号（库里可能有当天的，失败则登录）
let token = null
const reg = await fetch(`${API}/api/auth/register`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'optuser', password: 'OptUser123' }),
})
token = reg.body?.token
if (!token) {
  const login = await fetch(`${API}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'optuser', password: 'OptUser123' }),
  })
  token = (await login.json()).token
}
ok('账号可用', !!token)

const browser = await chromium.launch({ channel: 'msedge', headless: false })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) })
try {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.getByLabel('用户名').fill('optuser')
  await page.getByLabel('密码').fill('OptUser123')
  await page.getByRole('button', { name: '登录' }).click()
  await page.waitForSelector('[data-testid="summary-strip"]', { timeout: 15_000 })

  // ① P12 避让开关
  await page.goto(`${BASE}/workbench/topic`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="avoid-toggle"]', { timeout: 10_000 })
  const toggle = page.getByTestId('avoid-toggle').getByRole('checkbox')
  ok('P12 避让开关默认开', await toggle.isChecked())
  ok('P12 不再出现历史多选列表', (await page.getByTestId('hist-list').count()) === 0)
  ok('P12 步骤条改名避让设置', ((await page.getByTestId('topic-steps').textContent()) ?? '').includes('避让设置'))
  ok('P12 开启文案', ((await page.getByTestId('avoid-toggle').textContent()) ?? '').includes('推荐开启'))
  await toggle.uncheck()
  ok('P12 关闭后提示可能重复', ((await page.getByTestId('avoid-toggle').textContent()) ?? '').includes('可能生成与已发内容相近'))
  await shot('01-p12-toggle-off')
  await toggle.check()

  // ② P15 标签改名
  await page.goto(`${BASE}/workbench/script`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1500)
  const body15 = await page.locator('body').textContent()
  ok('P15 卡片名=历史文稿参考', (body15 ?? '').includes('历史文稿参考'))
  ok('P15 卡片名=竞品文稿参考', (body15 ?? '').includes('竞品文稿参考'))
  ok('P15 旧名「同化参考」已消失', !(body15 ?? '').includes('同化参考') && !(body15 ?? '').includes('异化参考'))
  await shot('02-p15-labels')

  // ③ 侧栏常驻：主区滚动后 aside 仍贴视口顶部
  const asideBox0 = await page.locator('aside').first().boundingBox()
  await page.locator('main, [class*="flex-1"]').first().hover()
  await page.mouse.wheel(0, 1200)
  await page.waitForTimeout(600)
  const asideBox1 = await page.locator('aside').first().boundingBox()
  const scrollY = await page.evaluate(() => window.scrollY)
  ok('P15… 页面可滚动（前置）', (scrollY ?? 0) > 200, `scrollY=${scrollY}`)
  ok('③ 侧栏常驻（滚动后 aside 仍在视口顶部）', asideBox0 && asideBox1 && Math.abs(asideBox1.y - asideBox0.y) < 2 && asideBox1.y <= 1, `y0=${asideBox0?.y} y1=${asideBox1?.y}`)
  await shot('03-sidebar-sticky')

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
