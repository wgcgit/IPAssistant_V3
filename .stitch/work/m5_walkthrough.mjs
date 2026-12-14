/* M5 真机走查（Task 5）：Edge + Playwright，真 LLM 一轮（预置采纳稿）+ M5 五页全链路。
API 预置：alice 注册 → 档案 → 类型 → 历史 1 + 竞品 1（等拆解完成）→ 选题 Run 8 卡（真 LLM）→ 采纳 1 条。
UI：登录 → P15 用它写稿 → P16 观察节点 → P17 采纳 A → P10 备选库列表 → P11 详情（参考卡/v1）
→ P18 快照页 → P11 修订（五段拦截→补末段存 v2）→ P19 提词卡导出 .md → P10 标记已发布 → P04 并入
→ P20 运行记录（节点方块/抽屉产物/复用快照重跑）。截图写 m5-walkthrough/。重启持久由 m5_restart_check.mjs。
运行：node .stitch/work/m5_walkthrough.mjs .（需 uvicorn:8000 与 vite:5173 已起，.env 已配 APP_LLM_API_KEY）。
*/
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.join(process.argv[2] ?? '.', 'm5-walkthrough')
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
let articleId = null

try {
  // ---------- API 预置（同 M4：真 LLM 选题一轮 + 采纳 1 条） ----------
  let token = null
  const reg = await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ username: 'alice', password: 'alice12345' }) })
  token = reg.body.token
  if (!token) {
    const login = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'alice', password: 'alice12345' }) })
    token = login.body.token
  }
  ok('API 注册/登录 alice', !!token)
  const prof = await api('/api/profile', { method: 'PUT', body: JSON.stringify(PROFILE) }, token)
  ok('API 档案', prof.status === 200)
  const type = await api('/api/types', { method: 'POST', body: JSON.stringify({ name: '效率工具', remark: '' }) }, token)
  const typeId = type.body.id ?? (await api('/api/types?status=active', {}, token)).body.find((t) => t.name === '效率工具')?.id
  ok('API 类型', !!typeId)
  const hist = await api('/api/articles', { method: 'POST', body: JSON.stringify({ origin: 'history', title: '五分钟落地法', content: HISTORY_TEXT }) }, token)
  const comp = await api('/api/articles', {
    method: 'POST',
    body: JSON.stringify({ origin: 'competitor', title: '爆款效率视频的三个规律', content: COMPETITOR_TEXT, source_url: 'https://xhslink.com/m5demo', account_name: '效率拆解君', type_id: typeId, metrics: { likes: 320, collects: 88, comments: 21 }, published_date: '2026-12-01' }),
  }, token)
  ok('API 历史+竞品', hist.status === 201 && comp.status === 201)
  const histDone = await waitArticleDone(token, hist.body.id)
  const compDone = await waitArticleDone(token, comp.body.id)
  ok('拆解完成（历史六格/竞品四层）', histDone && compDone)

  const run = await api('/api/runs', {
    method: 'POST',
    body: JSON.stringify({ competitor_ids: [comp.body.id], history_ids: [hist.body.id], type_id: typeId, direction: 'AI 工具', card_count: 8 }),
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

  // ---------- UI ----------
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.getByLabel('用户名').fill('alice')
  await page.getByLabel('密码').fill('alice12345')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForSelector('[data-testid="sidebar-nav"]', { timeout: 10_000 })
  ok('UI 登录', true)

  // P15 用它写稿 → 启动写稿 Run（真 LLM）
  await page.goto(`${BASE}/topics`, { waitUntil: 'networkidle' })
  await page.getByTestId(`write-with-${topicId}`).click()
  await page.waitForSelector('[data-testid="structure-grid"]', { timeout: 10_000 })
  const claimVal = await page.getByTestId('claim-input').inputValue()
  ok('P15 ?topic= 回填主张', claimVal.length > 5, claimVal.slice(0, 24))
  await page.getByTestId('structure-random').click()
  await page.getByTestId('open-contrast').click()
  await page.waitForSelector('[data-testid="contrast-modal"]')
  await page.getByLabel(/竞品 爆款效率视频的三个规律/).check()
  await page.getByTestId('contrast-modal').getByRole('button', { name: '关闭' }).click()
  await shot('01-p15-input')
  await page.getByTestId('start-script').click()
  await page.waitForSelector('[data-testid="banner-running"]', { timeout: 15_000 })
  ok('P16 运行横幅', true)
  await page.waitForTimeout(4000)
  await shot('02-p16-running')

  // 等终态自动跳 P17；claim 二选一面板出现则选第一个候选
  let jumped = null
  const w0 = Date.now()
  while (Date.now() - w0 < 480_000) {
    if (await page.getByTestId('review-columns').count()) { jumped = 'review'; break }
    if (await page.getByTestId('blocked-panel').count()) { jumped = 'blocked'; break }
    if (await page.getByTestId('claim-panel').count()) {
      await shot('03-p16-claim-panel')
      await page.getByTestId('claim-option').first().click()
    }
    await page.waitForTimeout(4000)
  }
  ok('P16 → P17 自动跳转', jumped === 'review', `jumped=${jumped}`)
  await shot('04-p17-review')
  await page.getByTestId('adopt-btn-a').click()
  await page.waitForSelector('[data-testid="adopted-flag-a"]', { timeout: 10_000 })
  ok('P17 采纳 A → 已采纳标', true)
  await page.waitForTimeout(1200)
  await shot('05-p17-adopted')

  // ---------- P10 备选库列表 ----------
  await page.goto(`${BASE}/backup`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="backup-table"]', { timeout: 10_000 })
  const row = page.locator('[data-testid="backup-table"] tbody tr').first()
  const rowTid = await row.getAttribute('data-testid')
  articleId = Number(rowTid?.replace('backup-row-', ''))
  ok('P10 有采纳稿行', Number.isInteger(articleId) && articleId > 0, `articleId=${articleId}`)
  ok('P10 状态徽标=已采纳', ((await row.locator('[data-testid^="status-"]').textContent()) ?? '').includes('已采纳'))
  ok('P10 来源选题链接', (await row.locator('a[href^="/topics/"]').count()) === 1)
  ok('P10 说明行', ((await page.getByTestId('status-note').textContent()) ?? '').includes('标记已发布后进入历史文章视图'))
  await shot('06-p10-list')

  // ---------- P11 详情（参考卡 + v1 + 指标） ----------
  await row.getByRole('link', { name: '查看' }).click()
  await page.waitForSelector('[data-testid="detail-title"]', { timeout: 10_000 })
  await page.waitForSelector('[data-testid="ref-list"] li', { timeout: 10_000 })
  const refCount = await page.locator('[data-testid="ref-list"] li').count()
  ok('P11 参考文章卡（本轮全部快照在列：1 历史+1 竞品）', refCount === 2, `refs=${refCount}`)
  const detailAside = page.locator('aside').nth(1) // aside[0]=壳侧栏，aside[1]=P11 信息栏
  ok('P11 版本列表 v1 高亮', ((await page.getByTestId('version-list').textContent()) ?? '').includes('v1'))
  ok('P11 指标区五格', (await page.locator('[data-testid^="metric-"]').count()) === 5)
  ok('P11 S 编号（信息栏）', /S-\d{3}/.test((await detailAside.textContent()) ?? ''))
  await shot('07-p11-detail')

  // ---------- P18 快照页（点竞品那条快照：有外链原文） ----------
  await page.locator('[data-testid="ref-list"] li a').filter({ hasText: '爆款' }).first().click()
  await page.waitForSelector('[data-testid="snapshot-pane"]', { timeout: 10_000 })
  ok('P18 快照黄条', ((await page.getByTestId('snapshot-banner').textContent()) ?? '').includes('快照'))
  ok('P18 面包屑', ((await page.getByTestId('snapshot-breadcrumb').textContent()) ?? '').length > 2)
  ok('P18 查看原文按钮（竞品有外链 → 可点）', (await page.getByTestId('view-source').count()) === 1)
  ok('P18 脚注', ((await page.getByTestId('snapshot-footnote').textContent()) ?? '').length > 2)
  await shot('08-p18-snapshot')
  await page.goBack()
  await page.waitForSelector('[data-testid="detail-title"]', { timeout: 10_000 })

  // ---------- P11 修订：五段拦截 → 补末段存 v2 ----------
  await page.getByTestId('edit-btn').click()
  const ta = page.locator('#rev-content')
  const before = await ta.inputValue()
  const blocks = before.split(/\n{2,}/)
  ok('修订初值恰六段', blocks.length === 6, `blocks=${blocks.length}`)
  await ta.fill(blocks.slice(0, 5).join('\n\n'))
  await page.getByTestId('save-revision').click()
  await page.waitForSelector('[data-testid="save-error"]', { timeout: 5000 })
  ok('五段被拦截', ((await page.getByTestId('save-error').textContent()) ?? '').includes('六段'))
  await shot('09-p11-edit-blocked')
  blocks[5] = `${blocks[5]}这一版结尾改得更直接：现在就去挑一个工具，给自己五分钟落地。`
  await ta.fill(blocks.join('\n\n'))
  await page.getByTestId('save-revision').click()
  await page.waitForSelector('[data-testid="toast"]', { timeout: 10_000 })
  const toastText = (await page.getByTestId('toast').textContent()) ?? ''
  ok('修订保存 v2 toast', toastText.includes('v2'), toastText)
  await page.getByTestId('version-list').getByText('v2').waitFor({ timeout: 10_000 })
  ok('版本列表出现 v2', true)
  ok('信息栏当前版本 v2', ((await detailAside.textContent()) ?? '').includes('v2'))
  await page.waitForTimeout(800)
  await shot('10-p11-v2')

  // ---------- P19 提词卡导出 ----------
  await page.getByTestId('card-link').click()
  await page.waitForSelector('[data-testid="card-table"]', { timeout: 10_000 })
  ok('P19 提词卡六行表', (await page.locator('[data-testid="card-table"] tbody tr').count()) === 6)
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10_000 }),
    page.getByTestId('export-md').click(),
  ])
  const mdPath = path.join(OUT, download.suggestedFilename() || '提词卡.md')
  await download.saveAs(mdPath)
  const md = fs.readFileSync(mdPath, 'utf8')
  ok('P19 导出 .md 含标题头/元信息/六段表', md.startsWith('# ') && md.includes('S-001') && md.includes('| 钩子 |') && md.includes('| 行动 |'), `file=${path.basename(mdPath)} len=${md.length}`)
  await shot('11-p19-card')

  // ---------- P10 标记已发布 ----------
  await page.goto(`${BASE}/backup`, { waitUntil: 'networkidle' })
  await page.waitForSelector(`[data-testid="publish-btn-${articleId}"]`, { timeout: 10_000 })
  await page.getByTestId(`publish-btn-${articleId}`).click()
  await page.waitForSelector('[data-testid="publish-modal"]', { timeout: 5000 })
  await shot('12-p10-publish-modal')
  await page.getByTestId('confirm-publish').click()
  await page.waitForSelector('[data-testid="toast"]', { timeout: 10_000 })
  await page.getByTestId(`status-${articleId}`).getByText('已发布').waitFor({ timeout: 10_000 })
  ok('P10 发布后徽标=已发布', true)
  ok('P10 发布后操作列灰字（按钮消失）', (await page.getByTestId(`publish-btn-${articleId}`).count()) === 0)
  await shot('13-p10-published')

  // ---------- P04 历史并入 ----------
  await page.goto(`${BASE}/history`, { waitUntil: 'networkidle' })
  await page.waitForSelector(`[data-testid="generated-badge-${articleId}"]`, { timeout: 10_000 })
  ok('P04 已发布备选稿并入历史视图（带备选稿徽标）', true)
  await shot('14-p04-history')
  await page.getByTestId(`generated-badge-${articleId}`).click()
  await page.waitForSelector('[data-testid="detail-title"]', { timeout: 10_000 })
  ok('P04 徽标行点击 → P11 详情', page.url().includes(`/backup/${articleId}`), page.url())

  // ---------- P20 运行记录 + 复用快照重跑 ----------
  await page.goto(`${BASE}/runs`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="runs-table"]', { timeout: 10_000 })
  const runRows = await page.locator('[data-testid="runs-table"] tbody tr').count()
  ok('P20 两轮运行在列（选题+写稿）', runRows >= 2, `rows=${runRows}`)
  ok('P20 节点方块列渲染', (await page.locator('[data-testid="node-squares"]').count()) === runRows)
  await shot('15-p20-runs')
  // 抽屉：点选题 Run 行 → 产物区含 T 卡
  await page.locator('[data-testid="runs-table"] tbody tr').first().click()
  await page.waitForSelector('[data-testid="run-drawer"]', { timeout: 10_000 })
  await page.waitForSelector('[data-testid="drawer-nodes"]', { timeout: 10_000 })
  const hasProducts = (await page.locator('[data-testid="drawer-products"]').count()) === 1
  ok('P20 抽屉节点列表', true)
  ok('P20 抽屉产物区（选题卡或无产物提示）', hasProducts || (await page.locator('[data-testid="drawer-no-products"]').count()) === 1)
  await shot('16-p20-drawer')
  await page.getByRole('button', { name: '关闭' }).click()
  // 复用快照重跑选题 Run → 跳新运行页
  await page.getByTestId(`rerun-${runId}`).click()
  await page.waitForURL(/\/workbench\/topic\/run\/\d+/, { timeout: 15_000 })
  const newRunUrl = page.url()
  ok('P20 复用快照重跑 → 新运行页', /\/workbench\/topic\/run\/(\d+)/.test(newRunUrl) && !newRunUrl.endsWith(`/run/${runId}`), newRunUrl)
  await page.waitForSelector('[data-testid="node-column"], [data-testid="banner-running"]', { timeout: 20_000 })
  await shot('17-p20-rerun-running')

  fs.writeFileSync(path.join(OUT, 'IDS.json'), JSON.stringify({ runId, topicId, articleId, token }))
  fs.writeFileSync(path.join(OUT, 'RESULT.txt'), results.join('\n') + '\n')
  console.log(results.join('\n'))
} catch (err) {
  results.push(`FAIL  异常中断: ${err}`)
  fs.writeFileSync(path.join(OUT, 'IDS.json'), JSON.stringify({ runId, topicId, articleId }))
  fs.writeFileSync(path.join(OUT, 'RESULT.txt'), results.join('\n') + '\n')
  console.error(err)
  process.exitCode = 1
} finally {
  await browser.close()
}
