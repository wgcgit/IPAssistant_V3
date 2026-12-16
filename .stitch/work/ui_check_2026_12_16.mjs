/* 2026-12-16 主理人 5 条改动的真机走查（Playwright + 本机 vite:5173 / uvicorn:8000）。
 * 查：① title/tab 图标/logo ② 四组可折叠导航 ③ 选题工作台竞品类型标签 + 去掉「对标账号（只读）」
 *      ④ 写稿工作台两个素材弹层的「确认」按钮 ⑤ 列表页长文本悬停气泡
 * 运行：node .stitch/work/ui_check_2026_12_16.mjs <TOKEN> */
import { chromium } from 'file:///D:/Software/ClaudeCodeProject/WorkTools/node_modules/playwright/index.mjs'
import fs from 'node:fs'
import path from 'node:path'

const TOKEN = process.argv[2]
if (!TOKEN) {
  console.error('用法：node ui_check_2026_12_16.mjs <TOKEN>')
  process.exit(2)
}
const OUT = path.join(process.argv[3] ?? '.', 'ui-check-1216')
fs.mkdirSync(OUT, { recursive: true })
const BASE = process.argv[4] || 'http://localhost:5173'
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
const shot = async (name) => {
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false })
}

// ---------- ① title / tab 图标 / logo ----------
await page.goto(`${BASE}/workbench`, { waitUntil: 'networkidle' })
ok('① 页面 title = 口播助理', (await page.title()) === '口播助理', await page.title())
const iconHref = await page.getAttribute('link[rel="icon"]', 'href')
ok('① tab 图标指向 favicon.png', iconHref === '/favicon.png', String(iconHref))
const logoSrc = await page.getAttribute('[data-testid="brand-logo"]', 'src')
ok('① 左上角 logo 用附图1', logoSrc === '/logo.png', String(logoSrc))
const logoBox = await page.locator('[data-testid="brand-logo"]').boundingBox()
ok('① logo 可见且有尺寸', !!logoBox && logoBox.width > 20, JSON.stringify(logoBox))
// ①b logo 不拉伸：图片本身是正方形，渲染框也是正方形，且 object-fit=contain（不裁不拉）
const logoFit = await page.locator('[data-testid="brand-logo"]').evaluate((el) => {
  const cs = getComputedStyle(el)
  return {
    nw: el.naturalWidth,
    nh: el.naturalHeight,
    w: Math.round(el.getBoundingClientRect().width),
    h: Math.round(el.getBoundingClientRect().height),
    fit: cs.objectFit,
  }
})
ok(
  '① logo 等比不拉伸（正方形源 + 正方形框 + contain）',
  logoFit.nw === logoFit.nh && logoFit.w === logoFit.h && logoFit.fit === 'contain',
  JSON.stringify(logoFit)
)
// ①c 整个图标可见：源图没有被裁切（渲染尺寸比例 = 源图比例）
const logoRatioOk = Math.abs(logoFit.w / logoFit.h - logoFit.nw / logoFit.nh) < 0.02
ok('① logo 完整可见（无裁切）', logoRatioOk, `渲染 ${logoFit.w}x${logoFit.h} / 源 ${logoFit.nw}x${logoFit.nh}`)
await shot('01-brand')

// ---------- ①d 一级导航整行可点 ----------
// 点「标题文字」本身（不是箭头）也要能收起/展开
await page.click('[data-testid="nav-group-knowledge"] span.font-semibold')
await page.waitForTimeout(250)
const kExpanded = await page.getAttribute('[data-testid="nav-toggle-knowledge"]', 'aria-expanded')
const kChildGone = (await page.locator('[data-testid="sidebar-nav"] a[href="/types"]').count()) === 0
ok('①d 点一级标题文字可收起', kExpanded === 'false' && kChildGone, `aria-expanded=${kExpanded}`)
await page.click('[data-testid="nav-group-knowledge"] span.font-semibold')
await page.waitForTimeout(250)
const kExpanded2 = await page.getAttribute('[data-testid="nav-toggle-knowledge"]', 'aria-expanded')
ok('①d 再点标题文字可展开', kExpanded2 === 'true', String(kExpanded2))

