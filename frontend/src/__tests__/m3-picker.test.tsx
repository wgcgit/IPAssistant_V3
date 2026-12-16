/** P12 竞品选择器优化（2026-12-14）：服务端分页（每页 10 篇）+ 对标账号下拉筛选
 *  + 标题/账号模糊搜索 + 已选竞品顶部标签（× 取消后列表复选框同步变未选）。
 * fetch 全 mock：/api/articles 按 account/q/page/page_size 真实分页返回。 */
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AppRoutes } from '../App'
import { AuthProvider } from '../auth/AuthContext'

const ACCOUNTS = ['对手号0', '对手号1', '对手号2']

// 25 篇竞品（3 个账号）；标题里带「焦虑」的用于验证模糊搜索
const ALL = Array.from({ length: 25 }, (_, i) => ({
  id: 100 + i,
  origin: 'competitor' as const,
  type_id: 1,
  type_name: '效率',
  title: i % 3 === 0 ? `焦虑主题竞品${i}` : `普通竞品${i}`,
  published_date: '2026-01-10',
  word_count: 300,
  est_duration_sec: 69,
  usage_count: 0,
  status: 'active',
  account_name: ACCOUNTS[i % 3],
  source_url: '',
  metrics: {},
  deconstruct_missing: [],
  low_confidence: false,
}))

let fetchMock: ReturnType<typeof vi.fn>

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch() {
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    const path = url.pathname
    const method = (init?.method ?? 'GET').toUpperCase()
    if (path === '/api/auth/me') {
      return json(200, {
        username: 'alice',
        role: 'user',
        status: 'active',
        must_change_pwd: false,
        profile_completion: 1,
        last_login_at: null,
      })
    }
    if (path === '/api/types') {
      return json(200, [{ id: 1, name: '效率', remark: '', status: 'active', usage_count: 2 }])
    }
    if (path === '/api/accounts') return json(200, { items: ACCOUNTS })
    if (path === '/api/articles') {
      const q = url.searchParams.get('q') ?? ''
      const account = url.searchParams.get('account') ?? ''
      const page = Number(url.searchParams.get('page') ?? '1')
      const pageSize = Number(url.searchParams.get('page_size') ?? '10')
      const matched = ALL.filter(
        (a) =>
          (!account || a.account_name === account) &&
          (!q || a.title.includes(q) || a.account_name.includes(q)),
      )
      return json(200, {
        items: matched.slice((page - 1) * pageSize, page * pageSize),
        total: matched.length,
        page,
        page_size: pageSize,
      })
    }
    throw new Error(`未 mock 的请求: ${method} ${url.toString()}`)
  })
  vi.stubGlobal('fetch', fetchMock)
}

