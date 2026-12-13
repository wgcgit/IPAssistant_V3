/** M1 前端用例（规格 §5 前端 1–5）。fetch 全 mock，不依赖后端。 */
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AppRoutes } from '../App'
import { AuthProvider } from '../auth/AuthContext'
import type { MeInfo, ProfileData } from '../api/types'

const EMPTY_PROFILE: ProfileData = {
  track: '',
  audience: '',
  positioning: '',
  boundary: { text: '', tags: [] },
  language_habits: { text: '', tags: [] },
  banned_words: [],
  values_bottomline: '',
  sensitive_topics: [],
  speed_wpm: 260,
  max_sentence_len: 30,
  series_hooks: '',
}

const FILLED_PROFILE: ProfileData = {
  track: 'AI 工具实测',
  audience: '职场人',
  positioning: '只讲实测',
  boundary: { text: '不聊政治', tags: ['政治'] },
  language_habits: { text: '口语化', tags: ['口语'] },
  banned_words: ['震惊'],
  values_bottomline: '不夸大',
  sensitive_topics: ['医疗'],
  speed_wpm: 280,
  max_sentence_len: 25,
  series_hooks: '',
}

function me(overrides: Partial<MeInfo> = {}): MeInfo {
  return {
    username: 'admin',
    role: 'admin',
    status: 'active',
    must_change_pwd: false,
    profile_completion: 1.0,
    last_login_at: null,
    ...overrides,
  }
}

type Handler = { method: string; path: string; status: number; body: unknown }
const handlers: Handler[] = []
let fetchMock: ReturnType<typeof vi.fn>

function installFetch(list: Handler[]) {
  handlers.splice(0, handlers.length, ...list)
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    const hit = handlers.find((h) => h.method === method && url.endsWith(h.path))
    if (!hit) {
      throw new Error(`未 mock 的请求: ${method} ${url}`)
    }
    return new Response(JSON.stringify(hit.body), {
      status: hit.status,
      headers: { 'Content-Type': 'application/json' },
    })
  })
  vi.stubGlobal('fetch', fetchMock)
}

function callsOf(method: string, path: string) {
  return fetchMock.mock.calls.filter(
    ([input, init]) =>
      String(input).endsWith(path) && (init?.method ?? 'GET').toUpperCase() === method,
  )
}

function renderApp(at = '/profile') {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={[at]}>
        <AppRoutes />
      </MemoryRouter>
    </AuthProvider>,
  )
}

