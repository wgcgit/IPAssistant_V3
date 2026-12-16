/** M3 前端用例（规格 §7 前端 1–5）：P12 输入/P13 运行/P14 裁决/P08 库/P09 详情。fetch 全 mock。 */
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AppRoutes } from '../App'
import { AuthProvider } from '../auth/AuthContext'
import type { MeInfo, RunDetail, RunTopicsResponse, TopicDetail } from '../api/types'

type Handler = { method: string; path: string; status: number; body: unknown }
let handlers: Handler[] = []
let fetchMock: ReturnType<typeof vi.fn>

function installFetch(list: Handler[]) {
  handlers = list
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    const hit = handlers.find((h) => h.method === method && url.includes(h.path))
    if (!hit) throw new Error(`未 mock 的请求: ${method} ${url}`)
    return new Response(JSON.stringify(hit.body), {
      status: hit.status,
      headers: { 'Content-Type': 'application/json' },
    })
  })
  vi.stubGlobal('fetch', fetchMock)
}

function callsOf(method: string, path: string) {
  return fetchMock.mock.calls.filter(
    ([input, init]) => String(input).includes(path) && (init?.method ?? 'GET').toUpperCase() === method,
  )
}

function me(overrides: Partial<MeInfo> = {}): MeInfo {
  return {
    username: 'alice',
    role: 'user',
    status: 'active',
    must_change_pwd: false,
    profile_completion: 1.0,
    last_login_at: null,
    ...overrides,
  }
}

function renderApp(at: string) {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[at]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthProvider>,
  )
}

function compArticle(i: number) {
  return {
    id: 100 + i,
    origin: 'competitor',
    type_id: 1,
    type_name: '效率',
    title: `竞品文章${i}`,
    published_date: '2026-01-10',
    word_count: 300,
    est_duration_sec: 69,
    usage_count: 0,
    status: 'active',
    account_name: `对手号${i}`,
    source_url: 'https://xhslink.com/x',
    metrics: { likes: 10 },
    deconstruct_missing: [],
    low_confidence: false,
  }
}

function histArticle(i: number) {
  return {
    ...compArticle(i),
    id: 200 + i,
    origin: 'history',
    account_name: '',
    source_url: '',
    status: 'published',
  }
}

const CARD_BASE = {
  run_id: 9,
  type_id: 1,
  pain_refs: [{ no: 1, text: '收藏很多教程用不起来' }],
  ref_snapshots: [{ snapshot_id: 3, borrowed_layer: 'hook' }],
  risks: [
    { source: 'model', text: '模型说的：数据未经核实' },
    { source: 'system', text: '系统判的：命中禁用词「绝对」' },
  ] as { source: 'model' | 'system'; text: string }[],
}

const CANDIDATE_CARD = {
  ...CARD_BASE,
  id: 501,
  display_no: 'T-501',
  seq: 1,
  claim: '大多数人学 AI 工具的方法从根上就是错的',
  titles: [
    { type: '冲突', text: '你收藏的教程正在拖垮你' },
    { type: '利益', text: '一个方法省三小时' },
    { type: '好奇', text: '为什么留下的人产出更稳' },
  ],
  angle: { others: '别人讲工具清单', mine: '我讲筛选方法' },
  scores: { pain: 4, diff: 4, talk: 3, hook: 4, reasons: { pain: '高频' }, total: 3.8 },
  status: 'candidate',
  blocked_reason: null,
}

const LOW_TOTAL_CARD = {
  ...CARD_BASE,
  id: 502,
  display_no: 'T-502',
  seq: 2,
  claim: '越收藏越焦虑的根源是方法错了',
  titles: CANDIDATE_CARD.titles,
  angle: CANDIDATE_CARD.angle,
  scores: { pain: 3, diff: 2, talk: 3, hook: 3, reasons: { pain: '一般' }, total: 2.9 },
  status: 'candidate',
  blocked_reason: null,
}

const BLOCKED_CARD = {
  ...CARD_BASE,
  id: 503,
  display_no: 'T-503',
  seq: 3,
  claim: '这种做法 SHOCK 了算法，越用越焦虑',
  titles: CANDIDATE_CARD.titles,
  angle: CANDIDATE_CARD.angle,
  scores: { pain: 4, diff: 4, talk: 4, hook: 4, reasons: { pain: '高频' }, total: 4.0 },
  status: 'blocked',
  blocked_reason: '系统判的：命中禁用词「Shock」',
}

const RUN_TOPICS: RunTopicsResponse = {
  items: [CANDIDATE_CARD, LOW_TOTAL_CARD, BLOCKED_CARD] as RunTopicsResponse['items'],
  total_cards: 3,
}

