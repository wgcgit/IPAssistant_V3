/** M2 前端用例（规格 §7 前端 1–5）。fetch 全 mock；登录态走与 m1 相同的注入方式。 */
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AppRoutes } from '../App'
import DeconstructCard from '../components/DeconstructCard'
import { AuthProvider } from '../auth/AuthContext'
import type { ArticleDetail, MeInfo } from '../api/types'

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

const HISTORY_DETAIL: ArticleDetail = {
  id: 1,
  origin: 'history',
  type_id: 1,
  type_name: '职场成长',
  title: '第一篇',
  content: '正文内容',
  source_url: '',
  account_name: '',
  metrics: {},
  published_date: '2026-01-05',
  word_count: 60,
  est_duration_sec: 14,
  deconstruct: {
    mode: 'history',
    layers: { hook: '开头抛问题', resonance: '职场共鸣', claim: '结论先行', argument: '案例支撑', quote: '金句一句', cta: '关注引导' },
    missing: [],
    analyzed_at: '2026-12-13T10:00:00',
    model: 'glm-4.6',
  },
  deconstruct_status: 'done',
  deconstruct_queued: false,
  deconstruct_error: null,
  status: 'published',
  usage: { items: [] },
  version: null,
  script_no: null,
  created_at: '2026-12-13T10:00:00',
  updated_at: '2026-12-13T10:00:00',
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('ipa_token', 'tok-1') // 已登录，跳过登录流程
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('M2 前端', () => {
  it('§7-1 /types 重名 409 提示；停用走二次确认', async () => {
    const user = userEvent.setup()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      {
        method: 'GET',
        path: '/api/types',
        status: 200,
        body: [
          { id: 1, name: '职场成长', remark: '', status: 'active', usage_count: 2 },
          { id: 2, name: '工具测评', remark: '', status: 'active', usage_count: 0 },
        ],
      },
    ])
    renderApp('/types')
    await screen.findByTestId('types-table')

    // 新建重名 → modal 内 409 文案
    await user.click(screen.getByRole('button', { name: '新建类型' }))
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'POST', path: '/api/types', status: 409, body: { detail: '同名类型标签已存在' } },
    ])
    await user.type(screen.getByLabelText(/名称/), '职场成长')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByText('同名类型标签已存在')).toBeInTheDocument()

    // 停用确认：取消 → 不发 PATCH
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    installFetch([{ method: 'GET', path: '/api/auth/me', status: 200, body: me() }])
    const stopBtns = screen.getAllByRole('button', { name: '停用' })
    await user.click(stopBtns[0])
    expect(confirmSpy).toHaveBeenCalled()
    expect(callsOf('PATCH', '/api/types/')).toHaveLength(0)

    // 确认 → PATCH 发出
    confirmSpy.mockReturnValue(true)
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'PATCH', path: '/api/types/', status: 200, body: { id: 1, name: '职场成长', remark: '', status: 'inactive', usage_count: 2 } },
    ])
    await user.click(screen.getAllByRole('button', { name: '停用' })[0])
    await waitFor(() => expect(callsOf('PATCH', '/api/types/')).toHaveLength(1))
  })

  it('§7-2 /history 空态文案；表格无「生成」灰标与版本数列', async () => {
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/types', status: 200, body: [] },
      { method: 'GET', path: '/api/articles', status: 200, body: { items: [], total: 0, page: 1, page_size: 20 } },
    ])
    renderApp('/history')
    expect(await screen.findByText('还没有历史文章，先手工录入一篇，或者去写稿工作台生成第一篇')).toBeInTheDocument()
    // 表头集合：无版本数列
    expect(screen.queryByText('版本')).not.toBeInTheDocument()
    // 空 tbody：无「生成」灰标
    expect(screen.queryByText('生成')).not.toBeInTheDocument()
  })

  it('§7-3 P05 拆解区只读（无输入控件）+「重新分析」发 POST', async () => {
    const user = userEvent.setup()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/types', status: 200, body: [{ id: 1, name: '职场成长', remark: '', status: 'active', usage_count: 1 }] },
      { method: 'GET', path: '/api/articles', status: 200, body: HISTORY_DETAIL },
    ])
    renderApp('/history/1')
    const card = await screen.findByTestId('deconstruct-card')
    // 六格有内容
    expect(screen.getByTestId('layer-hook')).toHaveTextContent('开头抛问题')
    // 只读红线：卡片内无任何 input/textarea
    expect(card.querySelectorAll('input')).toHaveLength(0)
    expect(card.querySelectorAll('textarea')).toHaveLength(0)

    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'POST', path: '/deconstruct', status: 202, body: { status: 'running', queued: false } },
      { method: 'GET', path: '/api/articles', status: 200, body: { ...HISTORY_DETAIL, deconstruct_status: 'running' } },
    ])
    await user.click(screen.getByRole('button', { name: '重新分析' }))
    await waitFor(() => expect(callsOf('POST', '/deconstruct')).toHaveLength(1))
    await waitFor(() => expect(screen.getByTestId('deconstruct-running')).toBeInTheDocument())
  })

  it('§7-4 P07 必填空提交被拦截，不发请求', async () => {
    const user = userEvent.setup()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/types', status: 200, body: [{ id: 1, name: '竞品对标', remark: '', status: 'active', usage_count: 0 }] },
    ])
    renderApp('/competitor/new')
    await screen.findByText('基础信息')
    await user.click(screen.getByRole('button', { name: '保存并去选题' }))
    expect(await screen.findByText('标题不能为空')).toBeInTheDocument()
    expect(callsOf('POST', '/api/articles')).toHaveLength(0)
  })

  it('§7-5 拆解卡三态渲染（分析中/排队中/完成含缺层）', () => {
    const base = {
      onReanalyze: () => undefined,
      busy: false,
      error: null,
    }
    const { rerender } = render(
      <DeconstructCard mode="history" deconstruct={null} status="running" queued={false} {...base} />,
    )
    expect(screen.getByTestId('deconstruct-running')).toHaveTextContent('模型正在分析')

    rerender(<DeconstructCard mode="history" deconstruct={null} status="running" queued {...base} />)
    expect(screen.getByTestId('deconstruct-running')).toHaveTextContent('排队中')

    rerender(
      <DeconstructCard
        mode="competitor"
        status="done"
        queued={false}
        deconstruct={{
          mode: 'competitor',
          layers: { hook: '钩子句', structure: '总-分-总' },
          missing: ['evidence', 'conversion'],
          analyzed_at: '2026-12-13T10:00:00',
          model: 'glm-4.6',
        }}
        {...base}
      />,
    )
    expect(screen.getByTestId('layer-hook')).toHaveTextContent('钩子句')
    expect(screen.getByTestId('layer-evidence')).toHaveTextContent('未识别到该层')
    expect(screen.getByTestId('layer-evidence')).toHaveTextContent('低置信')
  })
})
