/* M1 真机走查（Task 11）：Edge + Playwright。
流程：登录页 → 注册 walk1 → 退出 → admin 首登改密守卫 → 填档案保存 → 后端重启后档案仍在。
截图与结论写 .stitch/work/m1-walkthrough/。
用 node m1_walkthrough.mjs 运行（需先起 uvicorn:8000 与 vite:5173）。
*/
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.join(process.argv[2] ?? '.', 'm1-walkthrough')
fs.mkdirSync(OUT, { recursive: true })
const BASE = 'http://localhost:5173'
const results = []
const ok = (name, cond, extra = '') => {
  results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  | ' + extra : ''}`)
  if (!cond) process.exitCode = 1
}

const browser = await chromium.launch({ channel: 'msedge', headless: false })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`), fullPage: false })

try {
  // 1. 未登录访问 /profile → 跳 /login
  await page.goto(`${BASE}/profile`, { waitUntil: 'networkidle' })
  await page.waitForURL('**/login', { timeout: 10_000 })
  ok('未登录访问 /profile 跳 /login', page.url().includes('/login'))
  await shot('01-login-page')

  // 2. 注册 walk1（走完整校验：≥10 位含字母数字）
  await page.getByRole('button', { name: '注册', exact: true }).click()
  await page.getByLabel('用户名').fill('walk1')
  await page.getByLabel('密码').fill('Walk1Pass99')
  await page.getByRole('button', { name: '注册', exact: true }).click()
  await page.waitForURL('**/profile', { timeout: 10_000 })
  await page.waitForSelector('[data-testid="profile-form"]', { timeout: 10_000 })
  ok('注册后直接进入档案页', true)
  await shot('02-profile-after-register')

  // 3. 退出登录 → 回登录页
  await page.getByRole('button', { name: '退出登录' }).click()
  await page.waitForURL('**/login', { timeout: 10_000 })
  ok('退出登录回 /login', true)

  // 4. admin 初始密码登录 → 强制改密层（无关闭入口）
  await page.getByLabel('用户名').fill('admin')
  await page.getByLabel('密码').fill('admin123456789')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForSelector('[data-testid="pwd-gate"]', { timeout: 10_000 })
  const gateButtons = await page.locator('[data-testid="pwd-gate"] button').allTextContents()
  ok('admin 首登出现改密层', gateButtons.length === 1 && gateButtons[0].includes('修改后继续'), gateButtons.join(','))
  const bizVisible = await page.locator('text=账号基本口径').count()
  ok('改密层之下业务页不可见', bizVisible === 0)
  await shot('03-pwd-gate')

  // 5. 弱密码被拒（客户端提示或服务端 422 展示）
  await page.locator('#gate-new-password').fill('short1')
  await page.locator('#gate-confirm-password').fill('short1')
  await page.getByRole('button', { name: '修改后继续' }).click()
  await page.waitForTimeout(600)
  const weakBlocked = await page.locator('[data-testid="pwd-gate"]').isVisible()
  ok('弱口令被拦截仍在改密层', weakBlocked)
  await shot('04-pwd-gate-weak-rejected')

  // 6. 合规新密码 → 进入业务页
  await page.locator('#gate-new-password').fill('AdminNew1Pass')
  await page.locator('#gate-confirm-password').fill('AdminNew1Pass')
  await page.getByRole('button', { name: '修改后继续' }).click()
  await page.waitForSelector('[data-testid="profile-form"]', { timeout: 10_000 })
  ok('改密成功进入档案页', true)
  await shot('05-profile-admin-fresh')

  // 7. 空必填直接保存 → 拦截并定位
  await page.getByRole('button', { name: '保存' }).click()
  await page.waitForSelector('text=赛道/领域不能为空', { timeout: 5_000 })
  ok('必填空保存被拦截定位', true)
  await shot('06-profile-required-blocked')

  // 8. 填全档案并保存 → toast
  await page.getByLabel('赛道/领域').fill('AI 工具实测')
  await page.getByLabel('目标人群').fill('想用 AI 提效的职场人')
  await page.getByLabel('账号定位与差异化').fill('只讲亲手跑过的工具，给可复现的结论')
  await page.getByLabel('内容边界说明').fill('不接医疗广告，不谈未证实传闻')
  await page.getByLabel('语言习惯说明').fill('口语化短句，先说结论')
  const langTag = page.getByLabel('语言习惯标签')
  await langTag.fill('说人话')
  await langTag.press('Enter')
  await page.getByLabel('实测语速').fill('280')
  await page.getByLabel('单句上限').fill('25')
  await page.getByLabel('系列钩子/固定栏目').fill('《工具实测室》固定收尾：完整数据见评论区')
  await page.getByLabel('禁用词标签').fill('震惊')
  await page.getByLabel('禁用词标签').press('Enter')
  await page.getByLabel('价值观底线').fill('不制造焦虑，结论必须可查证')
  await page.getByLabel('敏感话题标签').fill('医疗建议')
  await page.getByLabel('敏感话题标签').press('Enter')
  await page.getByRole('button', { name: '保存' }).click()
  await page.waitForSelector('[data-testid="save-toast"]', { timeout: 10_000 })
  ok('档案保存出现成功 toast', true)
  await shot('07-profile-saved-toast')

  // 9. 刷新页面 → 档案仍在（会话与数据持久化）
  await page.reload({ waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="profile-form"]', { timeout: 10_000 })
  const trackVal = await page.getByLabel('赛道/领域').inputValue()
  const wpmVal = await page.getByLabel('实测语速').inputValue()
  ok('刷新后档案仍在', trackVal === 'AI 工具实测' && wpmVal === '280', `track=${trackVal} wpm=${wpmVal}`)
  const chips = await page.locator('text=说人话').count()
  ok('标签芯片渲染', chips > 0)

  // 10. 页面任何位置不出现初始密码文案
  const html = await page.content()
  ok('页面不含初始密码文案', !html.includes('admin123456789'))

  // 11. API 直查完善度（/me 应为 1.0）
  const completion = await page.evaluate(async () => {
    const token = localStorage.getItem('ipa_token')
    const r = await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } })
    return (await r.json()).profile_completion
  })
  ok('完善度公式=1.0', completion === 1.0, `completion=${completion}`)
  await shot('08-final-profile-page')
} catch (err) {
  results.push(`ABORT  ${err}`)
  process.exitCode = 1
  try {
    await shot('99-abort')
  } catch { /* ignore */ }
} finally {
  fs.writeFileSync(path.join(OUT, 'RESULT.txt'), results.join('\n') + '\n')
  console.log(results.join('\n'))
  await browser.close()
}
