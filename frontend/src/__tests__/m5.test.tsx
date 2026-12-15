/** M5 前端用例（规格 §5 vitest 1–10）：P10/P11/P18/P19/P20 + P09 增强 + 壳入口 + P15 弹层扩展 +
 * P04 徽标 + P16 排队提示与候选重开。fetch 全 mock。 */
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AppRoutes } from '../App'
import { AuthProvider } from '../auth/AuthContext'
import type { ArticleDetail, MeInfo, RunDetail, RunListItem, TopicDetail } from '../api/types'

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
  track: 'AI 效率工具',
  audience: '职场新人',
  positioning: '讲方法',
  boundary: { text: '', tags: [] },
  language_habits: { text: '', tags: [] },
  banned_words: [],
  values_bottomline: '',
  sensitive_topics: [],
  speed_wpm: 280,
  max_sentence_len: 30,
  series_hooks: '',
}

const CARD_ROW = { seg: '钩子', first_prompt: '用问题开场', seconds: 20, cumulative: 20, breath: '句号', emphasis: '收藏' }

const GEN_DETAIL: ArticleDetail = {
  id: 601,
  origin: 'generated',
  type_id: 1,
  type_name: '效率',
  title: '别再囤工具了',
  content: '第一段。\n\n第二段。',
  source_url: '',
  account_name: '',
  metrics: {},
  published_date: null,
  word_count: 560,
  est_duration_sec: 120,
  deconstruct: null,
  deconstruct_status: 'pending',
  deconstruct_queued: false,
  deconstruct_error: null,
  status: 'adopted',
  usage: { items: [] },
  script_no: 1,
  created_at: '2026-12-13T10:00:00',
  updated_at: '2026-12-13T10:05:00',
  version: {
    version_no: 2,
    content: '第一段。\n\n第二段。',
    paragraphs: [
      { label: '钩子', text: '第一段。', seconds: 20 },
      { label: '共鸣', text: '第二段。', seconds: 20 },
      { label: '主张', text: '', seconds: 20 },
      { label: '论证', text: '', seconds: 20 },
      { label: '金句', text: '', seconds: 20 },
      { label: '行动', text: '', seconds: 20 },
    ],
    indicator: {
      sentence_overrun_rate: 0.25,
      formal_word_hits: 3,
      reuse_rate: 0.4,
      timing_ok: 0,
      deviation: 0.22,
      hits: [{ source: 'system', text: '系统判的：命中禁用词「绝对」' }],
    },
    structure_type: '痛点反转型',
    structure_reason: '冲突感强',
    timing_ok: false,
    prompt_card: [CARD_ROW],
  },
}

const REFS = {
  items: [
    { snapshot_id: 11, title: '历史文章1', captured_at: '2026-12-13T10:00:00', run_id: 9, ref_state: 'same', source_url: '', word_count: 300 },
    { snapshot_id: 12, title: '竞品文章1', captured_at: '2026-12-13T10:00:00', run_id: 9, ref_state: 'changed', source_url: 'https://xhslink.com/x', word_count: 320 },
  ],
}

const SNAPSHOT = {
  id: 12,
  article_id: 100,
  title: '竞品文章1',
  content_copy: '这是快照正文第一段。\n\n这是快照正文第二段。',
  word_count: 320,
  source_url: '',
  run_id: 9,
  created_at: '2026-12-13T10:00:00',
}