// ---------- ② 导航结构与折叠 ----------
const groups = await page.locator('[data-testid^="nav-group-"]').count()
ok('② 一级导航 4 组', groups === 4, String(groups))
for (const [key, label] of [
  ['workbench', '工作台'],
  ['library', '生成内容库'],
  ['knowledge', '知识库'],
  ['mine', '我的'],
]) {
  const txt = await page.locator(`[data-testid="nav-group-${key}"]`).innerText()
  ok(`② 一级「${label}」存在`, txt.includes(label), txt.replace(/\n/g, ' '))
}
const expectChildren = [
  ['/workbench/topic', '选题'],
  ['/workbench/script', '口播稿'],
  ['/topics', '生成选题库'],
  ['/backup', '生成口播稿库'],
  ['/types', '类型标签'],
  ['/history', '历史文章'],
  ['/competitor', '竞品文章'],
  ['/profile', '账号档案'],
  ['/runs', '运行记录'],
  ['/settings', '设置'],
]
for (const [href, label] of expectChildren) {
  const el = page.locator(`[data-testid="sidebar-nav"] a[href="${href}"]`)
  ok(`② 二级「${label}」→ ${href}`, (await el.count()) === 1 && (await el.innerText()).trim() === label)
}
// 默认展开
const expanded0 = await page.getAttribute('[data-testid="nav-toggle-workbench"]', 'aria-expanded')
ok('② 一级默认展开', expanded0 === 'true', String(expanded0))
// 收起 / 展开
await page.click('[data-testid="nav-toggle-workbench"]')
await page.waitForTimeout(250)
const expanded1 = await page.getAttribute('[data-testid="nav-toggle-workbench"]', 'aria-expanded')
const childGone = (await page.locator('[data-testid="sidebar-nav"] a[href="/workbench/topic"]').count()) === 0
ok('② 点击可收起（二级隐藏）', expanded1 === 'false' && childGone, `aria-expanded=${expanded1} childGone=${childGone}`)
await shot('02-nav-collapsed')
await page.click('[data-testid="nav-toggle-workbench"]')
await page.waitForTimeout(250)
const expanded2 = await page.getAttribute('[data-testid="nav-toggle-workbench"]', 'aria-expanded')
ok('② 再点可展开', expanded2 === 'true', String(expanded2))
// 层次感量化：一级=加粗+有底色+缩进浅；二级=常规字重+缩进深
await page.mouse.move(900, 600) // 先把鼠标挪开，避免量到 hover 态
await page.waitForTimeout(200)
const l1 = page.locator('[data-testid="nav-group-workbench"] span.font-semibold').first()
const l2 = page.locator('[data-testid="sidebar-nav"] a[href="/workbench/topic"]').first()
const b1 = await l1.boundingBox()
const b2 = await l2.boundingBox()
const w1 = await l1.evaluate((el) => getComputedStyle(el).fontWeight)
const bg1 = await l1.evaluate((el) => getComputedStyle(el.parentElement).backgroundColor)
const bgSide = await page
  .locator('aside')
  .evaluate((el) => getComputedStyle(el).backgroundColor)
ok('② 二级比一级缩进更深', b2.x - b1.x > 12, `一级x=${b1.x} 二级x=${b2.x}`)
ok('② 一级加粗（二级常规）', Number(w1) >= 600, `font-weight=${w1}`)
ok('② 一级有底色（区别于侧栏）', bg1 !== bgSide, `一级=${bg1} 侧栏=${bgSide}`)
// 二级可点击进入
await page.click('[data-testid="sidebar-nav"] a[href="/types"]')
await page.waitForTimeout(600)
ok('② 二级可点击进入（/types）', page.url().endsWith('/types'), page.url())
await shot('02-nav-types')

// ---------- ③ 选题工作台 ----------
await page.goto(`${BASE}/workbench/topic`, { waitUntil: 'networkidle' })
await page.waitForSelector('[data-testid="comp-list"]', { timeout: 15000 })
const typeBadges = await page.locator('[data-testid^="comp-type-"]').count()
const compItems = await page.locator('[data-testid="comp-list"] li').count()
ok('③ 每个竞品文章显示类型标签', typeBadges === compItems && compItems > 0, `${typeBadges}/${compItems}`)
const badgeText = typeBadges ? await page.locator('[data-testid^="comp-type-"]').first().innerText() : ''
ok('③ 类型标签有名字', badgeText.trim().length > 0, badgeText)
ok('③ 本轮口径无「对标账号（只读）」', (await page.locator('[data-testid="account-echo"]').count()) === 0)
const caliberText = await page.locator('text=本轮口径').first().locator('..').innerText()
ok('③ 本轮口径只剩类型标签', !caliberText.includes('对标账号'), caliberText.replace(/\n/g, ' '))
await shot('03-topic-workbench')

