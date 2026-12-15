/* 真机验证：① 竞品骨架引用闭环 + ② 对标账号接进生成链路（真 MiniMax 调用）。
 * 流程：真跑一轮选题 Run（带对标账号）→ 查卡片的 ref_snapshots 是否非空且指向真实快照
 *      → 真浏览器看裁决页 chip 是否显示「对标·钩子」并可点进快照页。
 * 运行：node .stitch/work/verify_refs.mjs [输出目录] */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.join(process.argv[2] ?? '.', 'verify-refs')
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

// 找账号：取竞品库里出现最多的账号名
const comps = await (await fetch(`${API}/api/articles?origin=competitor&page_size=100`, { headers: H })).json()
const counts = {}
for (const c of comps.items) counts[c.account_name] = (counts[c.account_name] ?? 0) + 1
const account = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0]
ok('拿到对标账号', !!account, `account=${account}`)

const types = await (await fetch(`${API}/api/types?status=active`, { headers: H })).json()
const typeId = types[0]?.id
ok('拿到类型标签', !!typeId, `type=${typeId}`)

// 只投喂 1 篇（另一个账号的），验证「账号自动补齐」是否生效
const other = comps.items.find((c) => c.account_name !== account)
const resp = await fetch(`${API}/api/runs`, {
  method: 'POST',
  headers: H,
  body: JSON.stringify({
    competitor_ids: [other.id],
    avoid_published: true,
    type_id: typeId,
    account,
    direction: 'AI 工具在周报场景的提效',
    card_count: 8,
  }),
})
ok('启动选题 Run', resp.status === 202, `status=${resp.status}`)
const runId = (await resp.json()).id

// 轮询到终态
let run = null
for (let i = 0; i < 120; i += 1) {
  await new Promise((r) => setTimeout(r, 5000))
  run = await (await fetch(`${API}/api/runs/${runId}`, { headers: H })).json()
  if (['success', 'failed', 'partial'].includes(run.status)) break
}
ok('Run 终态', run.status === 'success', `status=${run.status} tokens=${run.token_usage}`)
const nodeTimes = (run.nodes ?? []).map((n) => `${n.node_name}:${n.status}`).join(' ')
results.push(`INFO  节点 ${nodeTimes}`)

// ② 快照里应含自动投喂进来的文章（用户只选了 1 篇）
const snapCount = (run.result?.collected ?? []).length
ok('② 账号文章自动投喂（快照数 > 用户手选数）', snapCount > 1, `collected=${snapCount}`)

// ① 卡片是否真的引用了竞品骨架
const topics = await (await fetch(`${API}/api/runs/${runId}/topics`, { headers: H })).json()
const withRefs = (topics.items ?? []).filter((t) => (t.ref_snapshots ?? []).length > 0)
ok('① 至少一张卡引用了竞品骨架', withRefs.length > 0, `有引用 ${withRefs.length}/${topics.items?.length ?? 0} 张`)
if (withRefs.length) {
  results.push(`INFO  引用示例 ${JSON.stringify(withRefs[0].ref_snapshots)}`)
}

const browser = await chromium.launch({ channel: 'msedge', headless: false })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
await page.addInitScript((t) => window.localStorage.setItem('ipa_token', t), token)
try {
  await page.goto(`${BASE}/workbench/topic/review/${runId}`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="card-grid"]', { timeout: 20000 })
  const chips = await page.locator('[data-testid^="snapshot-chip-"]').count()
  ok('① 裁决页显示骨架引用 chip', chips > 0, `chips=${chips}`)
  if (chips > 0) {
    const text = await page.locator('[data-testid^="snapshot-chip-"]').first().innerText()
    ok('① chip 显示借用层名', text.includes('对标·'), `text=${text}`)
    const href = await page.locator('[data-testid^="snapshot-chip-"]').first().getAttribute('href')
    ok('① chip 指向快照页', /^\/snapshots\/\d+$/.test(href ?? ''), `href=${href}`)
  }
  await page.screenshot({ path: path.join(OUT, '01-review.png') })

  // 点 chip → 跳快照页
  if (chips > 0) {
    await page.locator('[data-testid^="snapshot-chip-"]').first().click()
    await page.waitForURL(/\/snapshots\/\d+/, { timeout: 10000 })
    ok('① 点 chip 跳到快照页', /\/snapshots\/\d+/.test(page.url()), page.url())
    await page.screenshot({ path: path.join(OUT, '02-snapshot.png') })
  }
} catch (e) {
  results.push(`FAIL  浏览器环节异常：${e.message}`)
  process.exitCode = 1
} finally {
  await browser.close()
  console.log(results.join('\n'))
}