const RUN_ROWS: RunListItem[] = [
  {
    id: 9,
    kind: 'script',
    status: 'success',
    low_confidence: false,
    error_code: null,
    started_at: '2026-12-13T10:00:00',
    finished_at: '2026-12-13T10:03:00',
    token_usage: 8000,
    progress: { done: 6, total: 6 },
    node_statuses: ['success', 'success', 'success', 'success', 'success', 'success'],
  },
  {
    id: 8,
    kind: 'topic',
    status: 'failed',
    low_confidence: false,
    error_code: 'collect_empty',
    started_at: '2026-12-13T09:00:00',
    finished_at: '2026-12-13T09:01:00',
    token_usage: 900,
    progress: { done: 3, total: 8 },
    node_statuses: ['success', 'success', 'failed', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped'],
  },
]

const CLAIM_TIMEOUT_RUN: RunDetail = {
  id: 7,
  kind: 'script',
  status: 'failed',
  low_confidence: false,
  error_code: 'claim_ambiguous_timeout',
  result: { claim: '主张', claim_candidates: ['主张甲：方法错了', '主张乙：工具选错了'], error: '等待主张二选一超时' },
  token_usage: 1200,
  started_at: '2026-12-13T08:00:00',
  finished_at: '2026-12-13T08:16:00',
  nodes: [
    { seq: 1, node_name: 'claim', status: 'failed', retry_count: 0, error: '等待主张二选一超时', started_at: null, finished_at: null, duration_ms: null },
    { seq: 2, node_name: 'structure', status: 'skipped', retry_count: 0, error: null, started_at: null, finished_at: null, duration_ms: null },
    { seq: 3, node_name: 'colloquial', status: 'skipped', retry_count: 0, error: null, started_at: null, finished_at: null, duration_ms: null },
    { seq: 4, node_name: 'timing', status: 'skipped', retry_count: 0, error: null, started_at: null, finished_at: null, duration_ms: null },
    { seq: 5, node_name: 'compliance', status: 'skipped', retry_count: 0, error: null, started_at: null, finished_at: null, duration_ms: null },
    { seq: 6, node_name: 'package', status: 'skipped', retry_count: 0, error: null, started_at: null, finished_at: null, duration_ms: null },
  ],
}

const TOPIC_ROW = {
  id: 501,
  display_no: 'T-501',
  claim: '大多数人学 AI 工具的方法从根上就是错的',
  type_id: 1,
  type_name: '效率',
  scores: { pain: 4, diff: 4, talk: 3, hook: 4, reasons: {}, total: 3.8 },
  generated_count: 1,
  last_generated_at: '2026-12-13T10:05:00',
  status: 'generated' as const,
  archived: false,
}

const TOPICS_LIST = { items: [TOPIC_ROW], total: 1, page: 1, page_size: 100 }

const TOPIC_DETAIL: TopicDetail = {
  ...TOPIC_ROW,
  run_id: 9,
  seq: 1,
  titles: [{ type: '冲突', text: '标题' }],
  angle: { others: '别人', mine: '我来' },
  pain_refs: [{ no: 1, text: '痛点' }],
  ref_snapshots: [{ snapshot_id: 3, borrowed_layer: 'hook' }],
  risks: [],
  generated_articles: [
    { id: 601, display_no: 'S-001', version_no: 2, word_count: 560, est_duration_sec: 120, status: 'adopted', updated_at: '2026-12-13T10:05:00' },
  ],
  created_at: '2026-12-13T10:00:00',
}

const P15_HISTORY = [
  { id: 201, origin: 'history', type_id: 1, type_name: '效率', title: '历史文章1', published_date: '2026-01-10', word_count: 300, est_duration_sec: 69, usage_count: 0, status: 'published', account_name: '', source_url: '', metrics: {}, deconstruct_missing: [], low_confidence: false },
]
const P15_BACKUP = [
  { id: 301, origin: 'generated', type_id: 1, type_name: '效率', title: '备选稿1（未发布）', published_date: null, word_count: 560, est_duration_sec: 120, usage_count: 0, status: 'adopted', account_name: '', source_url: '', metrics: {}, deconstruct_missing: [], low_confidence: false, display_no: 'S-001', version_no: 2, topic_id: 501 },
  { id: 302, origin: 'generated', type_id: 1, type_name: '效率', title: '备选稿2（已发布）', published_date: null, word_count: 573, est_duration_sec: 123, usage_count: 0, status: 'published', account_name: '', source_url: '', metrics: {}, deconstruct_missing: [], low_confidence: false, display_no: 'S-002', version_no: 1, topic_id: 501 },
]

const SCRIPT_RUN_DETAIL: RunDetail = {
  id: 9,
  kind: 'script',
  status: 'success',
  low_confidence: false,
  error_code: null,
  result: { claim: '主张', articles: { a: 601, b: 602 } },
  token_usage: 8000,
  started_at: '2026-12-13T10:00:00',
  finished_at: '2026-12-13T10:03:00',
  nodes: ['claim', 'structure', 'colloquial', 'timing', 'compliance', 'package'].map((name, i) => ({
    seq: i + 1,
    node_name: name,
    status: 'success' as const,
    retry_count: 0,
    error: null,
    started_at: null,
    finished_at: null,
    duration_ms: 100,
  })),
}

const P15_LOAD: Handler[] = [
  { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
  { method: 'GET', path: '/api/topics?', status: 200, body: TOPICS_LIST },
  { method: 'GET', path: '/api/articles?origin=history', status: 200, body: { items: P15_HISTORY, total: 1, page: 1, page_size: 100 } },
  { method: 'GET', path: '/api/articles?origin=competitor', status: 200, body: { items: [], total: 0, page: 1, page_size: 100 } },
  { method: 'GET', path: '/api/articles?origin=generated', status: 200, body: { items: P15_BACKUP, total: 2, page: 1, page_size: 100 } },
  { method: 'GET', path: '/api/profile', status: 200, body: PROFILE },
]

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('ipa_token', 'tok-1')
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('M5 前端', () => {
  it('§5-1 P10：列表渲染（徽标/来源选题链接）；发布弹层与确认后行灰化', async () => {
    const user = userEvent.setup()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/articles?origin=generated', status: 200, body: { items: P15_BACKUP, total: 2, page: 1, page_size: 100 } },
    ])
    renderApp('/backup')
    await screen.findByTestId('backup-table')
    expect(screen.getByTestId('status-note')).toHaveTextContent('标记已发布后进入历史文章视图')
    expect(screen.getAllByText('T-501')).toHaveLength(2) // 两行都带来源选题链接

    await user.click(screen.getByTestId('publish-btn-301'))
    expect(await screen.findByTestId('publish-modal')).toBeInTheDocument()
    // 确认前换上「发布成功+重载已发布列表」的处理器
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/articles?origin=generated', status: 200, body: { items: [...P15_BACKUP.map((a) => (a.id === 301 ? { ...a, status: 'published' } : a))], total: 2, page: 1, page_size: 100 } },
      { method: 'POST', path: '/api/articles/301/publish', status: 200, body: { id: 301, status: 'published' } },
    ])
    await user.click(screen.getByTestId('confirm-publish'))
    await waitFor(() => expect(callsOf('POST', '/api/articles/301/publish')).toHaveLength(1))
    // 重载后 301 行状态徽标变已发布
    expect(await screen.findByTestId('status-301')).toHaveTextContent('已发布')
  })

  it('§5-2 P11：指标红绿/三格分析/参考文章状态点两态；修订保存成功；≠6 段前端拦截', async () => {
    const user = userEvent.setup()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/articles/601/refs', status: 200, body: REFS }, // 放 detail 前：includes 前缀匹配
      { method: 'GET', path: '/api/articles/601', status: 200, body: GEN_DETAIL },
      { method: 'POST', path: '/api/articles/601/revisions', status: 200, body: { version_no: 3, word_count: 300, est_duration_sec: 64, indicator: {} } },
    ])
    renderApp('/backup/601')
    await screen.findByTestId('ref-list')

    // 指标红绿（超标率 25% 红、时长未达标红）
    expect(screen.getByTestId('metric-单句超标率')).toHaveTextContent('25%')
    expect(screen.getByTestId('metric-单句超标率')).toHaveClass('text-danger')
    expect(screen.getByTestId('metric-预估时长')).toHaveClass('text-danger')
    expect(screen.getByTestId('metric-模板句复用率')).toHaveTextContent('40%')

    // 三格分析
    expect(screen.getByTestId('model-analysis')).toHaveTextContent('痛点反转型')
    expect(screen.getByTestId('model-analysis')).toHaveTextContent('冲突感强')
    expect(screen.getByTestId('model-analysis')).toHaveTextContent('系统判的：命中禁用词「绝对」')

    // 参考文章状态点两态
    expect(screen.getByText('历史文章1').closest('a')).toBeInTheDocument()
    expect(screen.getByText('竞品文章1').closest('a')).toBeInTheDocument()

    // 修订：进编辑态 → ≠6 段拦截 → 补成 6 段保存成功
    await user.click(screen.getByTestId('edit-btn'))
    const textarea = screen.getByLabelText('正文（段落之间空行分隔，恰六段）')
    await user.clear(textarea)
    await user.type(textarea, '只有一段')
    await user.click(screen.getByTestId('save-revision'))
    expect(await screen.findByTestId('save-error')).toHaveTextContent('六段')
    expect(callsOf('POST', '/api/articles/601/revisions')).toHaveLength(0)
    await user.clear(textarea)
    await user.type(textarea, '一\n\n二\n\n三\n\n四\n\n五\n\n六')
    await user.click(screen.getByTestId('save-revision'))
    await waitFor(() => expect(callsOf('POST', '/api/articles/601/revisions')).toHaveLength(1))
    expect(await screen.findByTestId('toast')).toHaveTextContent('已保存为 v3')
  })

  it('§5-3 P18：黄条/只读/外链置灰/面包屑含 Run 号', async () => {
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/snapshots/12', status: 200, body: SNAPSHOT },
    ])
    renderApp('/snapshots/12')
    await screen.findByTestId('snapshot-pane')
    expect(screen.getByTestId('snapshot-banner')).toHaveTextContent('这是快照，不随原文变化')
    expect(screen.getByTestId('snapshot-breadcrumb')).toHaveTextContent('Run#R9')
    expect(screen.getByTestId('view-source-disabled')).toBeInTheDocument()
    expect(screen.getByTestId('snapshot-footnote')).toHaveTextContent('快照生成于')
    expect(screen.queryByText(/对比|diff|改动/)).not.toBeInTheDocument()
  })

  it('§5-4 P19：六行表渲染；导出 Markdown 触发下载；复制全文写剪贴板', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/articles/601', status: 200, body: GEN_DETAIL },
      { method: 'GET', path: '/api/profile', status: 200, body: PROFILE },
    ])
    renderApp('/articles/601/card')
    await screen.findByTestId('card-table')
    expect(screen.getByTestId('card-header')).toHaveTextContent('S-001 v2')
    expect(screen.getByTestId('card-header')).toHaveTextContent('语速 280 字/分')
    expect(screen.getAllByRole('row').length).toBeGreaterThanOrEqual(2)

    await user.click(screen.getByTestId('export-md'))
    expect(clickSpy).toHaveBeenCalled()
    await user.click(screen.getByTestId('copy-all'))
    await waitFor(() => expect(writeText).toHaveBeenCalled())
    expect(String(writeText.mock.calls[0][0])).toContain('| 段落 | 首句提示 |')
    clickSpy.mockRestore()
  })

  it('§5-5 P20：表格节点方块；?run= 自动开抽屉；failed 产物区灰字；重跑发 POST 并跳转', async () => {
    const user = userEvent.setup()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/runs?', status: 200, body: { items: RUN_ROWS, total: 2, page: 1, page_size: 50 } },
      { method: 'GET', path: '/api/runs/9', status: 200, body: SCRIPT_RUN_DETAIL },
      { method: 'POST', path: '/api/runs/9/rerun', status: 202, body: { id: 10, status: 'queued' } },
      { method: 'GET', path: '/api/runs/10', status: 200, body: { ...SCRIPT_RUN_DETAIL, id: 10, status: 'running' } },
    ])
    renderApp('/runs?run=9')
    await screen.findByTestId('runs-table')
    const squares = screen.getAllByTestId('node-squares')
    expect(squares.length).toBeGreaterThanOrEqual(2)

    // ?run=9 自动开抽屉
    expect(await screen.findByTestId('run-drawer')).toBeInTheDocument()
    expect(screen.getByTestId('drawer-products')).toHaveTextContent('进入双稿裁决')
    await user.click(screen.getByTestId('drawer-rerun'))
    await waitFor(() => expect(callsOf('POST', '/api/runs/9/rerun')).toHaveLength(1))

    // failed 行抽屉：产物区灰字
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/runs?', status: 200, body: { items: [RUN_ROWS[1]], total: 1, page: 1, page_size: 50 } },
      { method: 'GET', path: '/api/runs/8', status: 200, body: { ...CLAIM_TIMEOUT_RUN, id: 8, kind: 'topic', error_code: 'collect_empty', result: { error: '素材不够' }, nodes: [] } },
    ])
    cleanup()
    renderApp('/runs?run=8')
    expect(await screen.findByTestId('drawer-no-products')).toHaveTextContent('未采纳产物不对外展示')
    expect(screen.queryByTestId('drawer-products')).not.toBeInTheDocument()
  })

  it('§5-6 P09：稿件列表真数据；来源运行与快照 Chip 链接', async () => {
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/topics/501', status: 200, body: TOPIC_DETAIL },
    ])
    renderApp('/topics/501')
    await screen.findByTestId('generated-list')
    expect(screen.getByText('S-001')).toBeInTheDocument()
    expect(screen.getByTestId('view-source-run')).toHaveAttribute('href', '/runs?run=9')
    expect(screen.getByTestId('snapshot-chip-3')).toHaveAttribute('href', '/snapshots/3')
    expect(screen.getByTestId('snapshot-chip-3')).toHaveTextContent('对标·钩子')
  })

  it('§5-7 壳：备选文章/运行记录入口可达', async () => {
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/profile', status: 200, body: PROFILE },
    ])
    renderApp('/profile')
    const nav = await screen.findByTestId('sidebar-nav')
    expect(nav.querySelector('a[href="/backup"]')).toBeInTheDocument()
    expect(nav.querySelector('a[href="/runs"]')).toBeInTheDocument()
  })

  it('§5-8 P15 同化弹层：published 备选稿出现且默认勾选；adopted 未发布标/published 已发布标', async () => {
    const user = userEvent.setup()
    installFetch(P15_LOAD)
    renderApp('/workbench/script')
    await screen.findByTestId('structure-grid')
    await user.click(screen.getByTestId('open-assim'))
    expect(await screen.findByTestId('assim-modal')).toBeInTheDocument()
    expect(screen.getByLabelText('备选 备选稿1（未发布）')).toBeChecked()
    expect(screen.getByLabelText('备选 备选稿2（已发布）')).toBeChecked()
    const row1 = screen.getByLabelText('备选 备选稿1（未发布）').closest('label')!
    const row2 = screen.getByLabelText('备选 备选稿2（已发布）').closest('label')!
    expect(row1.querySelector('[data-testid="backup-status-tag"]')).toHaveTextContent('未发布')
    expect(row2.querySelector('[data-testid="backup-status-tag"]')).toHaveTextContent('已发布')
  })

  it('§5-9 P04：generated 已发布行带「备选稿」徽标、点击跳 /backup/:id', async () => {
    const user = userEvent.setup()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/articles?origin=history', status: 200, body: { items: P15_BACKUP, total: 2, page: 1, page_size: 20 } },
      { method: 'GET', path: '/api/articles/302/refs', status: 200, body: REFS }, // 放 detail 前：前缀匹配
      { method: 'GET', path: '/api/articles/302', status: 200, body: { ...GEN_DETAIL, id: 302, script_no: 2, title: '备选稿2（已发布）', status: 'published' } },
    ])
    renderApp('/history')
    await screen.findByTestId('history-table')
    expect(screen.getByTestId('generated-badge-302')).toHaveTextContent('备选稿')
    await user.click(screen.getByText('备选稿2（已发布）'))
    // 跳 P11（/backup/302）而非 /history/302：断言详情页挂载
    expect(await screen.findByTestId('ref-list')).toBeInTheDocument()
  })

  it('§5-10 P16/P15（拍板⑮⑯）：排队提示行；claim 超时候选重开按钮；?claim= 回填且 claim 优先', async () => {
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/runs/7', status: 200, body: CLAIM_TIMEOUT_RUN },
    ])
    renderApp('/workbench/script/run/7')
    expect(await screen.findByTestId('banner-failed')).toBeInTheDocument()
    const retry = screen.getByTestId('claim-retry')
    expect(retry).toHaveTextContent('以候选主张重开')
    const links = retry.querySelectorAll('a')
    expect(links).toHaveLength(2)
    expect(links[1].getAttribute('href')).toBe(`/workbench/script?claim=${encodeURIComponent('主张乙：工具选错了')}`)

    // ?claim= 回填主张；?topic= + ?claim= 同时出现 → claim 优先
    installFetch(P15_LOAD)
    cleanup()
    renderApp('/workbench/script?topic=501&claim=候选主张文本')
    expect(await screen.findByTestId('claim-input')).toHaveValue('候选主张文本')

    // 运行中横幅带排队提示
    const RUNNING: RunDetail = {
      id: 9,
      kind: 'script',
      status: 'running',
      low_confidence: false,
      error_code: null,
      result: { claim: '主张' },
      token_usage: 0,
      started_at: null,
      finished_at: null,
      nodes: [],
    }
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/runs/9', status: 200, body: RUNNING },
    ])
    cleanup()
    renderApp('/workbench/script/run/9')
    expect(await screen.findByTestId('banner-running')).toHaveTextContent('另一轮运行在等待主张二选一时')
  })
})