async function loginAs(
  user: ReturnType<typeof userEvent.setup>,
  meInfo: MeInfo,
  profile: ProfileData = EMPTY_PROFILE,
) {
  installFetch([
    {
      method: 'POST',
      path: '/api/auth/login',
      status: 200,
      body: {
        token: 'tok-1',
        token_type: 'bearer',
        username: meInfo.username,
        role: meInfo.role,
        must_change_pwd: meInfo.must_change_pwd,
      },
    },
    { method: 'GET', path: '/api/auth/me', status: 200, body: meInfo },
    { method: 'GET', path: '/api/profile', status: 200, body: profile },
  ])
  await user.type(screen.getByLabelText('用户名'), 'admin')
  await user.type(screen.getByLabelText('密码'), 'admin123456789')
  await user.click(screen.getByRole('button', { name: '登录' }))
  await waitFor(() => {
    // 改密层（must_change_pwd）或业务壳（正常）任一出现即登录完成
    expect(screen.queryByTestId('pwd-gate') ?? screen.queryByTestId('account-block')).toBeTruthy()
  })
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('M1 前端', () => {
  it('§5-1 未登录访问 /profile → 跳 /login', async () => {
    installFetch([])
    renderApp('/profile')
    expect(await screen.findByText('登录您的创作者内容管理工作台')).toBeInTheDocument()
    expect(screen.queryByTestId('profile-form')).not.toBeInTheDocument()
  })

  it('§5-2 登录成功带 must_change_pwd=true → 只渲染改密层、无关闭入口', async () => {
    const user = userEvent.setup()
    renderApp('/login')
    await loginAs(user, me({ must_change_pwd: true, profile_completion: 0.29 }))
    const gate = await screen.findByTestId('pwd-gate')
    expect(gate).toBeInTheDocument()
    expect(screen.getByText('首次登录请修改密码')).toBeInTheDocument()
    // 业务页不可渲染
    expect(screen.queryByText('账号基本口径')).not.toBeInTheDocument()
    // 无关闭入口：只有「修改后继续」一个按钮
    const buttons = gate.querySelectorAll('button')
    expect(buttons).toHaveLength(1)
    expect(buttons[0].textContent).toBe('修改后继续')
  })

  it('§5-3 P02 必填空提交被拦截并定位', async () => {
    const user = userEvent.setup()
    // M6 拍板⑦：登录成功落 /workbench，不再回档案页——本用例带 token 直入 /profile
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/profile', status: 200, body: EMPTY_PROFILE },
    ])
    localStorage.setItem('ipa_token', 'tok-1')
    renderApp('/profile')
    await screen.findByTestId('profile-form')
    await user.clear(screen.getByLabelText('赛道/领域'))
    await user.clear(screen.getByLabelText('目标人群'))
    await user.clear(screen.getByLabelText('账号定位与差异化'))
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByText('赛道/领域不能为空')).toBeInTheDocument()
    expect(screen.getByText('目标人群不能为空')).toBeInTheDocument()
    expect(screen.getByText('账号定位与差异化不能为空')).toBeInTheDocument()
    expect(screen.getByText(/内容边界需填写/)).toBeInTheDocument()
    expect(callsOf('PUT', '/api/profile')).toHaveLength(0) // 未发出请求
  })

  it('§5-4 元素断言：侧栏无档案切换/新建入口；P02 无档案名输入、无版本历史', async () => {
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/profile', status: 200, body: EMPTY_PROFILE },
    ])
    localStorage.setItem('ipa_token', 'tok-1')
    renderApp('/profile')
    await screen.findByTestId('profile-form')
    // 1:1 口径：不存在档案切换与新建档案入口
    expect(screen.queryByText('新建档案')).not.toBeInTheDocument()
    expect(screen.queryByText('切换档案')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('档案名')).not.toBeInTheDocument()
    expect(screen.queryByText('版本历史')).not.toBeInTheDocument()
    // 侧栏账号块：用户名兜底 + @用户名
    expect(screen.getByTestId('account-block')).toHaveTextContent('admin@admin')
  })

  it('§5-5 PUT 全量语义：只填部分必填被前端拦截，不发必然 422 的请求', async () => {
    const user = userEvent.setup()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/profile', status: 200, body: EMPTY_PROFILE },
    ])
    localStorage.setItem('ipa_token', 'tok-1')
    renderApp('/profile')
    await screen.findByTestId('profile-form')
    // 只填赛道，其余必填留空
    await user.type(screen.getByLabelText('赛道/领域'), 'AI 工具实测')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByText('目标人群不能为空')).toBeInTheDocument()
    expect(callsOf('PUT', '/api/profile')).toHaveLength(0)
  })

  it('§5-补充 填写完整后保存成功 → PUT 发出且 toast 展示', async () => {
    const user = userEvent.setup()
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/profile', status: 200, body: EMPTY_PROFILE },
      { method: 'PUT', path: '/api/profile', status: 200, body: FILLED_PROFILE },
    ])
    localStorage.setItem('ipa_token', 'tok-1')
    renderApp('/profile')
    await screen.findByTestId('profile-form')
    await user.type(screen.getByLabelText('赛道/领域'), 'AI 工具实测')
    await user.type(screen.getByLabelText('目标人群'), '职场人')
    await user.type(screen.getByLabelText('账号定位与差异化'), '只讲实测')
    await user.type(screen.getByLabelText('内容边界说明'), '不聊政治')
    await user.type(screen.getByLabelText('语言习惯说明'), '口语化')
    await user.click(screen.getByRole('button', { name: '保存' }))
    expect(await screen.findByTestId('save-toast')).toHaveTextContent('已保存账号档案配置')
    expect(callsOf('PUT', '/api/profile')).toHaveLength(1)
  })
})
