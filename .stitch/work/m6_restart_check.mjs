/* M6 重启持久检查：uvicorn 重启后 P00 计数持久（candidate 卡/低置信 run）、carol 用户与停用态持久。
前置：m6_walkthrough.mjs 已跑完（读 m6-walkthrough/IDS.json），uvicorn 已重启完毕，alice 密码已改为 alice54321x。
运行：node .stitch/work/m6_restart_check.mjs .
*/
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.join(process.argv[2] ?? '.', 'm6-walkthrough')
const BASE = 'http://localhost:5173'
const results = []
const ok = (name, cond, extra = '') => {
  results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  | ' + extra : ''}`)
  if (!cond) process.exitCode = 1
}

// API：alice 新密码登录（改密持久 + 会话撤销链路）→ summary 计数非 0
const login = await fetch('http://localhost:8000/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'alice', password: 'alice54321x' }),
})
const token = (await login.json()).token ?? ''
ok('API alice 新密码可登录（改密持久）', !!token)
const summary = await (await fetch('http://localhost:8000/api/summary', { headers: { Authorization: `Bearer ${token}` } })).json()
ok('API summary 重启后计数持久', summary.pending_topic_cards > 0 && summary.corpus.competitor === 3, `cards=${summary.pending_topic_cards} comp=${summary.corpus.competitor}`)

// carol 停用态持久：停用用户登录被拒
const carolLogin = await fetch('http://localhost:8000/api/auth/login', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'carol', password: 'Passw0rd123' }),
})
ok('API 停用用户 carol 登录被拒', carolLogin.status !== 200, `status=${carolLogin.status}`)

const browser = await chromium.launch({ channel: 'msedge', headless: false })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) })
try {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.getByLabel('用户名').fill('alice')
  await page.getByLabel('密码').fill('alice54321x')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForSelector('[data-testid="summary-strip"]', { timeout: 15_000 })
  ok('UI P00 重启后待裁决卡计数仍在', !((await page.getByTestId('todo-topics').textContent()) ?? '').includes('暂无'))
  await shot('07-p00-restart')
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