const RUNNING_RUN: RunDetail = {
  id: 9,
  kind: 'topic',
  status: 'running',
  low_confidence: false,
  error_code: null,
  result: {
    collected: [{ snapshot_id: 3, title: '竞品文章1', account: '对手号1', metrics: {}, word_count: 300 }],
    clusters: [{ name: '效率焦虑', rationale: '高频共性', pain_nos: [1] }],
    drafts_progress: { round: 2, produced: 10 },
  },
  token_usage: 12000,
  started_at: '2026-12-13T10:00:00',
  finished_at: null,
  nodes: [
    { seq: 1, node_name: 'read_profile', status: 'success', retry_count: 0, error: null, started_at: null, finished_at: null, duration_ms: 12 },
    { seq: 2, node_name: 'deconstruct_audience', status: 'success', retry_count: 1, error: null, started_at: null, finished_at: null, duration_ms: 3400 },
    { seq: 3, node_name: 'collect', status: 'success', retry_count: 0, error: null, started_at: null, finished_at: null, duration_ms: 5 },
    { seq: 4, node_name: 'deconstruct_viral', status: 'running', retry_count: 0, error: null, started_at: null, finished_at: null, duration_ms: null },
    { seq: 5, node_name: 'cluster_demand', status: 'pending', retry_count: 0, error: null, started_at: null, finished_at: null, duration_ms: null },
    { seq: 6, node_name: 'generate', status: 'pending', retry_count: 0, error: null, started_at: null, finished_at: null, duration_ms: null },
    { seq: 7, node_name: 'score', status: 'pending', retry_count: 0, error: null, started_at: null, finished_at: null, duration_ms: null },
    { seq: 8, node_name: 'gate1', status: 'pending', retry_count: 0, error: null, started_at: null, finished_at: null, duration_ms: null },
  ],
}

const FAILED_RUN: RunDetail = {
  ...RUNNING_RUN,
  status: 'failed',
  error_code: 'collect_empty',
  result: { error: '还没有投喂候选笔记，先去语料库录入竞品文章' },
  finished_at: '2026-12-13T10:02:00',
  nodes: RUNNING_RUN.nodes.map((n, i) => ({
    ...n,
    status: i === 3 ? ('failed' as const) : i < 3 ? ('success' as const) : ('skipped' as const),
    error: i === 3 ? '还没有投喂候选笔记，先去语料库录入竞品文章' : null,
  })),
}