function articleCalls() {
  return fetchMock.mock.calls
    .map(([input]) => decodeURIComponent(String(input)))
    .filter((u) => u.includes('/api/articles'))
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

describe('P12 竞品选择器优化', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('ipa_token', 'tok-1')
    installFetch()
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('§A 分页：每页 10 篇，可翻页并按页号回查', async () => {
    const user = userEvent.setup()
    renderApp('/workbench/topic')
    await screen.findByTestId('comp-list')

    // 首页 10 条
    const boxes = screen.getAllByRole('checkbox', { name: /竞品 / })
    expect(boxes).toHaveLength(10)
    expect(screen.getByTestId('comp-total')).toHaveTextContent('共 25 篇')
    expect(screen.getByTestId('comp-page-info')).toHaveTextContent('第 1 / 3 页')

    // 翻到第 2 页
    await user.click(screen.getByTestId('comp-next'))
    await waitFor(() => expect(screen.getByTestId('comp-page-info')).toHaveTextContent('第 2 / 3 页'))
    expect(screen.getAllByRole('checkbox', { name: /竞品 / })).toHaveLength(10)
    expect(articleCalls().some((u) => u.includes('page=2') && u.includes('page_size=10'))).toBe(true)

    // 第 3 页（末页 5 篇）→ 下一页禁用
    await user.click(screen.getByTestId('comp-next'))
    await waitFor(() => expect(screen.getByTestId('comp-page-info')).toHaveTextContent('第 3 / 3 页'))
    expect(screen.getAllByRole('checkbox', { name: /竞品 / })).toHaveLength(5)
    expect(screen.getByTestId('comp-next')).toBeDisabled()

    // 回到首页（上一页点两次）→ 上一页禁用
    await user.click(screen.getByTestId('comp-prev'))
    await waitFor(() => expect(screen.getByTestId('comp-page-info')).toHaveTextContent('第 2 / 3 页'))
    await user.click(screen.getByTestId('comp-prev'))
    await waitFor(() => expect(screen.getByTestId('comp-page-info')).toHaveTextContent('第 1 / 3 页'))
    expect(screen.getByTestId('comp-prev')).toBeDisabled()
  })

  it('§B 对标账号下拉：筛选待选竞品列表并回传 account 参数', async () => {
    const user = userEvent.setup()
    renderApp('/workbench/topic')
    await screen.findByTestId('comp-list')

    await user.selectOptions(screen.getByTestId('comp-account-filter'), '对手号1')
    await waitFor(() =>
      expect(articleCalls().some((u) => u.includes('account=') && u.includes('对手号1'))).toBe(true),
    )
    await waitFor(() => expect(screen.getByTestId('comp-total')).toHaveTextContent('共 8 篇'))
    const labels = screen.getAllByRole('checkbox', { name: /竞品 / })
    expect(labels).toHaveLength(8)
    // 2026-12-16 主理人口径：本轮口径里的「对标账号（只读）」已去掉 ⇒ 不再有回显块
    expect(screen.queryByTestId('account-echo')).not.toBeInTheDocument()
  })

  it('§C 搜索框：模糊查找筛选竞品列表', async () => {
    const user = userEvent.setup()
    renderApp('/workbench/topic')
    await screen.findByTestId('comp-list')

    await user.type(screen.getByTestId('comp-search'), '焦虑')
    await waitFor(() => expect(articleCalls().some((u) => u.includes('q=焦虑'))).toBe(true), {
      timeout: 2000,
    })
    await waitFor(() => expect(screen.getByTestId('comp-total')).toHaveTextContent('共 9 篇'))
    const titles = screen.getAllByRole('checkbox', { name: /竞品/ }).map((el) => el.getAttribute('aria-label'))
    expect(titles.every((t) => (t ?? '').includes('焦虑'))).toBe(true)
  })

  it('§D 已选标签：多选进标签行，× 取消后列表复选框同步变未选', async () => {
    const user = userEvent.setup()
    renderApp('/workbench/topic')
    await screen.findByTestId('comp-list')

    // 勾两篇
    await user.click(screen.getByLabelText('竞品 普通竞品1'))
    await user.click(screen.getByLabelText('竞品 普通竞品2'))

    // 顶部标签行出现两个标签
    await waitFor(() => expect(screen.getByTestId('selected-tags')).toBeInTheDocument())
    expect(screen.getByTestId('selected-tag-101')).toHaveTextContent('普通竞品1')
    expect(screen.getByTestId('selected-tag-102')).toHaveTextContent('普通竞品2')

    // 列表复选框同步为已选
    expect(screen.getByLabelText('竞品 普通竞品1')).toBeChecked()
    expect(screen.getByLabelText('竞品 普通竞品2')).toBeChecked()

    // × 取消其中一篇
    await user.click(screen.getByTestId('remove-tag-101'))
    await waitFor(() => expect(screen.queryByTestId('selected-tag-101')).not.toBeInTheDocument())
    expect(screen.getByTestId('selected-tag-102')).toBeInTheDocument()
    expect(screen.getByLabelText('竞品 普通竞品1')).not.toBeChecked()
    expect(screen.getByLabelText('竞品 普通竞品2')).toBeChecked()
  })

  it('§E 跨页/跨筛选保留已选，标签仍可取消', async () => {
    const user = userEvent.setup()
    renderApp('/workbench/topic')
    await screen.findByTestId('comp-list')

    await user.click(screen.getByLabelText('竞品 普通竞品1'))
    await waitFor(() => expect(screen.getByTestId('selected-tag-101')).toBeInTheDocument())

    // 翻页后已选标签仍在
    await user.click(screen.getByTestId('comp-next'))
    await waitFor(() => expect(screen.getByTestId('comp-page-info')).toHaveTextContent('第 2 / 3 页'))
    expect(screen.getByTestId('selected-tag-101')).toBeInTheDocument()

    // 换筛选后已选标签仍在，且仍可取消
    await user.selectOptions(screen.getByTestId('comp-account-filter'), '对手号1')
    await waitFor(() => expect(screen.getByTestId('comp-total')).toHaveTextContent('共 8 篇'))
    expect(screen.getByTestId('selected-tag-101')).toBeInTheDocument()
    await user.click(screen.getByTestId('remove-tag-101'))
    await waitFor(() => expect(screen.queryByTestId('selected-tag-101')).not.toBeInTheDocument())
  })
})
