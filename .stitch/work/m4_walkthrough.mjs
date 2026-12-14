/* M4 真机走查（Task 6）：Edge + Playwright，真 LLM 一轮写稿 Run。
API 预置：alice 注册 → 档案 → 类型 → 历史 1 + 竞品 1（等拆解完成）→ 选题 Run 8 卡（真 LLM）→ 采纳 1 条。
UI：登录 → P08 用它写稿 → P15（?topic= 回填/模型随机/异化选竞品）→ P16 观察节点 → P17 驳回 B 采纳 A
→ P08 已生成 1 篇。截图写 m4-walkthrough/。重启持久由 m4_restart_check.mjs 单独跑。
运行：node .stitch/work/m4_walkthrough.mjs .（需 uvicorn:8000 与 vite:5173 已起，.env 已配 APP_LLM_API_KEY）。
*/
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.join(process.argv[2] ?? '.', 'm4-walkthrough')
fs.mkdirSync(OUT, { recursive: true })
const BASE = 'http://localhost:5173'
const API = 'http://localhost:8000'
const results = []
const ok = (name, cond, extra = '') => {
  results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  | ' + extra : ''}`)
  if (!cond) process.exitCode = 1
}

const HISTORY_TEXT = `大多数人学AI工具都有一个通病，就是收藏了一百个教程，真正用起来的不到三个。今天我不教你新工具，就讲一个我每天真的在用的方法，叫五分钟落地法。第一步，遇到任何新工具，只给自己五分钟，只完成一件事，就是用它解决你手头正在烦的那件小事。比如你今天要写周报，就直接把这个工具拉出来写周报，别去研究它的参数和功能面板。第二步，用完立刻记一句话，这个工具替我省了什么，或者没省什么。一周之后你会发现，收藏夹里那些花哨工具全被淘汰了，留下的两三个才是真的适合你工作流的。我自己用这个方法筛掉了九成的新工具，留下来的每一个都变成了肌肉记忆。省时间的关键从来不是工具多，而是判断快。如果你也在被各种AI教程淹没，先试试这个五分钟落地法，评论区告诉我你留下的第一个工具是什么。`

const COMPETITOR_TEXT = `为什么你做的AI效率视频没人看？我拆了三十个爆款发现一个规律，爆款从来不讲工具功能，只讲省下来的时间。比如同样介绍一个AI写作工具，普通博主说它有十个功能，爆款博主说我用这个功能把三小时的周报压缩到二十分钟，还把模板放在评论区。观众要的不是功能清单，是可复制的省时间路径。第二个规律，爆款都有数据锚点，百分之七十的提升、三倍速度、从五小时到四十分钟，数字越具体越可信。第三个规律，结尾都留了一个极低的行动门槛，评论区扣一、主页自取、点赞收藏慢慢看。你对照看一下自己的内容，缺的是哪一层。`

const PROFILE = {
  track: 'AI 效率工具',
  audience: '被工具淹没的职场新人',
  positioning: '只讲能落地的方法，不讲工具清单',
  boundary: { text: '不推荐没自己用过两周以上的工具', tags: ['实测'] },
  language_habits: { text: '口语化短句，爱用「你」开头，结尾留行动钩子', tags: ['口语化'] },
  banned_words: ['最强', '绝对'],
  values_bottomline: '不贩卖焦虑，不承诺躺赚',
  sensitive_topics: ['政治', '医疗建议'],
  speed_wpm: 280,
  max_sentence_len: 30,
  series_hooks: '结尾预告下期同系列方法',
}

async function api(pathname, opts = {}, token = null) {
  const resp = await fetch(`${API}${pathname}`, {
    ...opts,
    headers: {
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers ?? {}),
    },
  })
  const body = await resp.json().catch(() => ({}))
  return { status: resp.status, body }
}

async function waitArticleDone(token, id, timeoutMs = 180_000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const { body } = await api(`/api/articles/${id}`, {}, token)
    if (body.deconstruct_status === 'done') return true
    if (body.deconstruct_status === 'failed') return false
    await new Promise((r) => setTimeout(r, 3000))
  }
  return false
}

