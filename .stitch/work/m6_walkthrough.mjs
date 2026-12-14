/* M6 真机走查（Task 4 简版）：出厂空态 P00 → 预置（档案+3 竞品+真 LLM 选题一轮，不裁决留 candidate）
→ P00 计数非 0/体检绿 → 待裁决卡点击 → P21 改密 → admin 首登强制改密（验收 14 冒烟）→ 用户管理
新建/停用 → 截图 m6-walkthrough/。重启持久由 m6_restart_check.mjs。
运行：node .stitch/work/m6_walkthrough.mjs .（uvicorn:8000 与 vite:5173 已起，库为出厂态）。
*/
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const OUT = path.join(process.argv[2] ?? '.', 'm6-walkthrough')
fs.mkdirSync(OUT, { recursive: true })
const BASE = 'http://localhost:5173'
const API = 'http://localhost:8000'
const results = []
const ok = (name, cond, extra = '') => {
  results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  | ' + extra : ''}`)
  if (!cond) process.exitCode = 1
}

const COMPETITOR_TEXTS = [
  `为什么你做的AI效率视频没人看？我拆了三十个爆款发现一个规律，爆款从来不讲工具功能，只讲省下来的时间。比如同样介绍一个AI写作工具，普通博主说它有十个功能，爆款博主说我用这个功能把三小时的周报压缩到二十分钟，还把模板放在评论区。观众要的不是功能清单，是可复制的省时间路径。第二个规律，爆款都有数据锚点，百分之七十的提升、三倍速度、从五小时到四十分钟，数字越具体越可信。第三个规律，结尾都留了一个极低的行动门槛，评论区扣一、主页自取、点赞收藏慢慢看。你对照看一下自己的内容，缺的是哪一层。`,
  `我做知识博主三年，最大的教训是别追热点，要追痛点。热点内容生命周期只有两天，痛点内容能吃一年。怎么找痛点？看评论区，不是看点赞。点赞只说明内容质量，评论里的抱怨才说明需求。我把粉丝的三百条评论分类，发现问得最多的是怎么坚持，而不是怎么做。于是我把选题从教程改成陪伴式打卡，数据翻了一倍。第二个教训是别贪多，一期只讲一个动作，讲透。观众跟练的成本越低，完播越高。第三个教训是开头十五秒别铺垫，直接给结果。我把每期开头改成先展示成果再讲过程，平均播放时长从四十秒涨到两分钟。`,
  `很多人问我AI工具到底能不能提效，我的答案是可以，但前提是你得先把自己的流程拆清楚。工具只是加速器，流程才是路。路都没有，加速只会更快地迷路。我自己用法是先把每周的工作列成清单，标出哪些是重复劳动，哪些需要判断。重复劳动交给AI，判断自己留。比如周报的数据汇总交给模型，但结论和下步计划必须自己写。第二个原则是单一信息源，所有素材放一个文件夹，模型上下文里只喂这一处，避免拼凑出错。第三个原则是每周复盘一次提示词，把不好用的地方改掉。提示词就是你和AI的沟通合同，写得越清楚，交付越稳定。`,
]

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
let token = null

