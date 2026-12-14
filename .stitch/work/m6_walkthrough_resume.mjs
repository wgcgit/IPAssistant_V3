/* M6 走查续跑：主脚本在 P21 改密段中断（新密码 label 双命中，已修），此前预置/P00/裁决页跳转已全 PASS。
   本脚本从 P21 改密续起（alice 密码仍为 alice12345），覆盖：改密 422 冒烟+成功、运行记录 tab、
   admin 首登强制改密（验收 14）、用户管理新建/停用。结果写 RESULT2.txt。
运行：node .stitch/work/m6_walkthrough_resume.mjs . */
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

const browser = await chromium.launch({ channel: 'msedge', headless: false })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) })
page.on('dialog', (d) => d.accept())

try {
  // alice 登录（旧密码未变）
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.getByLabel('用户名').fill('alice')
  await page.getByLabel('密码').fill('alice12345')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForSelector('[data-testid="summary-strip"]', { timeout: 15_000 })

  // ---------- P21：改密（422 冒烟一次再成功） ----------
  await page.goto(`${BASE}/settings`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="settings-tabs"]')
  await page.getByLabel('旧密码').fill('wrong-password')
  await page.getByLabel('新密码', { exact: true }).fill('alice54321x')
  await page.getByLabel('确认新密码').fill('alice54321x')
  await page.getByTestId('change-pwd-btn').click()
  await page.getByTestId('pwd-error').waitFor({ timeout: 10_000 })
  ok('P21 改密旧密码错 → 422 文案透传（后端无 401 分支）', ((await page.getByTestId('pwd-error').textContent()) ?? '').includes('旧密码不正确'))
  await page.getByLabel('旧密码').fill('alice12345')
  await page.getByTestId('change-pwd-btn').click()
  await page.getByTestId('toast').waitFor({ timeout: 10_000 })
  ok('P21 改密成功 toast', ((await page.getByTestId('toast').textContent()) ?? '').includes('其它会话已下线'))
  await shot('04-p21-account')
  await page.getByTestId('tab-runs').click()
  await page.waitForSelector('[data-testid="go-runs-link"]', { timeout: 10_000 })
  ok('P21 运行记录摘要+进入', ((await page.getByTestId('runs-tab').textContent()) ?? '').includes('轮运行'))

  // ---------- admin 首登强制改密（验收 14 冒烟）+ 用户管理 ----------
  await page.getByTestId('account-block').getByRole('button', { name: '退出登录' }).click()
  await page.waitForSelector('form', { timeout: 10_000 })
  await page.getByLabel('用户名').fill('admin')
  await page.getByLabel('密码').fill('admin123456789')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForSelector('[data-testid="pwd-gate"]', { timeout: 15_000 })
  ok('admin 首登强制改密层（验收 14）', true)
  await shot('05-admin-pwd-gate')
  const gate = page.getByTestId('pwd-gate')
  await gate.getByLabel('新密码', { exact: true }).fill('AdminChanged123')
  await gate.getByLabel('确认新密码').fill('AdminChanged123')
  await gate.getByRole('button', { name: '修改后继续' }).click()
  await page.waitForSelector('[data-testid="summary-strip"]', { timeout: 15_000 })
  ok('改密后进入工作台', page.url().includes('/workbench'))

  await page.goto(`${BASE}/settings`, { waitUntil: 'networkidle' })
  await page.getByTestId('tab-users').click()
  await page.waitForSelector('[data-testid="users-table"]', { timeout: 10_000 })
  ok('P21 admin 见用户管理 tab 与表格', (await page.locator('[data-testid="users-table"] tbody tr').count()) >= 3)
  await page.getByTestId('create-user-btn').click()
  await page.getByLabel('用户名').fill('carol')
  await page.getByLabel('初始密码').fill('Passw0rd123')
  await page.getByTestId('confirm-create-user').click()
  await page.getByText('carol').waitFor({ timeout: 10_000 })
  ok('admin 新建用户 carol', true)
  const carolRow = page.locator('[data-testid="users-table"] tbody tr').filter({ hasText: 'carol' })
  await carolRow.getByRole('button', { name: '停用' }).click()
  await page.waitForTimeout(800)
  ok('admin 停用 carol → 状态徽标变停用', ((await carolRow.textContent()) ?? '').includes('停用'))
  await shot('06-p21-users')

  fs.writeFileSync(path.join(OUT, 'RESULT2.txt'), results.join('\n') + '\n')
  console.log(results.join('\n'))
} catch (err) {
  results.push(`FAIL  异常中断: ${err}`)
  fs.writeFileSync(path.join(OUT, 'RESULT2.txt'), results.join('\n') + '\n')
  console.error(err)
  process.exitCode = 1
} finally {
  await browser.close()
}
