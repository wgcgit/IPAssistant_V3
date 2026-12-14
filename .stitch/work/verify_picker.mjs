/* 真机验证：P12 选题工作台「投喂竞品」选择器新口径——
 *   ① 分页（每页 10 篇，服务端分页）② 对标账号下拉筛选 ③ 搜索框模糊查找
 *   ④ 多选进顶部标签行、× 取消后列表复选框同步变未选。
 * zhanghang 名下只有 5 篇竞品（不足一页），故临时造 8 篇跑分页，测完全部删除。
 * 运行：node .stitch/work/verify_picker.mjs [输出目录] */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.join(process.argv[2] ?? '.', 'verify-picker')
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

const TEMP_TITLES = []
const TEMP_IDS = []
const types = await (await fetch(`${API}/api/types?status=active`, { headers: H })).json()
const TYPE_ID = types[0]?.id
if (!TYPE_ID) throw new Error('没有可用类型标签，无法创建临时竞品')
for (const acc of ['验证账号A', '验证账号B']) {
  for (let i = 1; i <= 4; i += 1) {
    const title = `分页验证临时稿${acc.endsWith('A') ? 'A' : 'B'}${i}`
    TEMP_TITLES.push(title)
    const r = await fetch(`${API}/api/articles`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({
        origin: 'competitor',
        title,
        content: '临时验证用正文。'.repeat(6),
        account_name: acc,
        source_url: 'https://example.com/tmp',
        type_id: TYPE_ID,
      }),
    })
    if (r.status === 201 || r.status === 200) TEMP_IDS.push((await r.json()).id)
    else results.push(`FAIL  临时文章创建失败 ${r.status} ${await r.text()}`)
  }
}

const browser = await chromium.launch({ channel: 'msedge', headless: false })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
await page.addInitScript((t) => window.localStorage.setItem('ipa_token', t), token)
const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) })
const rows = () => page.locator('[data-testid="comp-list"] li').count()
const totalText = () => page.locator('[data-testid="comp-total"]').innerText()

try {
  await page.goto(`${BASE}/workbench/topic`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="comp-list"]', { timeout: 20000 })

  // ① 分页：首页 10 条、共 13 篇、2 页
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="comp-list"] li').length === 10, null, { timeout: 10000 })
  ok('① 首页 10 条', (await rows()) === 10, `rows=${await rows()}`)
  ok('① 总数 13 篇', (await totalText()).includes('13'), await totalText())
  ok('① 页码 1/2', (await page.locator('[data-testid="comp-page-info"]').innerText()).includes('第 1 / 2 页'))
  await shot('01-page1')

  // 翻到第 2 页：剩 3 条
  await page.click('[data-testid="comp-next"]')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="comp-list"] li').length === 3, null, { timeout: 10000 })
  ok('① 第二页 3 条', (await rows()) === 3, `rows=${await rows()}`)
  ok('① 页码 2/2', (await page.locator('[data-testid="comp-page-info"]').innerText()).includes('第 2 / 2 页'))
  ok('① 末页下一页禁用', await page.locator('[data-testid="comp-next"]').isDisabled())
  await shot('02-page2')

  // ② 对标账号下拉筛选
  await page.selectOption('[data-testid="comp-account-filter"]', '验证账号A')
  await page.waitForFunction(() => document.querySelector('[data-testid="comp-total"]')?.textContent?.includes('4'), null, { timeout: 10000 })
  ok('② 账号筛选后共 4 篇', (await totalText()).includes('4'), await totalText())
  const accNames = await page.locator('[data-testid="comp-list"] li span.block.text-xs').allInnerTexts()
  ok('② 列表全为该账号', accNames.every((t) => t.includes('验证账号A')), accNames.join(' | '))
  ok('② 口径回显同步', (await page.locator('[data-testid="account-echo"]').innerText()).includes('验证账号A'))
  await shot('03-account-filter')

  // ③ 搜索框模糊查找（先清掉账号筛选）
  await page.selectOption('[data-testid="comp-account-filter"]', '')
  await page.waitForFunction(() => document.querySelector('[data-testid="comp-total"]')?.textContent?.includes('13'), null, { timeout: 10000 })
  await page.fill('[data-testid="comp-search"]', '临时稿B')
  // 等到列表里每一条标题都含关键词（防抖 300ms + 查库）
  await page.waitForFunction(() => {
    const titles = [...document.querySelectorAll('[data-testid="comp-list"] li span.truncate')].map((e) => e.textContent ?? '')
    return titles.length > 0 && titles.every((t) => t.includes('临时稿B'))
  }, null, { timeout: 10000 })
  ok('③ 搜索命中 4 篇', (await totalText()).includes('4'), await totalText())
  const titles = await page.locator('[data-testid="comp-list"] li span.truncate').allInnerTexts()
  ok('③ 命中项都含关键词', titles.every((t) => t.includes('临时稿B')), titles.join(' | '))
  await shot('04-search')

  // ④ 多选 → 顶部标签；× 取消 → 复选框同步变未选
  await page.fill('[data-testid="comp-search"]', '')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="comp-list"] li').length === 10, null, { timeout: 10000 })
  const firstBox = page.locator('[data-testid="comp-list"] li input[type="checkbox"]').first()
  const secondBox = page.locator('[data-testid="comp-list"] li input[type="checkbox"]').nth(1)
  await firstBox.check()
  await secondBox.check()
  await page.waitForSelector('[data-testid="selected-tags"]', { timeout: 5000 })
  ok('④ 已选标签行出现', (await page.locator('[data-testid="selected-tags"] span[data-testid^="selected-tag-"]').count()) === 2)
  ok('④ 复选框已勾选', await firstBox.isChecked() && await secondBox.isChecked())
  await shot('05-selected-tags')

  const tagId = await page.locator('[data-testid="selected-tags"] span[data-testid^="selected-tag-"]').first().getAttribute('data-testid')
  const artId = tagId.replace('selected-tag-', '')
  await page.click(`[data-testid="remove-tag-${artId}"]`)
  await page.waitForFunction((id) => !document.querySelector(`[data-testid="selected-tag-${id}"]`), artId, { timeout: 5000 })
  ok('④ × 后标签消失', (await page.locator('[data-testid="selected-tags"] span[data-testid^="selected-tag-"]').count()) === 1)
  ok('④ × 后对应复选框变未选', !(await page.locator(`[data-testid="comp-check-${artId}"]`).isChecked()))
  await shot('06-after-remove')
} catch (e) {
  results.push(`FAIL  异常：${e.message}`)
  process.exitCode = 1
} finally {
  await browser.close()
  for (const id of TEMP_IDS) {
    await fetch(`${API}/api/articles/${id}`, { method: 'DELETE', headers: H })
  }
  results.push(`NOTE  已清理临时文章 ${TEMP_IDS.length} 篇`)
  const after = await (await fetch(`${API}/api/articles?origin=competitor&status_filter=all`, { headers: H })).json()
  results.push(`NOTE  清理后竞品库剩 ${after.total} 篇`)
  console.log(results.join('\n'))
}