const browser = await chromium.launch({ channel: 'msedge', headless: false })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`) })
page.on('dialog', (d) => d.accept())

let runId = null
let topicId = null
let adoptedArticleId = null

try {
  // ---------- API 预置 ----------
  const reg = await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ username: 'alice', password: 'alice12345' }) })
  const token = reg.body.token
  ok('API 注册 alice', reg.status === 201 && !!token, `status=${reg.status}`)
  const prof = await api('/api/profile', { method: 'PUT', body: JSON.stringify(PROFILE) }, token)
  ok('API 档案', prof.status === 200)
  const type = await api('/api/types', { method: 'POST', body: JSON.stringify({ name: '效率工具', remark: '' }) }, token)
  ok('API 类型', type.status === 201)
  const hist = await api('/api/articles', { method: 'POST', body: JSON.stringify({ origin: 'history', title: '五分钟落地法', content: HISTORY_TEXT }) }, token)
  const comp = await api('/api/articles', {
    method: 'POST',
    body: JSON.stringify({ origin: 'competitor', title: '爆款效率视频的三个规律', content: COMPETITOR_TEXT, source_url: 'https://xhslink.com/m4demo', account_name: '效率拆解君', type_id: type.body.id, metrics: { likes: 320, collects: 88, comments: 21 }, published_date: '2026-12-01' }),
  }, token)
  ok('API 历史+竞品', hist.status === 201 && comp.status === 201)
  const histDone = await waitArticleDone(token, hist.body.id)
  const compDone = await waitArticleDone(token, comp.body.id)
  ok('拆解完成（历史六格/竞品四层）', histDone && compDone)

  const run = await api('/api/runs', {
    method: 'POST',
    body: JSON.stringify({ competitor_ids: [comp.body.id], history_ids: [hist.body.id], type_id: type.body.id, direction: 'AI 工具', card_count: 8 }),
  }, token)
  ok('API 选题 Run 启动', run.status === 202)
  runId = run.body.id
  let topicRun = null
  const t0 = Date.now()
  while (Date.now() - t0 < 420_000) {
    topicRun = (await api(`/api/runs/${runId}`, {}, token)).body
    if (['success', 'partial', 'failed'].includes(topicRun.status)) break
    await new Promise((r) => setTimeout(r, 4000))
  }
  ok('选题 Run 完成', ['success', 'partial'].includes(topicRun?.status), `status=${topicRun?.status}`)
  const topics = await api(`/api/runs/${runId}/topics`, {}, token)
  const candidate = topics.body.items.find((t) => t.status === 'candidate')
  ok('有可采纳选题', !!candidate)
  const adopt = await api(`/api/topics/${candidate.id}/adopt`, { method: 'POST' }, token)
  ok('API 采纳选题', adopt.status === 200)
  topicId = candidate.id
  fs.writeFileSync(path.join(OUT, 'IDS.json'), JSON.stringify({ runId, topicId, token }))

  // ---------- UI ----------
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.getByLabel('用户名').fill('alice')
  await page.getByLabel('密码').fill('alice12345')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForSelector('[data-testid="sidebar-nav"]', { timeout: 10_000 })
  ok('UI 登录', true)

  // P08 → 用它写稿 → P15（?topic= 自动选中）
  await page.goto(`${BASE}/topics`, { waitUntil: 'networkidle' })
  await page.getByTestId(`write-with-${topicId}`).click()
  await page.waitForSelector('[data-testid="structure-grid"]', { timeout: 10_000 })
  const claimVal = await page.getByTestId('claim-input').inputValue()
  ok('P15 ?topic= 回填主张', claimVal.length > 5, claimVal.slice(0, 24))

  // 模型随机 + 异化选 1 竞品
  await page.getByTestId('structure-random').click()
  await page.getByTestId('open-contrast').click()
  await page.waitForSelector('[data-testid="contrast-modal"]')
  await page.getByLabel(/竞品 爆款效率视频的三个规律/).check()
  await page.getByTestId('contrast-modal').getByRole('button', { name: '关闭' }).click()
  await shot('01-p15-input')

  // 启动 → P16
  await page.getByTestId('start-script').click()
  await page.waitForSelector('[data-testid="banner-running"]', { timeout: 15_000 })
  ok('P16 运行横幅', true)
  await page.waitForTimeout(4000)
  await shot('02-p16-running')

  // 等终态自动跳 P17（review-columns 或 blocked-panel）
  let jumped = null
  const w0 = Date.now()
  while (Date.now() - w0 < 480_000) {
    if (await page.getByTestId('review-columns').count()) { jumped = 'review'; break }
    if (await page.getByTestId('blocked-panel').count()) { jumped = 'blocked'; break }
    if (await page.getByTestId('claim-panel').count()) {
      // 二选一面板：选第一个候选
      await shot('03-p16-claim-panel')
      await page.getByTestId('claim-option').first().click()
    }
    await page.waitForTimeout(4000)
  }
  ok('P16 → P17 自动跳转', jumped === 'review', `jumped=${jumped}`)
  await shot('04-p17-review')

  // P17 双栏与指标
  const colsA = await page.getByTestId('essay-col-a').count()
  const colsB = await page.getByTestId('essay-col-b').count()
  const missingB = await page.getByTestId('essay-missing-b').count()
  ok('P17 双栏（或 partial 缺栏提示）', colsA === 1 && (colsB === 1 || missingB === 1), `a=${colsA} b=${colsB} missB=${missingB}`)
  ok('P17 指标行（字数/时长/超标/书面/复用）', (await page.getByTestId('metric-words').count()) === 1 && (await page.getByTestId('metric-reuse').count()) === 1)
  const claimBar = await page.getByTestId('claim-bar').textContent()
  ok('P17 共用主张条', (claimBar ?? '').includes('主张'), claimBar?.slice(0, 30))

  // 驳回 B（理由 ≥10 字）→ 采纳 A
  if (colsB === 1) {
    await page.getByTestId('reject-btn-b').click()
    await page.waitForSelector('[data-testid="reject-modal"]')
    await page.getByLabel('驳回理由').fill('论证段例子太少，金句不够口语，和档案的语感不符')
    await page.getByRole('button', { name: '确认驳回' }).click()
    await page.waitForSelector('[data-testid="toast"]', { timeout: 10_000 })
    ok('P17 驳回 B', true)
  } else {
    ok('P17 驳回 B（B 被拦缺失，跳过）', true)
  }
  await page.getByTestId('adopt-btn-a').click()
  await page.waitForSelector('[data-testid="adopted-flag-a"]', { timeout: 10_000 })
  ok('P17 采纳 A → 已采纳标', true)
  await page.waitForTimeout(1500)
  await shot('05-p17-after')

  // 从选题行断言已生成 1 篇（第 5 列=已生成计数）
  await page.goto(`${BASE}/topics`, { waitUntil: 'networkidle' })
  const row = page.locator('tbody tr').filter({ has: page.getByTestId(`write-with-${topicId}`) })
  const genCount = (await row.locator('td').nth(4).textContent())?.trim()
  ok('P08 已生成 1 篇', genCount === '1', `count=${genCount}`)
  await page.getByRole('button', { name: '已生成', exact: true }).click()
  await page.waitForTimeout(1500)
  ok('P08 状态分段「已生成」仍可见', (await page.locator('tbody tr').filter({ has: page.getByTestId(`write-with-${topicId}`) }).count()) === 1)
  await shot('06-p08-generated')

  fs.writeFileSync(path.join(OUT, 'IDS.json'), JSON.stringify({ runId, topicId, token, adopted: true }))
  fs.writeFileSync(path.join(OUT, 'RESULT.txt'), results.join('\n') + '\n')
  console.log(results.join('\n'))
} catch (err) {
  results.push(`FAIL  异常中断: ${err}`)
  fs.writeFileSync(path.join(OUT, 'IDS.json'), JSON.stringify({ runId, topicId }))
  fs.writeFileSync(path.join(OUT, 'RESULT.txt'), results.join('\n') + '\n')
  console.error(err)
  process.exitCode = 1
} finally {
  await browser.close()
}
