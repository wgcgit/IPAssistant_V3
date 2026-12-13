/** M6 前端用例（规格 §7 前端）：P00 工作台/P21 设置/P20 低置信灰标/路由落点。fetch 全 mock。 */
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AppRoutes } from '../App'
import { AuthProvider } from '../auth/AuthContext'
import type { MeInfo, RunListItem, SummaryOut } from '../api/types'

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
    const body = typeof hit.body === 'function' ? (hit.body as () => unknown)() : hit.body
    return new Response(JSON.stringify(body), {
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

const SUMMARY: SummaryOut = {
  account: 'alice',
  track: 'AI 效率工具',
  speed_wpm: 280,
  profile_updated_at: '2026-12-13T10:00:00',
  pending_topic_cards: 12,
  pending_topic_run_id: 9,
  pending_drafts: 4,
  pending_draft_run_id: 10,
  low_confidence_runs: 2,
  corpus: { competitor: 2, history: 5, types: 3, unpublished_backup: 1 },
}

const SUMMARY_EMPTY: SummaryOut = {
  account: 'alice',
  track: '',
  speed_wpm: 260,
  profile_updated_at: '2026-12-13T10:00:00',
  pending_topic_cards: 0,
  pending_topic_run_id: null,
  pending_drafts: 0,
  pending_draft_run_id: null,
  low_confidence_runs: 0,
  corpus: { competitor: 0, history: 0, types: 0, unpublished_backup: 0 },
}

function runRow(id: number, kind: 'topic' | 'script', status: RunListItem['status'], lowconf: boolean): RunListItem {
  return {
    id,
    kind,
    status,
    low_confidence: lowconf,
    error_code: null,
    started_at: '2026-12-13T10:00:00',
    finished_at: '2026-12-13T10:03:00',
    token_usage: 12000,
    progress: { done: 8, total: 8 },
    node_statuses: ['success'],
  }
}

const USERS = [
  { id: 1, username: 'admin', role: 'admin', status: 'active', must_change_pwd: false, profile_completion: 1, last_login_at: '2026-12-13T09:00:00' },
  { id: 2, username: 'bob', role: 'user', status: 'active', must_change_pwd: false, profile_completion: 0.29, last_login_at: null },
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

describe('M6 前端', () => {
  it('§6-1 P00：三待办卡数字/0 灰态/点击带 id；摘要条四组键值', async () => {
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/summary', status: 200, body: SUMMARY },
      { method: 'GET', path: '/api/runs?', status: 200, body: { items: [], total: 0, page: 1, page_size: 8 } },
    ])
    renderApp('/workbench')
    await screen.findByTestId('summary-strip')
    // 摘要条四组键值
    expect(screen.getByTestId('summary-strip')).toHaveTextContent('账号 alice')
    expect(screen.getByTestId('summary-strip')).toHaveTextContent('AI 效率工具')
    expect(screen.getByTestId('summary-strip')).toHaveTextContent('280')
    expect(screen.getByTestId('summary-strip')).toHaveTextContent('12-13')
    // 三卡数字
    expect(screen.getByTestId('todo-topics')).toHaveTextContent('12')
    expect(screen.getByTestId('todo-drafts')).toHaveTextContent('4')
    expect(screen.getByTestId('todo-lowconf')).toHaveTextContent('2')
    // 点击带 id（拍板③）
    const topicLink = screen.getByTestId('todo-topics').closest('a')
    expect(topicLink).toHaveAttribute('href', '/workbench/topic/review/9')
    expect(screen.getByTestId('todo-drafts').closest('a')).toHaveAttribute('href', '/workbench/script/review/10')
    expect(screen.getByTestId('todo-lowconf').closest('a')).toHaveAttribute('href', '/runs')

    // 0 灰态：无链接包裹、副文案「暂无」
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/summary', status: 200, body: { ...SUMMARY, pending_topic_cards: 0, pending_topic_run_id: null } },
      { method: 'GET', path: '/api/runs?', status: 200, body: { items: [], total: 0, page: 1, page_size: 8 } },
    ])
    cleanup()
    renderApp('/workbench')
    await screen.findByTestId('summary-strip')
    const topicsCard = screen.getByTestId('todo-topics')
    expect(topicsCard).toHaveTextContent('暂无')
    expect(topicsCard.closest('a')).toBeNull()
  })

  it('§6-2 P00：语料体检 <3 标黄；空态专属引导行+高亮按钮；最近运行行点击带 ?run=', async () => {
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/summary', status: 200, body: SUMMARY },
      { method: 'GET', path: '/api/runs?', status: 200, body: { items: [runRow(9, 'topic', 'success', false), runRow(10, 'script', 'partial', true)], total: 2, page: 1, page_size: 8 } },
    ])
    renderApp('/workbench')
    await screen.findByTestId('recent-runs')
    // 竞品 2 <3 → 标黄 + 提示
    const comp = screen.getByTestId('health-competitor')
    expect(comp).toHaveTextContent('建议至少 3 篇')
    expect(comp.className).toContain('bg-unpub')
    // 空态引导不出现（语料非全 0）
    expect(screen.queryByTestId('empty-guide')).not.toBeInTheDocument()
    // 最近运行行 → /runs?run={id}
    expect(screen.getByTestId('recent-run-9').closest('a')).toHaveAttribute('href', '/runs?run=9')
    expect(screen.getByTestId('view-all-runs')).toHaveAttribute('href', '/runs')
    // 低置信行灰标（拍板③：P20 落地可寻）
    expect(screen.getByText('低置信')).toBeInTheDocument()

    // 空态：三卡全 0 且语料全 0 → 引导行 + 去填账号档案；track="" → 摘要条引导
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/summary', status: 200, body: SUMMARY_EMPTY },
      { method: 'GET', path: '/api/runs?', status: 200, body: { items: [], total: 0, page: 1, page_size: 8 } },
    ])
    cleanup()
    renderApp('/workbench')
    await screen.findByTestId('summary-strip')
    expect(screen.getByTestId('no-profile-hint')).toHaveTextContent('还没填档案')
    expect(screen.getByTestId('empty-guide')).toHaveTextContent('先填账号档案 → 再投喂 3 篇竞品文章')
    expect(screen.getByTestId('go-profile-btn')).toHaveAttribute('href', '/profile')
  })

  it('§6-3 P21：非 admin 两 tab；改密 422 透传与成功 toast；运行记录摘要进入', async () => {
    const user = userEvent.setup()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/runs?', status: 200, body: { items: [], total: 7, page: 1, page_size: 1 } },
    ])
    renderApp('/settings')
    await screen.findByTestId('settings-tabs')
    expect(screen.getByTestId('tab-account')).toBeInTheDocument()
    expect(screen.getByTestId('tab-runs')).toBeInTheDocument()
    expect(screen.queryByTestId('tab-users')).not.toBeInTheDocument() // 非 admin 不渲染
    expect(screen.getByText(/内容口径统一放在账号档案/)).toBeInTheDocument()

    // 改密：两次新密码不一致 → 前端拦截
    await user.type(screen.getByLabelText('旧密码'), 'Passw0rd123')
    await user.type(screen.getByLabelText('新密码'), 'NewPassw0rd123')
    await user.type(screen.getByLabelText('确认新密码'), 'Different123')
    await user.click(screen.getByTestId('change-pwd-btn'))
    expect(screen.getByTestId('pwd-error')).toHaveTextContent('两次输入的新密码不一致')
    expect(callsOf('POST', '/api/auth/change-password')).toHaveLength(0)

    // 422（旧密码错，后端无 401 分支）→ 透传
    await user.clear(screen.getByLabelText('确认新密码'))
    await user.type(screen.getByLabelText('确认新密码'), 'NewPassw0rd123')
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'POST', path: '/api/auth/change-password', status: 422, body: { detail: '旧密码不正确' } },
    ])
    await user.click(screen.getByTestId('change-pwd-btn'))
    expect(await screen.findByTestId('pwd-error')).toHaveTextContent('旧密码不正确')
    await waitFor(() => expect(callsOf('POST', '/api/auth/change-password')).toHaveLength(1))

    // 成功 → toast
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'POST', path: '/api/auth/change-password', status: 200, body: { ok: true, must_change_pwd: false } },
      { method: 'GET', path: '/api/runs?', status: 200, body: { items: [], total: 7, page: 1, page_size: 1 } },
    ])
    await user.click(screen.getByTestId('change-pwd-btn'))
    expect(await screen.findByTestId('toast')).toHaveTextContent('密码已修改，其它会话已下线')

    // 运行记录 tab：摘要 + 进入链接
    await user.click(screen.getByTestId('tab-runs'))
    expect(await screen.findByTestId('go-runs-link')).toHaveAttribute('href', '/runs')
    expect(screen.getByTestId('runs-tab')).toHaveTextContent('7')
  })

  it('§6-4 P21 用户管理（admin）：表格/新建 409 透传/停用 confirm', async () => {
    const user = userEvent.setup()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me({ username: 'admin', role: 'admin' }) },
      { method: 'GET', path: '/api/admin/users', status: 200, body: USERS },
      { method: 'GET', path: '/api/runs?', status: 200, body: { items: [], total: 0, page: 1, page_size: 1 } },
    ])
    renderApp('/settings')
    await screen.findByTestId('tab-users')
    await user.click(screen.getByTestId('tab-users'))
    await screen.findByTestId('users-table')
    expect(screen.getByText('bob')).toBeInTheDocument()
    expect(screen.getByText('档案完善度')).toBeInTheDocument()

    // 新建用户弹层：409 重名透传（表单内红字）
    await user.click(screen.getByTestId('create-user-btn'))
    await user.type(screen.getByLabelText('用户名'), 'bob')
    await user.type(screen.getByLabelText('初始密码'), 'Passw0rd123')
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me({ username: 'admin', role: 'admin' }) },
      { method: 'POST', path: '/api/admin/users', status: 409, body: { detail: '同名用户已存在' } },
    ])
    await user.click(screen.getByTestId('confirm-create-user'))
    expect(await screen.findByTestId('create-user-error')).toHaveTextContent('同名用户已存在')

    // 停用：confirm 取消 → 不发 PATCH；确认 → 发
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await user.click(screen.getAllByRole('button', { name: '停用' })[0])
    expect(confirmSpy).toHaveBeenCalled()
    expect(callsOf('PATCH', '/api/admin/users/')).toHaveLength(0)
    confirmSpy.mockReturnValue(true)
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me({ username: 'admin', role: 'admin' }) },
      { method: 'GET', path: '/api/admin/users', status: 200, body: USERS },
      { method: 'PATCH', path: '/api/admin/users/', status: 200, body: { ...USERS[1], status: 'disabled' } },
    ])
    await user.click(screen.getAllByRole('button', { name: '停用' })[0])
    await waitFor(() => expect(callsOf('PATCH', '/api/admin/users/')).toHaveLength(1))
  })

  it('§6-5 P20 低置信灰标 + 路由落点（/ 与 * → 工作台；登录 /workbench、注册 /profile）', async () => {
    const user = userEvent.setup()
    // P20 低置信灰标
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/runs?', status: 200, body: { items: [runRow(9, 'topic', 'success', false), runRow(10, 'script', 'partial', true)], total: 2, page: 1, page_size: 20 } },
    ])
    renderApp('/runs')
    await screen.findByTestId('runs-table')
    expect(screen.getByTestId('run-lowconf-10')).toBeInTheDocument()
    expect(screen.queryByTestId('run-lowconf-9')).not.toBeInTheDocument()
    cleanup()

    // / 与 * 兜底 → 工作台
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/summary', status: 200, body: SUMMARY },
      { method: 'GET', path: '/api/runs?', status: 200, body: { items: [], total: 0, page: 1, page_size: 8 } },
    ])
    renderApp('/')
    await screen.findByTestId('summary-strip')
    cleanup()
    renderApp('/no-such-page')
    await screen.findByTestId('summary-strip')
    cleanup()

    // 登录成功 → /workbench
    localStorage.clear()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: () => (localStorage.getItem('ipa_token') ? me() : { detail: '未登录' }) },
      { method: 'POST', path: '/api/auth/login', status: 200, body: { token: 'tok-2', token_type: 'bearer', username: 'alice', role: 'user', must_change_pwd: false } },
      { method: 'GET', path: '/api/summary', status: 200, body: SUMMARY },
      { method: 'GET', path: '/api/runs?', status: 200, body: { items: [], total: 0, page: 1, page_size: 8 } },
    ])
    renderApp('/login')
    await user.type(screen.getByLabelText('用户名'), 'alice')
    await user.type(screen.getByLabelText('密码'), 'Passw0rd123')
    await user.click(screen.getByRole('button', { name: '登录', exact: true }))
    expect(await screen.findByTestId('summary-strip')).toBeInTheDocument()
    cleanup()

    // 注册成功 → /profile
    localStorage.clear()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: () => (localStorage.getItem('ipa_token') ? me({ username: 'newbie' }) : { detail: '未登录' }) },
      { method: 'POST', path: '/api/auth/register', status: 200, body: { token: 'tok-3', token_type: 'bearer', username: 'newbie', role: 'user', must_change_pwd: false } },
      { method: 'GET', path: '/api/profile', status: 200, body: { track: '', audience: '', positioning: '', boundary: { text: '', tags: [] }, language_habits: { text: '', tags: [] }, banned_words: [], values_bottomline: '', sensitive_topics: [], speed_wpm: 260, max_sentence_len: 30, series_hooks: '' } },
    ])
    renderApp('/login')
    await user.click(screen.getByRole('button', { name: '注册', exact: true }))
    await user.type(screen.getByLabelText('用户名'), 'newbie')
    await user.type(screen.getByLabelText('密码'), 'Passw0rd123')
    await user.click(screen.getByRole('button', { name: '注册', exact: true }))
    await waitFor(() => expect(screen.getByTestId('profile-form')).toBeInTheDocument())
  })
})
