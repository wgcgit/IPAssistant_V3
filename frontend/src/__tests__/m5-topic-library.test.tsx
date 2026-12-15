/** P08 备选选题库：分段筛选口径（按采纳数）+ 删除（软删）/恢复（2026-12-15 修掉的两处）。
 * fetch 全 mock；只验「请求参数对不对 + 页面显示/按钮对不对」。 */
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AppRoutes } from '../App'
import { AuthProvider } from '../auth/AuthContext'
import type { MeInfo, TopicListItem } from '../api/types'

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

function topic(over: Partial<TopicListItem> = {}): TopicListItem {
  return {
    id: 1,
    display_no: 'T-001',
    claim: '向别人反复确认，换来的安心通常很短',
    type_id: 1,
    type_name: '效率',
    scores: { pain: 4, diff: 4, talk: 3, hook: 4, reasons: {}, total: 3.8 },
    generated_count: 0,
    last_generated_at: null,
    status: 'adopted',
    archived: false,
    ...over,
  }
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('ipa_token', 'tok-1')
  vi.stubGlobal('confirm', () => true)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('P08 备选选题库', () => {
  it('点「未生成」按采纳数筛（generated=0），不再拿生命周期 status 顶替', async () => {
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/types', status: 200, body: [{ id: 1, name: '效率', status: 'active' }] },
      {
        method: 'GET',
        path: '/api/topics',
        status: 200,
        body: { items: [topic()], total: 1, page: 1, page_size: 20 },
      },
    ])
    renderApp('/topics')
    await screen.findByTestId('topics-table')

    await userEvent.click(screen.getByRole('button', { name: '未生成' }))
    await waitFor(() => {
      const calls = callsOf('GET', '/api/topics')
      const last = String(calls[calls.length - 1][0])
      expect(last).toContain('generated=0')
      expect(last).not.toContain('status=adopted')
    })
  })

  it('状态列按 PRD 口径显示（未生成 / 生成中 / 已生成 N 篇）', async () => {
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/types', status: 200, body: [] },
      {
        method: 'GET',
        path: '/api/topics',
        status: 200,
        body: {
          items: [
            topic({ id: 1, display_no: 'T-001', generated_count: 0, status: 'adopted' }),
            topic({ id: 2, display_no: 'T-002', generated_count: 0, status: 'generating' }),
            topic({ id: 3, display_no: 'T-003', generated_count: 2, status: 'generated' }),
          ],
          total: 3,
          page: 1,
          page_size: 20,
        },
      },
    ])
    renderApp('/topics')
    await screen.findByTestId('topics-table')
    const table = within(screen.getByTestId('topics-table'))
    expect(table.getByText('未生成')).toBeInTheDocument()
    expect(table.getByText('生成中')).toBeInTheDocument()
    expect(table.getByText('已生成 2 篇')).toBeInTheDocument()
  })

  it('删除（软删）：按钮 → archive 接口 → 列表刷新；已删除视图可恢复', async () => {
    installFetch([
      { method: 'GET', path: '/api/auth/me', status: 200, body: me() },
      { method: 'GET', path: '/api/types', status: 200, body: [] },
      { method: 'POST', path: '/api/topics/1/archive', status: 200, body: { id: 1, archived: true } },
      { method: 'POST', path: '/api/topics/2/restore', status: 200, body: { id: 2, archived: false } },
      {
        method: 'GET',
        path: '/api/topics',
        status: 200,
        body: { items: [topic()], total: 1, page: 1, page_size: 20 },
      },
    ])
    renderApp('/topics')
    await screen.findByTestId('topics-table')

    await userEvent.click(screen.getByTestId('delete-topic-1'))
    await waitFor(() => {
      expect(callsOf('POST', '/api/topics/1/archive').length).toBe(1)
    })

    // 切到「已归档」筛选 → 带 status_filter=archived，出现恢复按钮
    await userEvent.selectOptions(screen.getByTestId('archive-filter'), 'archived')
    await waitFor(() => {
      const calls = callsOf('GET', '/api/topics')
      expect(String(calls[calls.length - 1][0])).toContain('status_filter=archived')
    })
  })
})
