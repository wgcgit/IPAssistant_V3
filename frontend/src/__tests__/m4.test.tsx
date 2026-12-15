/** M4 前端用例（规格 §7 前端 1–5）：P15 输入/P16 运行/P17 裁决/P08·P09 入口/详情 version 块。fetch 全 mock。 */
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AppRoutes } from '../App'
import { AuthProvider } from '../auth/AuthContext'
import type { MeInfo, RunArticlesResponse, RunDetail, ScriptArticleItem, TopicDetail } from '../api/types'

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

const PROFILE = {
  track: 'AI 工具',
  audience: '职场新人',
  positioning: '讲方法不讲清单',
  boundary: { text: '', tags: [] },
  language_habits: { text: '口语化', tags: [] },
  banned_words: [],
  values_bottomline: '',
  sensitive_topics: [],
  speed_wpm: 280,
  max_sentence_len: 30,
  series_hooks: '',
}

const TOPIC_ROW = {
  id: 501,
  display_no: 'T-501',
  claim: '大多数人学 AI 工具的方法从根上就是错的',
  type_id: 1,
  type_name: '效率',
  scores: { pain: 4, diff: 4, talk: 3, hook: 4, reasons: {}, total: 3.8 },
  generated_count: 0,
  last_generated_at: null,
  status: 'adopted' as const,
}

const TOPICS_LIST = { items: [TOPIC_ROW], total: 1, page: 1, page_size: 100 }

function histArticle(i: number) {
  return {
    id: 200 + i,
    origin: 'history',
    type_id: 1,
    type_name: '效率',
    title: `历史文章${i}`,
    published_date: '2026-01-10',
    word_count: 300,
    est_duration_sec: 69,
    usage_count: 0,
    status: 'published',
    account_name: '',
    source_url: '',
    metrics: {},
    deconstruct_missing: [],
    low_confidence: false,
  }
}

function backupArticle(i: number) {
  return { ...histArticle(i), id: 300 + i, origin: 'generated', status: 'adopted', title: `备选稿${i}` }
}

function compArticle(i: number) {
  return {
    ...histArticle(i),
    id: 100 + i,
    origin: 'competitor',
    status: 'active',
    title: `竞品文章${i}`,
    account_name: `对手号${i}`,
    source_url: 'https://xhslink.com/x',
  }
}