try {
  // ---------- API 预置（不裁决 → candidate 卡留给 P00 计数） ----------
  const reg = await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ username: 'alice', password: 'alice12345' }) })
  token = reg.body.token
  ok('API 注册 alice', !!token)
  ok('API 档案', (await api('/api/profile', { method: 'PUT', body: JSON.stringify(PROFILE) }, token)).status === 200)
  const type = await api('/api/types', { method: 'POST', body: JSON.stringify({ name: '效率工具', remark: '' }) }, token)
  const compIds = []
  for (let i = 0; i < 3; i++) {
    const resp = await api('/api/articles', {
      method: 'POST',
      body: JSON.stringify({ origin: 'competitor', title: `竞品拆解${i + 1}`, content: COMPETITOR_TEXTS[i], source_url: `https://xhslink.com/m6demo${i}`, account_name: `对手号${i + 1}`, type_id: type.body.id, metrics: { likes: 100 + i }, published_date: '2026-12-01' }),
    }, token)
    compIds.push(resp.body.id)
  }
  ok('API 3 竞品', compIds.every(Boolean))
  const dones = await Promise.all(compIds.map((id) => waitArticleDone(token, id)))
  ok('3 篇拆解完成', dones.every(Boolean))

  const run = await api('/api/runs', {
    method: 'POST',
    body: JSON.stringify({ competitor_ids: compIds, history_ids: [], type_id: type.body.id, direction: 'AI 工具', card_count: 8 }),
  }, token)
  runId = run.body.id
  ok('API 选题 Run 启动', run.status === 202)
  let topicRun = null
  const t0 = Date.now()
  while (Date.now() - t0 < 420_000) {
    topicRun = (await api(`/api/runs/${runId}`, {}, token)).body
    if (['success', 'partial', 'failed'].includes(topicRun.status)) break
    await new Promise((r) => setTimeout(r, 4000))
  }
  ok('选题 Run 完成（不裁决）', ['success', 'partial'].includes(topicRun?.status), `status=${topicRun?.status}`)

  // ---------- UI：出厂空态（bob 裸注册） ----------
  await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ username: 'bob', password: 'Passw0rd123' }) })
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
  await page.getByLabel('用户名').fill('bob')
  await page.getByLabel('密码').fill('Passw0rd123')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForSelector('[data-testid="empty-guide"]', { timeout: 15_000 })
  ok('bob 登录落 /workbench 且空态引导出现（拍板⑦+空态专属）', page.url().includes('/workbench'), page.url())
  ok('bob 摘要条显示还没填档案引导', ((await page.getByTestId('no-profile-hint').textContent()) ?? '').includes('还没填档案'))
  await shot('01-p00-empty-state')
  await page.getByTestId('account-block').getByRole('button', { name: '退出登录' }).click()
  await page.waitForSelector('[data-testid="login-form"], form', { timeout: 10_000 })

  // ---------- UI：alice 计数非 0 ----------
  await page.getByLabel('用户名').fill('alice')
  await page.getByLabel('密码').fill('alice12345')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForSelector('[data-testid="summary-strip"]', { timeout: 15_000 })
  ok('alice 登录落 /workbench（拍板⑦）', page.url().includes('/workbench'), page.url())
  const topicsCard = await page.getByTestId('todo-topics').textContent()
  ok('P00 待裁决卡计数 >0', /\d/.test(topicsCard ?? '') && !(topicsCard ?? '').includes('暂无'), topicsCard?.trim().slice(0, 20))
  const strip = await page.getByTestId('summary-strip').textContent()
  ok('P00 摘要条赛道/语速/更新时间', (strip ?? '').includes('AI 效率工具') && (strip ?? '').includes('280'), strip?.slice(0, 40))
  const comp = await page.getByTestId('health-competitor').textContent()
  ok('P00 语料体检竞品 3 篇不标黄', !(await page.getByTestId('health-competitor').getAttribute('class'))?.includes('bg-unpub') && (comp ?? '').includes('3 篇'))
  await page.waitForSelector('[data-testid="recent-run-' + runId + '"]', { timeout: 10_000 })
  ok('P00 最近运行行在列', true)
  await shot('02-p00-counts')

  // 待裁决卡点击 → P14 review 页（拍板③）
  await page.getByTestId('todo-topics').click()
  await page.waitForURL(new RegExp(`/workbench/topic/review/${runId}`), { timeout: 10_000 })
  await page.waitForSelector('[data-testid="card-grid"]', { timeout: 15_000 })
  ok('待裁决卡点击 → 选题裁决页带 run id', page.url().includes(`/review/${runId}`))
  await shot('03-p14-from-todo')
  await page.goto(`${BASE}/workbench`, { waitUntil: 'networkidle' })

  // ---------- P21：改密（422 旧密码错冒烟一次再成功） ----------
  await page.goto(`${BASE}/settings`, { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="settings-tabs"]')
  ok('P21 非 admin 两 tab', (await page.getByTestId('tab-users').count()) === 0)
  ok('P21 口径提示行', ((await page.getByText(/内容口径统一放在账号档案/).textContent()) ?? '').length > 5)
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
  // 运行记录 tab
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
  // 停用 carol（dialog 已 accept）
  const carolRow = page.locator('[data-testid="users-table"] tbody tr').filter({ hasText: 'carol' })
  await carolRow.getByRole('button', { name: '停用' }).click()
  await carolRow.getByText('停用', { exact: true }).waitFor({ timeout: 10_000 })
  ok('admin 停用 carol → 状态徽标变停用', true)
  await shot('06-p21-users')

  fs.writeFileSync(path.join(OUT, 'IDS.json'), JSON.stringify({ runId, token }))
  fs.writeFileSync(path.join(OUT, 'RESULT.txt'), results.join('\n') + '\n')
  console.log(results.join('\n'))
} catch (err) {
  results.push(`FAIL  异常中断: ${err}`)
  fs.writeFileSync(path.join(OUT, 'IDS.json'), JSON.stringify({ runId, token }))
  fs.writeFileSync(path.join(OUT, 'RESULT.txt'), results.join('\n') + '\n')
  console.error(err)
  process.exitCode = 1
} finally {
  await browser.close()
}