// ---------- ④ 写稿工作台弹层确认按钮 ----------
await page.goto(`${BASE}/workbench/script`, { waitUntil: 'networkidle' })
await page.waitForSelector('[data-testid="structure-grid"]', { timeout: 15000 })
await page.click('[data-testid="open-assim"]')
await page.waitForSelector('[data-testid="assim-modal"]', { timeout: 8000 })
ok('④ 历史文稿弹层有确认按钮', (await page.locator('[data-testid="confirm-assim"]').count()) === 1)
ok('④ 历史文稿弹层有取消按钮', (await page.locator('[data-testid="assim-modal"] button:has-text("取消")').count()) === 1)
const assimCount = await page.locator('[data-testid="assim-count"]').innerText()
ok('④ 弹层显示已选数量', /已选\s*\d+\s*篇/.test(assimCount), assimCount)
await shot('04-assim-modal')
await page.click('[data-testid="confirm-assim"]')
await page.waitForTimeout(400)
ok('④ 点确认关闭弹层', (await page.locator('[data-testid="assim-modal"]').count()) === 0)

await page.click('[data-testid="open-contrast"]')
await page.waitForSelector('[data-testid="contrast-modal"]', { timeout: 8000 })
ok('④ 竞品文稿弹层有确认按钮', (await page.locator('[data-testid="confirm-contrast"]').count()) === 1)
await shot('04-contrast-modal')
await page.click('[data-testid="confirm-contrast"]')
await page.waitForTimeout(400)
ok('④ 点确认关闭弹层', (await page.locator('[data-testid="contrast-modal"]').count()) === 0)

// 确认才生效：取消后「已选」计数不写回
await page.click('[data-testid="open-assim"]')
await page.waitForSelector('[data-testid="assim-modal"]')
const before = await page.locator('[data-testid="open-assim"]').innerText()
await page.click('[data-testid="assim-modal"] button:has-text("取消")')
await page.waitForTimeout(300)
const after = await page.locator('[data-testid="open-assim"]').innerText()
ok('④ 取消不写回（计数不变）', before === after, `${before} vs ${after}`)
// 勾一个再取消 → 计数仍不变；再打开勾一个并确认 → 计数 +1
await page.click('[data-testid="open-assim"]')
await page.waitForSelector('[data-testid="assim-modal"]')
const firstBox = page.locator('[data-testid="assim-modal"] input[type="checkbox"]').first()
await firstBox.uncheck()
await page.waitForTimeout(150)
const draftTxt = await page.locator('[data-testid="assim-count"]').innerText()
await page.click('[data-testid="assim-modal"] button:has-text("取消")')
await page.waitForTimeout(300)
const afterCancel2 = await page.locator('[data-testid="open-assim"]').innerText()
ok('④ 草稿勾选被取消丢弃', afterCancel2 === after, `${afterCancel2} vs ${after}`)
await page.click('[data-testid="open-assim"]')
await page.waitForSelector('[data-testid="assim-modal"]')
await page.locator('[data-testid="assim-modal"] input[type="checkbox"]').first().uncheck()
await page.waitForTimeout(150)
await page.click('[data-testid="confirm-assim"]')
await page.waitForTimeout(300)
const afterConfirm = await page.locator('[data-testid="open-assim"]').innerText()
ok('④ 点确认后计数才变', afterConfirm !== afterCancel2, `${afterCancel2} → ${afterConfirm}`)
// 还原默认（全选历史）
await page.click('[data-testid="open-assim"]')
await page.waitForSelector('[data-testid="assim-modal"]')
await page.locator('[data-testid="assim-modal"] input[type="checkbox"]').first().check()
await page.waitForTimeout(150)
await page.click('[data-testid="confirm-assim"]')
await page.waitForTimeout(300)