const TOPIC_DETAIL: TopicDetail = {
  id: 501,
  display_no: 'T-501',
  run_id: 9,
  type_id: 1,
  type_name: '效率',
  seq: 1,
  claim: '大多数人学 AI 工具的方法从根上就是错的',
  titles: CANDIDATE_CARD.titles,
  angle: CANDIDATE_CARD.angle,
  pain_refs: CARD_BASE.pain_refs,
  ref_snapshots: CARD_BASE.ref_snapshots,
  scores: {
    pain: 4,
    diff: 4,
    talk: 3,
    hook: 4,
    reasons: { pain: '痛点高频出现', diff: '没有别人讲过筛选视角', talk: '有现成案例', hook: '冲突感强' },
    total: 3.8,
  },
  risks: CARD_BASE.risks,
  status: 'adopted',
  archived: false,
  generated_count: 0,
  last_generated_at: null,
  generated_articles: [],
  created_at: '2026-12-13T10:05:00',
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('ipa_token', 'tok-1')
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('M3 前端', () => {
  it('§7-1 P12：<3 琥珀/≥3 绿标；必填缺拦截不发 POST；卡数 8–12 钳制', async () => {
    const user = userEvent.setup()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/types?status=active', status: 200, body: [{ id: 1, name: '效率', remark: '', status: 'active', usage_count: 2 }] },
      { method: 'GET', path: '/api/articles?origin=competitor', status: 200, body: { items: [compArticle(1), compArticle(2), compArticle(3)], total: 3, page: 1, page_size: 100 } },
      { method: 'GET', path: '/api/articles?origin=history', status: 200, body: { items: [histArticle(1)], total: 1, page: 1, page_size: 100 } },
      { method: 'GET', path: '/api/accounts', status: 200, body: { items: ['对手号1', '对手号2'] } },
    ])
    renderApp('/workbench/topic')
    await screen.findByTestId('comp-list')

    // 选 1 篇 → 琥珀提示
    await user.click(screen.getByLabelText('竞品 竞品文章1'))
    expect(await screen.findByTestId('comp-warn')).toHaveTextContent('建议至少 3 篇')

    // 补到 3 篇 → 绿标
    await user.click(screen.getByLabelText('竞品 竞品文章2'))
    await user.click(screen.getByLabelText('竞品 竞品文章3'))
    expect(await screen.findByTestId('comp-ok')).toHaveTextContent('置信度足够')

    // 卡数钳制：10 → − 到 8（按钮禁用）→ + 回 10 → + 到 12（按钮禁用）
    const minus = screen.getByRole('button', { name: '减少卡数' })
    const plus = screen.getByRole('button', { name: '增加卡数' })
    await user.click(minus)
    await user.click(minus)
    expect(screen.getByTestId('card-count')).toHaveTextContent('8')
    expect(minus).toBeDisabled()
    await user.click(plus)
    await user.click(plus)
    await user.click(plus)
    expect(screen.getByTestId('card-count')).toHaveTextContent('11')
    await user.click(plus)
    expect(screen.getByTestId('card-count')).toHaveTextContent('12')
    expect(plus).toBeDisabled()

    // 全部取消选择 → 必填拦截，不发 POST
    await user.click(screen.getByLabelText('竞品 竞品文章1'))
    await user.click(screen.getByLabelText('竞品 竞品文章2'))
    await user.click(screen.getByLabelText('竞品 竞品文章3'))
    await user.click(screen.getByTestId('start-run'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('请至少选择 1 篇竞品文章')
    expect(callsOf('POST', '/api/runs')).toHaveLength(0)

    // 成本估算 = 4 + 竞品数
    await user.click(screen.getByLabelText('竞品 竞品文章1'))
    expect(screen.getByTestId('cost-estimate')).toHaveTextContent('约 5 次模型调用')

    // 启动成功 → 跳运行页
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'POST', path: '/api/runs', status: 202, body: { id: 9, status: 'queued' } },
      { method: 'GET', path: '/api/runs/9', status: 200, body: RUNNING_RUN },
    ])
    await user.click(screen.getByTestId('start-run'))
    await waitFor(() => expect(callsOf('POST', '/api/runs')).toHaveLength(1))
    expect(await screen.findByTestId('node-column')).toBeInTheDocument()
  })

  it('§7-2 P13：节点状态渲染（running 旋环/failed 缩进错误/重试计数）+ failed CTA 映射', async () => {
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/runs/9', status: 200, body: RUNNING_RUN },
    ])
    renderApp('/workbench/topic/run/9')
    const column = await screen.findByTestId('node-column')
    expect(column).toHaveTextContent('读取档案口径')
    expect(column).toHaveTextContent('人群痛点拆解')
    expect(screen.getByTestId('banner-running')).toHaveTextContent('正在生成选题')
    expect(screen.getByText('重试 1/3')).toBeInTheDocument()
    // 运行中无 CTA、无完成摘要
    expect(screen.queryByTestId('banner-failed')).not.toBeInTheDocument()
    // 取消按钮在
    expect(screen.getByRole('button', { name: '取消运行' })).toBeInTheDocument()

    // failed 态：CTA 映射 collect_empty → 去补素材
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/runs/9', status: 200, body: FAILED_RUN },
    ])
    cleanup()
    renderApp('/workbench/topic/run/9')
    expect(await screen.findByTestId('banner-failed')).toHaveTextContent('运行失败')
    expect(screen.getByTestId('banner-failed')).toHaveTextContent('素材不够支撑本轮')
    expect(screen.getByRole('link', { name: '去补素材' })).toHaveAttribute('href', '/competitor')
    // 后续节点 skipped（— 图标）
    expect(await screen.findAllByText('—')).toBeTruthy()
    // profile_incomplete → 去补档案
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      {
        method: 'GET',
        path: '/api/runs/9',
        status: 200,
        body: { ...FAILED_RUN, error_code: 'profile_incomplete', result: { error: '档案缺少必填项' } },
      },
    ])
    cleanup()
    renderApp('/workbench/topic/run/9')
    expect(await screen.findByRole('link', { name: '去补档案' })).toHaveAttribute('href', '/profile')
  })

  it('§7-3 P14：卡全要素渲染 + 驳回 <10 字拦截 + 批量采纳 + blocked 遮罩 + 分母', async () => {
    const user = userEvent.setup()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/runs/9/topics', status: 200, body: RUN_TOPICS },
    ])
    renderApp('/workbench/topic/review/9')
    await screen.findByTestId('card-grid')

    // 进度分母 = total_cards；blocked 由系统判过，计入已裁决（3 张中 1 blocked → 1/3）
    expect(screen.getByTestId('adjudication-progress')).toHaveTextContent('已裁决 1/3')

    // 钩子小标（两张候选卡完整渲染；blocked 卡遮罩不显示标题）+ 标题文本
    expect(screen.getAllByText('冲突')).toHaveLength(2)
    expect(screen.getAllByText('利益')).toHaveLength(2)
    expect(screen.getAllByText('好奇')).toHaveLength(2)
    expect(screen.getAllByText('你收藏的教程正在拖垮你').length).toBeGreaterThanOrEqual(2)
    // 四维条 + 总分色
    expect(screen.getByText('总分 3.8')).toHaveClass('text-success')
    expect(screen.getByText('总分 2.9')).toHaveClass('text-danger')
    // 风险双色徽标（两张候选卡各一份）
    expect(screen.getAllByTestId('risk-model')[0]).toHaveTextContent('模型说的：数据未经核实')
    expect(screen.getAllByTestId('risk-system')[0]).toHaveTextContent('系统判的：命中禁用词「绝对」')
    // 对标 Chip 置灰（title 提示 M5）
    // ① 竞品骨架引用 chip：显示借用层名并可点进快照页
    expect(screen.getAllByTitle(/借鉴竞品快照 #\d+ 的.+层/).length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByTestId('snapshot-chip-3').length).toBeGreaterThanOrEqual(1)

    // blocked 遮罩：无采纳按钮，可展开原因
    const blockedCard = screen.getByTestId('card-blocked-503')
    expect(blockedCard).toHaveTextContent('被系统拦截')
    expect(blockedCard.querySelectorAll('button')).toHaveLength(1) // 只有「查看拦截原因」
    await user.click(screen.getByRole('button', { name: '查看拦截原因' }))
    expect(screen.getByText('系统判的：命中禁用词「Shock」')).toBeInTheDocument()

    // 驳回 <10 字拦截
    await user.click(screen.getAllByRole('button', { name: '驳回' })[0])
    await user.type(screen.getByLabelText('驳回理由'), '太短了')
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/runs/9/topics', status: 200, body: RUN_TOPICS },
      { method: 'POST', path: '/api/topics/501/reject', status: 200, body: { rejected: true } },
    ])
    await user.click(screen.getByRole('button', { name: '确认驳回' }))
    expect(await screen.findByText('驳回理由至少 10 字')).toBeInTheDocument()
    expect(callsOf('POST', '/api/topics/501/reject')).toHaveLength(0)

    // ≥10 字 → 发 POST
    await user.type(screen.getByLabelText('驳回理由'), '，这个理由 definitely 超过十个字了')
    await user.click(screen.getByRole('button', { name: '确认驳回' }))
    await waitFor(() => expect(callsOf('POST', '/api/topics/501/reject')).toHaveLength(1))

    // 批量采纳
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/runs/9/topics', status: 200, body: RUN_TOPICS },
      { method: 'POST', path: '/api/runs/9/adopt-all', status: 200, body: { adopted: 2 } },
    ])
    await user.click(screen.getByTestId('adopt-all'))
    await waitFor(() => expect(callsOf('POST', '/api/runs/9/adopt-all')).toHaveLength(1))
  })

  it('§7-4 P08：过滤发参 + last_generated_at null 显示 —', async () => {
    const user = userEvent.setup()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/types', status: 200, body: [{ id: 1, name: '效率', remark: '', status: 'active', usage_count: 2 }] },
      {
        method: 'GET',
        path: '/api/topics',
        status: 200,
        body: {
          items: [
            {
              id: 501,
              display_no: 'T-501',
              claim: '大多数人学 AI 工具的方法从根上就是错的',
              type_id: 1,
              type_name: '效率',
              scores: { pain: 4, diff: 4, talk: 3, hook: 4, total: 3.8 },
              generated_count: 0,
              last_generated_at: null,
              status: 'adopted',
            },
          ],
          total: 1,
          page: 1,
          page_size: 20,
        },
      },
    ])
    renderApp('/topics')
    await screen.findByTestId('topics-table')
    expect(screen.getByText('T-501')).toBeInTheDocument()
    // 最近生成时间 null → —
    expect(screen.getByText('—')).toBeInTheDocument()
    // M4 起「用它写稿」可点，带 ?topic= 跳写稿输入页
    expect(screen.getByTestId('write-with-501')).toHaveAttribute('href', '/workbench/script?topic=501')

    // 状态分段「未生成」→ generated=0（按采纳稿数筛；2026-12-15 起不再用 status=adopted 顶替——
    // 那会把「写稿跑过但一篇没采纳」（status=generated, count=0）的选题误踢出「未生成」）
    await user.click(screen.getByRole('button', { name: '未生成' }))
    await waitFor(() => {
      const calls = callsOf('GET', '/api/topics')
      expect(calls.length).toBeGreaterThan(1)
      expect(String(calls[calls.length - 1][0])).toContain('generated=0')
      expect(String(calls[calls.length - 1][0])).not.toContain('status=adopted')
    })
    // 类型筛选 → type_id
    await user.selectOptions(screen.getByLabelText('类型筛选'), '1')
    await waitFor(() => {
      const calls = callsOf('GET', '/api/topics')
      expect(String(calls[calls.length - 1][0])).toContain('type_id=1')
    })
    // 搜索 → q
    await user.type(screen.getByLabelText('搜索主张'), '收藏')
    await waitFor(() => {
      const calls = callsOf('GET', '/api/topics')
      expect(String(calls[calls.length - 1][0])).toContain('q=')
    })
  })

  it('§7-5 P09：8+2 全字段渲染 + 置灰按钮提示 + 已生成空态', async () => {
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/topics/501', status: 200, body: TOPIC_DETAIL },
    ])
    renderApp('/topics/501')
    await screen.findByTestId('topic-claim')
    expect(screen.getByTestId('topic-claim')).toHaveTextContent('大多数人学 AI 工具的方法从根上就是错的')
    // 四维明细：值 + 依据
    expect(screen.getByText('痛点 pain')).toBeInTheDocument()
    expect(screen.getByText('痛点高频出现')).toBeInTheDocument()
    expect(screen.getByText('没有别人讲过筛选视角')).toBeInTheDocument()
    // 系统重算总分
    expect(screen.getByText(/系统重算总分 3.8/)).toBeInTheDocument()
    // 风险说明带模型说的标
    expect(screen.getByText('模型说的')).toBeInTheDocument()
    expect(screen.getByText('模型说的：数据未经核实')).toBeInTheDocument()
    // 三列：标题方向/差异化对照/痛点引用
    expect(screen.getByText('三个标题方向')).toBeInTheDocument()
    expect(screen.getByText('别人怎么讲')).toBeInTheDocument()
    expect(screen.getByText('「收藏很多教程用不起来」')).toBeInTheDocument()
    // 已生成稿件空态 + 计数
    expect(screen.getByTestId('generated-empty')).toBeInTheDocument()
    expect(screen.getByText('0 篇')).toBeInTheDocument()
    // 最近生成时间 —（未生成时 null）
    expect(screen.getByText('—')).toBeInTheDocument()
    // M4 起「用它写稿」可点；M5 起「查看来源运行」接 P20 抽屉、快照 Chip 接 P18
    expect(screen.getByTestId('write-with-topic')).toHaveAttribute('href', '/workbench/script?topic=501')
    expect(screen.getByTestId('view-source-run')).toHaveAttribute('href', '/runs?run=9')
    expect(screen.getByTestId('snapshot-chip-3')).toHaveAttribute('href', '/snapshots/3')
    expect(screen.getByTestId('snapshot-chip-3')).toHaveTextContent('对标·钩子')
  })

  it('§7-6 P12：选题方向上限 1000 字（计数 + maxlength + 超量截断）', async () => {
    const user = userEvent.setup()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/types?status=active', status: 200, body: [{ id: 1, name: '效率', remark: '', status: 'active', usage_count: 2 }] },
      { method: 'GET', path: '/api/articles?origin=competitor', status: 200, body: { items: [compArticle(1)], total: 1, page: 1, page_size: 100 } },
      { method: 'GET', path: '/api/articles?origin=history', status: 200, body: { items: [], total: 0, page: 1, page_size: 100 } },
      { method: 'GET', path: '/api/accounts', status: 200, body: { items: ['对手号1'] } },
    ])
    renderApp('/workbench/topic')
    await screen.findByTestId('comp-list')

    const box = screen.getByLabelText('选题方向（选填）')
    expect(box).toHaveAttribute('maxlength', '1000')
    expect(screen.getByTestId('direction-count')).toHaveTextContent('0/1000')

    // 输 250 字（旧的 200 上限会在这里截断）
    await user.type(box, '话'.repeat(250))
    expect(screen.getByTestId('direction-count')).toHaveTextContent('250/1000')
    expect((box as HTMLTextAreaElement).value).toHaveLength(250)

    // 超过 1000 字时前端不再接收（maxlength 兜底）
    await user.clear(box)
    await user.click(box)
    await user.paste('话'.repeat(1200))
    const len = (box as HTMLTextAreaElement).value.length
    expect(len).toBeLessThanOrEqual(1000)
    expect(screen.getByTestId('direction-count')).toHaveTextContent(`${len}/1000`)
  })
})