const P15_LOAD: Handler[] = [
  { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
  { method: 'GET', path: '/api/topics?', status: 200, body: TOPICS_LIST },
  { method: 'GET', path: '/api/articles?origin=history', status: 200, body: { items: [histArticle(1), histArticle(2)], total: 2, page: 1, page_size: 100 } },
  { method: 'GET', path: '/api/articles?origin=competitor', status: 200, body: { items: [compArticle(1)], total: 1, page: 1, page_size: 100 } },
  { method: 'GET', path: '/api/articles?origin=generated', status: 200, body: { items: [backupArticle(1)], total: 1, page: 1, page_size: 100 } },
  { method: 'GET', path: '/api/profile', status: 200, body: PROFILE },
]

function scriptNode(seq: number, name: string, status: RunDetail['nodes'][number]['status'], error: string | null = null) {
  return { seq, node_name: name, status, retry_count: 0, error, started_at: null, finished_at: null, duration_ms: null }
}

const CLAIM = '大多数人学 AI 工具的方法从根上就是错的'
const SEGS = ['钩子', '共鸣', '主张', '论证', '金句', '行动'].map((label) => ({
  label,
  ratio: 1 / 6,
  seconds: 20,
}))

function paragraphs(key: string) {
  return ['钩子', '共鸣', '主张', '论证', '金句', '行动'].map((label, i) => ({
    label,
    text: `${key}稿第${i + 1}段正文内容。`,
    seconds: 20,
  }))
}

const CLAIM_WAIT_RUN: RunDetail = {
  id: 9,
  kind: 'script',
  status: 'running',
  low_confidence: false,
  error_code: null,
  result: { claim: CLAIM, claim_candidates: ['主张甲：方法错了', '主张乙：工具选错了'] },
  token_usage: 3000,
  started_at: '2026-12-13T10:00:00',
  finished_at: null,
  nodes: [
    scriptNode(1, 'claim', 'blocked'),
    scriptNode(2, 'structure', 'pending'),
    scriptNode(3, 'colloquial', 'pending'),
    scriptNode(4, 'timing', 'pending'),
    scriptNode(5, 'compliance', 'pending'),
    scriptNode(6, 'package', 'pending'),
  ],
}

const MID_RUN: RunDetail = {
  ...CLAIM_WAIT_RUN,
  status: 'running',
  result: {
    claim: CLAIM,
    structures: {
      a: { type: '痛点反转型', reason: null, segments: SEGS, is_default: false },
      b: { type: '教程步骤型', reason: '步骤感强', segments: SEGS, is_default: false },
    },
    drafts: { a: paragraphs('A'), b: paragraphs('B') },
    timing: {
      a: { est_duration: 150, deviation: 0.25, ok: false, rewrites: 2 },
      b: { est_duration: 120, deviation: 0, ok: true, rewrites: 0 },
    },
    compliance: {
      a: { hits: [{ source: 'model', text: '模型说的：语言硬指标未达标，已按反馈改写' }], blocked: false, rewritten: true },
      b: { hits: [], blocked: false, rewritten: false },
    },
  },
  nodes: [
    scriptNode(1, 'claim', 'success'),
    scriptNode(2, 'structure', 'success'),
    scriptNode(3, 'colloquial', 'success'),
    scriptNode(4, 'timing', 'success'),
    scriptNode(5, 'compliance', 'running'),
    scriptNode(6, 'package', 'pending'),
  ],
}

const SUCCESS_RUN: RunDetail = {
  ...CLAIM_WAIT_RUN,
  status: 'success',
  result: { claim: CLAIM, articles: { a: 601, b: 602 } },
  finished_at: '2026-12-13T10:03:00',
  nodes: [
    scriptNode(1, 'claim', 'success'),
    scriptNode(2, 'structure', 'success'),
    scriptNode(3, 'colloquial', 'success'),
    scriptNode(4, 'timing', 'success'),
    scriptNode(5, 'compliance', 'success'),
    scriptNode(6, 'package', 'success'),
  ],
}

const BLOCKED_RUN: RunDetail = {
  ...CLAIM_WAIT_RUN,
  status: 'blocked',
  result: {
    claim: CLAIM,
    articles: { a: null, b: null },
    discarded_blocked: 2,
    error: '两篇均被合规拦截，已按规则不落库',
    compliance: {
      a: { hits: [{ source: 'system', text: '系统判的：命中禁用词「特定禁词」' }], blocked: true, rewritten: false },
      b: { hits: [{ source: 'system', text: '系统判的：命中禁用词「特定禁词」' }], blocked: true, rewritten: false },
    },
  },
  nodes: [
    scriptNode(1, 'claim', 'success'),
    scriptNode(2, 'structure', 'success'),
    scriptNode(3, 'colloquial', 'success'),
    scriptNode(4, 'timing', 'success'),
    scriptNode(5, 'compliance', 'success'),
    scriptNode(6, 'package', 'success'),
  ],
}

function scriptItem(overrides: Partial<ScriptArticleItem>): ScriptArticleItem {
  return {
    id: 0,
    display_no: 'S-001',
    version_no: 1,
    title: '标题',
    structure_type: '痛点反转型',
    structure_reason: null,
    paragraphs: paragraphs('A'),
    indicator: {
      sentence_overrun_rate: 0,
      formal_word_hits: 0,
      reuse_rate: 0,
      timing_ok: 1,
      deviation: 0,
      hits: [],
    },
    timing_ok: true,
    prompt_card: [],
    status: 'draft',
    word_count: 560,
    est_duration_sec: 120,
    ...overrides,
  }
}

const ARTICLES_DRAFT: RunArticlesResponse = {
  claim: CLAIM,
  items: [
    scriptItem({ id: 601, display_no: 'S-001' }),
    scriptItem({
      id: 602,
      display_no: 'S-002',
      structure_type: '教程步骤型',
      structure_reason: '步骤感强',
      est_duration_sec: 150,
      timing_ok: false,
      indicator: {
        sentence_overrun_rate: 0.25,
        formal_word_hits: 2,
        reuse_rate: 0.4,
        timing_ok: 0,
        deviation: 0.25,
        hits: [{ source: 'model', text: '模型说的：语言硬指标未达标，已按反馈改写' }],
      },
    }),
  ],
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

describe('M4 前端', () => {
  it('§7-1 P15：必填缺拦截不发 POST；时长自定义钳制 30–300；结构 9 卡互斥；同化区默认全选历史与备选', async () => {
    const user = userEvent.setup()
    installFetch(P15_LOAD)
    renderApp('/workbench/script')
    await screen.findByTestId('structure-grid')

    // 无选题 → 拦截不发 POST
    await user.click(screen.getByTestId('start-script'))
    expect(await screen.findByTestId('form-error')).toHaveTextContent('请先选择一条已采纳选题')
    expect(callsOf('POST', '/api/script-runs')).toHaveLength(0)

    // 时长自定义钳制：500 → 300；10 → 30（预计字数 = 时长/60×280）
    const custom = screen.getByTestId('duration-custom')
    await user.type(custom, '500')
    expect(screen.getByTestId('estimate-words')).toHaveTextContent('≈ 1400 字')
    await user.clear(custom)
    await user.type(custom, '10')
    expect(screen.getByTestId('estimate-words')).toHaveTextContent('≈ 140 字')

    // 结构 9 卡互斥：点教程步骤型选中，点痛点反转型后前者取消
    const grid = screen.getByTestId('structure-grid')
    const tutorial = screen.getAllByRole('button').find((b) => b.textContent === '教程步骤型')!
    const pain = screen.getAllByRole('button').find((b) => b.textContent === '痛点反转型')!
    await user.click(tutorial)
    expect(tutorial).toHaveClass('border-primary')
    expect(grid.querySelectorAll('.border-primary')).toHaveLength(1)
    await user.click(pain)
    expect(pain).toHaveClass('border-primary')
    expect(tutorial).not.toHaveClass('border-primary')

    // 同化区默认全选：历史 2 篇 + 备选 adopted 1 篇全勾选
    await user.click(screen.getByTestId('open-assim'))
    expect(await screen.findByTestId('assim-modal')).toBeInTheDocument()
    expect(screen.getByLabelText('历史 历史文章1')).toBeChecked()
    expect(screen.getByLabelText('历史 历史文章2')).toBeChecked()
    expect(screen.getByLabelText('备选 备选稿1')).toBeChecked()

    // 选选题（弹层）→ 主张回填 → 启动成功跳运行页
    await user.click(screen.getByRole('button', { name: '关闭' }))
    await user.click(screen.getByRole('button', { name: '从选题库选择…' }))
    await user.click(await screen.findByText('大多数人学 AI 工具的方法从根上就是错的'))
    expect(screen.getByTestId('claim-input')).toHaveValue(CLAIM)
    installFetch([
      ...P15_LOAD,
      { method: 'POST', path: '/api/script-runs', status: 202, body: { id: 9, status: 'queued' } },
      { method: 'GET', path: '/api/runs/9', status: 200, body: CLAIM_WAIT_RUN },
    ])
    await user.click(screen.getByTestId('start-script'))
    await waitFor(() => expect(callsOf('POST', '/api/script-runs')).toHaveLength(1))
    const body = JSON.parse(String(callsOf('POST', '/api/script-runs')[0][1]?.body))
    expect(body.topic_id).toBe(501)
    expect(body.structure_type).toBe('痛点反转型')
    expect(body.refs_assimilation).toEqual([201, 202, 301]) // 历史+备选默认全选
  })

  it('§7-2 P15：URL ?topic= 自动选中；④勾选后主张禁用', async () => {
    const user = userEvent.setup()
    installFetch(P15_LOAD)
    renderApp('/workbench/script?topic=501')
    await screen.findByTestId('structure-grid')
    expect(await screen.findByTestId('claim-input')).toHaveValue(CLAIM)
    const force = screen.getByTestId('force-claim')
    await user.click(force)
    expect(screen.getByTestId('claim-input')).toBeDisabled()
  })

  it('§7-3 P16：六节点列渲染；claim 二选一面板选择发 claim-choice；timing 红条/compliance 橙条', async () => {
    const user = userEvent.setup()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/runs/9', status: 200, body: CLAIM_WAIT_RUN },
    ])
    renderApp('/workbench/script/run/9')
    await screen.findByTestId('node-column')
    expect(screen.getByText('主张定立')).toBeInTheDocument()
    expect(screen.getByText('包装落库')).toBeInTheDocument()
    expect(screen.getByTestId('node-blocked-hint')).toHaveTextContent('等你二选一')

    // 二选一面板 → 点候选 → POST claim-choice
    expect(await screen.findByTestId('claim-panel')).toBeInTheDocument()
    const options = screen.getAllByTestId('claim-option')
    expect(options).toHaveLength(2)
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'POST', path: '/api/runs/9/claim-choice', status: 200, body: { id: 9, claim_chosen: '主张乙：工具选错了' } },
      { method: 'GET', path: '/api/runs/9', status: 200, body: { ...CLAIM_WAIT_RUN, result: { claim: CLAIM, claim_candidates: ['主张甲', '主张乙'], claim_chosen: '主张乙' } } },
    ])
    await user.click(options[1])
    await waitFor(() => expect(callsOf('POST', '/api/runs/9/claim-choice')).toHaveLength(1))
    expect(await screen.findByTestId('banner-running')).toBeInTheDocument()

    // timing 红条 + compliance 橙条（中段运行态）
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/runs/9', status: 200, body: MID_RUN },
    ])
    cleanup()
    renderApp('/workbench/script/run/9')
    expect(await screen.findByTestId('timing-flag-a')).toHaveTextContent('偏离目标 +25%')
    expect(screen.getByTestId('timing-ok-b')).toBeInTheDocument()
    expect(screen.getByTestId('compliance-flag-a')).toHaveTextContent('模型说的')
  })

  it('§7-4 P16：终态自动跳 P17 裁决页', async () => {
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/runs/9/articles', status: 200, body: ARTICLES_DRAFT }, // 放在 /api/runs/9 前：includes 前缀匹配
      { method: 'GET', path: '/api/runs/9', status: 200, body: SUCCESS_RUN },
    ])
    renderApp('/workbench/script/run/9')
    await waitFor(() => expect(screen.getByTestId('review-columns')).toBeInTheDocument())
  })

  it('§7-5 P17：双栏指标同行与达标色；两篇都可独立采纳（2026-12-15 拍板，废「本轮已锁定」）；驳回 <10 字拦截；导出置灰提示 M5', async () => {
    const user = userEvent.setup()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/runs/9/articles', status: 200, body: ARTICLES_DRAFT },
      { method: 'GET', path: '/api/runs/9', status: 200, body: SUCCESS_RUN },
    ])
    renderApp('/workbench/script/review/9')
    await screen.findByTestId('review-columns')

    // 共用主张条 + 指标同行（A 达标绿 / B 未达标红）
    expect(screen.getByTestId('claim-bar')).toHaveTextContent(CLAIM)
    const timingCells = screen.getAllByTestId('timing-cell')
    expect(timingCells[0]).toHaveTextContent('120s')
    expect(timingCells[0]).toHaveClass('text-success')
    expect(timingCells[1]).toHaveTextContent('150s（未达标）')
    expect(timingCells[1]).toHaveClass('text-danger')
    expect(screen.getByTestId('metric-reuse')).toHaveTextContent('40%')

    // B 栏未通过项摘要带「模型说的」徽标
    expect(screen.getByTestId('hits-b')).toHaveTextContent('模型说的')

    // 导出置灰提示 M5
    expect(screen.getByTestId('export-card-disabled')).toHaveTextContent('M5 开放')

    // 驳回 <10 字拦截：不发 POST
    await user.click(screen.getByTestId('reject-btn-b'))
    const modal = await screen.findByTestId('reject-modal')
    await user.type(modal.querySelector('textarea')!, '理由太短')
    await user.click(screen.getByRole('button', { name: '确认驳回' }))
    expect(await screen.findByText('驳回理由至少 10 字')).toBeInTheDocument()
    expect(callsOf('POST', '/api/articles/602/reject')).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: '取消' }))

    // 单栏已采纳 → 该栏「已采纳」，另一栏置灰「本轮已锁定」且无按钮
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      {
        method: 'GET',
        path: '/api/runs/9/articles',
        status: 200,
        body: { claim: CLAIM, items: [scriptItem({ id: 601, display_no: 'S-001', status: 'adopted' }), ARTICLES_DRAFT.items[1]] },
      },
      { method: 'GET', path: '/api/runs/9', status: 200, body: SUCCESS_RUN },
      { method: 'POST', path: '/api/articles/602/adopt', status: 200, body: { id: 602, status: 'adopted' } },
    ])
    cleanup()
    renderApp('/workbench/script/review/9')
    await screen.findByTestId('review-columns')
    expect(screen.getByTestId('adopted-flag-a')).toHaveTextContent('已采纳')
    expect(screen.queryByTestId('adopt-btn-a')).not.toBeInTheDocument()
    // 另一栏**不再锁定**：采纳/驳回按钮仍在 → 两篇都能采纳（覆盖 PRD「只采纳一篇」）
    expect(screen.getByTestId('adopt-btn-b')).toBeInTheDocument()
    expect(screen.getByTestId('reject-btn-b')).toBeInTheDocument()
    expect(screen.queryByTestId('locked-flag-b')).not.toBeInTheDocument()
    await user.click(screen.getByTestId('adopt-btn-b'))
    await waitFor(() => expect(callsOf('POST', '/api/articles/602/adopt')).toHaveLength(1))
  })

  it('§7-6 P17：run=blocked 显示原因清单、无操作按钮', async () => {
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/runs/9/articles', status: 200, body: { claim: CLAIM, items: [] } },
      { method: 'GET', path: '/api/runs/9', status: 200, body: BLOCKED_RUN },
    ])
    renderApp('/workbench/script/review/9')
    expect(await screen.findByTestId('blocked-panel')).toBeInTheDocument()
    expect(screen.getByTestId('blocked-reasons')).toHaveTextContent('系统判的：命中禁用词「特定禁词」')
    expect(screen.queryByTestId('adopt-btn-a')).not.toBeInTheDocument()
    expect(screen.queryByTestId('reject-btn-b')).not.toBeInTheDocument()
  })

  it('§7-7 P08/P09：「用它写稿」可点且带 topic 参数跳 P15', async () => {
    const user = userEvent.setup()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/topics?', status: 200, body: TOPICS_LIST },
      ...P15_LOAD.slice(1),
    ])
    renderApp('/topics')
    const link = await screen.findByTestId('write-with-501')
    expect(link).toHaveAttribute('href', '/workbench/script?topic=501')
    await user.click(link)
    expect(await screen.findByTestId('structure-grid')).toBeInTheDocument()
    expect(await screen.findByTestId('claim-input')).toHaveValue(CLAIM) // ?topic= 自动选中并回填
  })

  it('§7-8 P09 详情「用它写稿」可点；article detail version 块（历史稿 version=null 不影响渲染）', async () => {
    const TOPIC_DETAIL: TopicDetail = {
      id: 501,
      display_no: 'T-501',
      run_id: 9,
      type_id: 1,
      type_name: '效率',
      seq: 1,
      claim: CLAIM,
      titles: [{ type: '冲突', text: '标题' }],
      angle: { others: '别人', mine: '我来' },
      pain_refs: [{ no: 1, text: '痛点' }],
      ref_snapshots: [],
      scores: { pain: 4, diff: 4, talk: 3, hook: 4, reasons: {}, total: 3.8 },
      risks: [],
      archived: false,
      status: 'adopted',
      generated_count: 0,
      last_generated_at: null,
      generated_articles: [],
      created_at: '2026-12-13T10:05:00',
    }
    const DETAIL = {
      id: 200,
      origin: 'history',
      type_id: 1,
      type_name: '效率',
      title: '历史文章1',
      content: '字'.repeat(60),
      source_url: '',
      account_name: '',
      metrics: {},
      published_date: '2026-01-10',
      word_count: 60,
      est_duration_sec: 14,
      deconstruct: null,
      deconstruct_status: 'done',
      deconstruct_queued: false,
      deconstruct_error: null,
      status: 'published',
      usage: { items: [] },
      created_at: '2026-12-13T10:00:00',
      updated_at: '2026-12-13T10:00:00',
      version: null,
    }
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/topics/501', status: 200, body: TOPIC_DETAIL },
    ])
    renderApp('/topics/501')
    const link = await screen.findByTestId('write-with-topic')
    expect(link).toHaveAttribute('href', '/workbench/script?topic=501')

    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/articles/200', status: 200, body: DETAIL },
      { method: 'GET', path: '/api/types', status: 200, body: [{ id: 1, name: '效率', remark: '', status: 'active', usage_count: 2 }] },
    ])
    cleanup()
    renderApp('/history/200')
    // 历史稿详情正常渲染（title 在编辑输入框里）
    expect(await screen.findByDisplayValue('历史文章1')).toBeInTheDocument()
  })
})