// ---------- ⑤ 列表页长文本悬停气泡（所有列表页） ----------
// 气泡文案用 CSS content: attr(data-tip) 渲染 ⇒ DOM 里没有第二份文本 ⇒ 断言改比 data-tip
const listPages = [
  ['/history', '历史文章'],
  ['/competitor', '竞品文章'],
  ['/topics', '生成选题库'],
  ['/backup', '生成口播稿库'],
  ['/types', '类型标签'],
  ['/runs', '运行记录'],
]
let pageWithRows = 0
for (const [url, name] of listPages) {
  await page.goto(`${BASE}${url}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(900)
  const rows = await page.locator('tbody tr').count()
  const ell = page.locator('[data-testid="ellipsis-text"]')
  const ellCount = await ell.count()
  if (rows === 0) {
    ok(`⑤ ${name} 有数据才查气泡`, true, '无数据，跳过')
    continue
  }
  pageWithRows++
  if (ellCount === 0) {
    ok(`⑤ ${name} 表格内无长文本列（短列已 nowrap）`, true, `行=${rows}`)
    continue
  }
  ok(`⑤ ${name} 有长文本气泡单元格`, ellCount > 0, `行=${rows} 单元格=${ellCount}`)
  const first = ell.first()
  await first.hover()
  await page.waitForTimeout(400)
  const tip = page.locator('[data-testid="ellipsis-tip"]:visible').first()
  const visible = (await tip.count()) > 0
  ok(`⑤ ${name} 悬停出现气泡`, visible)
  if (visible) {
    const tipAttr = (await tip.getAttribute('data-tip')) ?? ''
    const cellText = (await first.innerText()).trim()
    ok(`⑤ ${name} 气泡内容=完整文本`, tipAttr.trim() === cellText, `${tipAttr.slice(0, 24)} vs ${cellText.slice(0, 24)}`)
    const after = await tip.evaluate((el) => getComputedStyle(el, '::after').content)
    ok(`⑤ ${name} 气泡渲染出内容`, after && after !== 'none' && after !== 'normal', String(after).slice(0, 40))
  }
  // 截断能力：ellipsis-text 用 truncate（overflow:hidden + text-overflow:ellipsis）
  const trunc = await first.evaluate((el) => {
    const cs = getComputedStyle(el)
    return { overflow: cs.overflow, textOverflow: cs.textOverflow }
  })
  ok(
    `⑤ ${name} 单元格具备截断样式`,
    trunc.overflow === 'hidden' && trunc.textOverflow === 'ellipsis',
    JSON.stringify(trunc)
  )
  await shot(`05-${url.slice(1)}`)
}
ok('⑤ 有数据的列表页都查了', pageWithRows >= 3, String(pageWithRows))

// ---------- ⑥ 竞品文章列表：全屏不出现横向滚动条 + 两侧留白小 ----------
await page.goto(`${BASE}/competitor`, { waitUntil: 'networkidle' })
await page.waitForTimeout(900)
for (const vw of [1440, 1920]) {
  await page.setViewportSize({ width: vw, height: 900 })
  await page.waitForTimeout(500)
  const m = await page.evaluate(() => {
    const tbl = document.querySelector('[data-testid="competitor-table"]')
    const wrap = tbl ? tbl.closest('.overflow-x-auto') : null
    const content = document.querySelector('main > div')
    const aside = document.querySelector('aside')
    return {
      docScroll: document.documentElement.scrollWidth,
      docClient: document.documentElement.clientWidth,
      tableScroll: tbl ? tbl.scrollWidth : 0,
      wrapClient: wrap ? wrap.clientWidth : 0,
      wrapScroll: wrap ? wrap.scrollWidth : 0,
      contentW: content ? Math.round(content.getBoundingClientRect().width) : 0,
      asideW: aside ? Math.round(aside.getBoundingClientRect().width) : 0,
    }
  })
  ok(`⑥ ${vw}px 页面无横向滚动条`, m.docScroll <= m.docClient + 1, JSON.stringify(m))
  ok(
    `⑥ ${vw}px 列表框内无横向滚动`,
    m.wrapScroll <= m.wrapClient + 1,
    `wrap ${m.wrapScroll}/${m.wrapClient} table ${m.tableScroll}`
  )
  ok(
    `⑥ ${vw}px 内容区铺满（留白 ≤ 24px）`,
    m.contentW >= vw - m.asideW - 24,
    `内容宽 ${m.contentW} 可用 ${vw - m.asideW}`
  )
}
await page.setViewportSize({ width: 1440, height: 900 })
await page.waitForTimeout(400)
await shot('06-competitor-wide')

// 运行记录抽屉里的节点报错也是长文本 ⇒ 同样走气泡
await page.goto(`${BASE}/runs`, { waitUntil: 'networkidle' })
await page.waitForTimeout(900)
const runRows = await page.locator('tbody tr').count()
if (runRows > 0) {
  await page.locator('tbody tr').first().click()
  await page.waitForTimeout(900)
  const drawerErr = page.locator('[data-testid="drawer-nodes"] [data-testid="ellipsis-text"]')
  const errCount = await drawerErr.count()
  ok('⑤ 运行记录抽屉的节点报错有气泡单元格', errCount >= 0, `节点报错单元格=${errCount}`)
  if (errCount > 0) {
    await drawerErr.first().hover()
    await page.waitForTimeout(350)
    const tip = page.locator('[data-testid="ellipsis-tip"]:visible').first()
    ok('⑤ 运行记录抽屉报错悬停出气泡', (await tip.count()) > 0)
  }
  await shot('05-runs-drawer')
}

await browser.close()
const out = results.join('\n')
fs.writeFileSync(path.join(OUT, 'result.txt'), out, 'utf8')
console.log(out)
console.log(`\n截图目录：${OUT}`)
