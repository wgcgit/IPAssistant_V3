/** 统一 fetch 客户端：Bearer 注入；401 清态回登录；403 MUST_CHANGE_PWD 通知全局态。 */
import type {
  AdminUser,
  SummaryOut,
  ArticleDetail,
  ArticleListResponse,
  ArticleType,
  ArticleWriteBody,
  CollectionWishlist,
  MeInfo,
  ProfileData,
  RunDetail,
  RunListResponse,
  RunStartBody,
  RunStartOut,
  RunTopicsResponse,
  ScriptRunStartBody,
  RunArticlesResponse,
  RevisionOut,
  ArticleRefItem,
  SnapshotDetail,
  TokenOut,
  TopicDetail,
  TopicListResponse,
} from './types'

const TOKEN_KEY = 'ipa_token'

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

type UnauthorizedHandler = () => void
type MustChangeHandler = () => void

let onUnauthorized: UnauthorizedHandler | null = null
let onMustChangePwd: MustChangeHandler | null = null

export function setUnauthorizedHandler(fn: UnauthorizedHandler | null): void {
  onUnauthorized = fn
}
export function setMustChangePwdHandler(fn: MustChangeHandler | null): void {
  onMustChangePwd = fn
}

export class ApiError extends Error {
  status: number
  /** detail 为 {"code": "...", "message": "..."} 时的 code；纯文案时为 undefined */
  code?: string
  /** 人类可读文案：优先取 message，否则取整个 detail 的字符串形式 */
  message: string

  constructor(status: number, detail: unknown) {
    let code: string | undefined
    let text: string
    if (detail && typeof detail === 'object' && 'code' in detail) {
      const d = detail as { code: string; message?: string }
      code = d.code
      text = d.message ?? d.code
    } else if (typeof detail === 'string') {
      text = detail
    } else if (Array.isArray(detail)) {
      // FastAPI 422 校验错误数组
      const first = detail[0] as { msg?: string } | undefined
      const raw = first?.msg ?? ''
      // Pydantic 自定义校验器的英文前缀去掉，只留中文提示
      const msg = raw.replace(/^Value error,\s*/, '')
      text = msg ? `参数不合法：${msg}` : '参数不合法'
    } else {
      text = JSON.stringify(detail)
    }
    super(text)
    this.status = status
    this.code = code
    this.message = text
  }
}

// 子路径部署前缀（构建时给 VITE_BASE_PATH=/v3 → '/v3/api/...'；本地不给 = 空 = 不变）
const API_BASE = import.meta.env.VITE_BASE_PATH ?? ''

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {}
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const resp = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })

  // FastAPI 错误统一是 {detail: X} 信封——拆掉信封再给 ApiError
  const unwrapDetail = async (): Promise<unknown> => {
    const parsed = await safeJson(resp)
    if (parsed && typeof parsed === 'object' && 'detail' in parsed) {
      return (parsed as { detail: unknown }).detail
    }
    return parsed
  }

  if (resp.status === 401) {
    setToken(null)
    onUnauthorized?.()
    throw new ApiError(401, '未登录或会话已失效')
  }
  if (resp.status === 403) {
    const err = new ApiError(403, await unwrapDetail())
    if (err.code === 'MUST_CHANGE_PWD') onMustChangePwd?.()
    throw err
  }
  if (!resp.ok) {
    throw new ApiError(resp.status, await unwrapDetail())
  }
  if (resp.status === 204) return undefined as T
  return (await resp.json()) as T
}

async function safeJson(resp: Response): Promise<unknown> {
  try {
    return await resp.json()
  } catch {
    return resp.statusText
  }
}

export const api = {
  register: (username: string, password: string) =>
    request<TokenOut>('POST', '/api/auth/register', { username, password }),
  login: (username: string, password: string) =>
    request<TokenOut>('POST', '/api/auth/login', { username, password }),
  logout: () => request<{ ok: boolean }>('POST', '/api/auth/logout'),
  me: () => request<MeInfo>('GET', '/api/auth/me'),
  changePassword: (old_password: string | undefined, new_password: string) =>
    request<{ ok: boolean; must_change_pwd: boolean }>('POST', '/api/auth/change-password', {
      old_password,
      new_password,
    }),
  getProfile: () => request<ProfileData>('GET', '/api/profile'),
  putProfile: (data: ProfileData) => request<ProfileData>('PUT', '/api/profile', data),
  getSummary: () => request<SummaryOut>('GET', '/api/summary'),
  listUsers: () => request<AdminUser[]>('GET', '/api/admin/users'),
  createUser: (username: string, password: string, role: 'admin' | 'user') =>
    request<AdminUser>('POST', '/api/admin/users', { username, password, role }),
  patchUser: (id: number, status: 'active' | 'disabled') =>
    request<AdminUser>('PATCH', `/api/admin/users/${id}`, { status }),

  // ---- M2 语料库 ----
  listTypes: (status?: 'active') =>
    request<ArticleType[]>('GET', `/api/types${status ? `?status=${status}` : ''}`),
  createType: (name: string, remark: string) =>
    request<ArticleType>('POST', '/api/types', { name, remark }),
  patchType: (id: number, body: { name?: string; remark?: string; status?: 'active' | 'inactive' }) =>
    request<ArticleType>('PATCH', `/api/types/${id}`, body),
  deleteType: (id: number) => request<{ ok: boolean }>('DELETE', `/api/types/${id}`),

  listArticles: (params: {
    origin: 'history' | 'competitor' | 'generated'
    type_id?: number
    account?: string
    q?: string
    sort?: 'date' | 'words'
    include_archived?: boolean
    status_filter?: 'all' | 'active' | 'archived'
    page?: number
    page_size?: number
  }) => {
    const usp = new URLSearchParams({ origin: params.origin })
    if (params.type_id != null) usp.set('type_id', String(params.type_id))
    if (params.account) usp.set('account', params.account)
    if (params.q) usp.set('q', params.q)
    if (params.sort) usp.set('sort', params.sort)
    if (params.include_archived) usp.set('include_archived', '1')
    if (params.status_filter) usp.set('status_filter', params.status_filter)
    if (params.page) usp.set('page', String(params.page))
    if (params.page_size) usp.set('page_size', String(params.page_size))
    return request<ArticleListResponse>('GET', `/api/articles?${usp.toString()}`)
  },
  getArticle: (id: number) => request<ArticleDetail>('GET', `/api/articles/${id}`),
  createArticle: (body: ArticleWriteBody & { origin: 'history' | 'competitor' }) =>
    request<ArticleDetail>('POST', '/api/articles', body),
  updateArticle: (id: number, body: ArticleWriteBody) =>
    request<ArticleDetail>('PUT', `/api/articles/${id}`, body),
  deleteArticle: (id: number) => request<{ ok: boolean }>('DELETE', `/api/articles/${id}`),
  patchArticleStatus: (id: number, status: 'active' | 'archived') =>
    request<ArticleDetail>('PATCH', `/api/articles/${id}`, { status }),
  reanalyze: (id: number) =>
    request<{ status: string; queued: boolean }>('POST', `/api/articles/${id}/deconstruct`),

  // ---- M3 选题 Run ----
  startRun: (body: RunStartBody) => request<RunStartOut>('POST', '/api/runs', body),
  listRuns: (page = 1, page_size = 20) =>
    request<RunListResponse>('GET', `/api/runs?page=${page}&page_size=${page_size}`),
  getRun: (id: number) => request<RunDetail>('GET', `/api/runs/${id}`),
  cancelRun: (id: number) => request<{ id: number; status: string }>('POST', `/api/runs/${id}/cancel`),
  runTopics: (id: number) => request<RunTopicsResponse>('GET', `/api/runs/${id}/topics`),
  adoptAll: (id: number) => request<{ adopted: number }>('POST', `/api/runs/${id}/adopt-all`),
  adoptTopic: (id: number) => request<{ id: number; status: string }>('POST', `/api/topics/${id}/adopt`),
  rejectTopic: (id: number, reason: string) =>
    request<{ rejected: boolean }>('POST', `/api/topics/${id}/reject`, { reason }),
  listTopics: (params: { type_id?: number; status?: 'all' | 'adopted' | 'generating' | 'generated'; generated?: 0 | 1; status_filter?: 'all' | 'active' | 'archived'; q?: string; page?: number; page_size?: number }) => {
    const usp = new URLSearchParams()
    if (params.type_id != null) usp.set('type_id', String(params.type_id))
    if (params.status && params.status !== 'all') usp.set('status', params.status)
    if (params.generated != null) usp.set('generated', String(params.generated))
    if (params.status_filter) usp.set('status_filter', params.status_filter)
    if (params.q) usp.set('q', params.q)
    usp.set('page', String(params.page ?? 1))
    usp.set('page_size', String(params.page_size ?? 20))
    return request<TopicListResponse>('GET', `/api/topics?${usp.toString()}`)
  },
  archiveTopic: (id: number) => request<{ id: number; archived: boolean }>('POST', `/api/topics/${id}/archive`),
  restoreTopic: (id: number) => request<{ id: number; archived: boolean }>('POST', `/api/topics/${id}/restore`),
  getTopic: (id: number) => request<TopicDetail>('GET', `/api/topics/${id}`),
  listAccounts: () => request<{ items: string[] }>('GET', '/api/accounts'),
  getWishlist: () => request<CollectionWishlist>('GET', '/api/collection-wishlist'),

  // ---- M4 写稿 Run ----
  startScriptRun: (body: ScriptRunStartBody) =>
    request<RunStartOut>('POST', '/api/script-runs', body),
  claimChoice: (runId: number, claim: string) =>
    request<{ id: number; claim_chosen: string }>('POST', `/api/runs/${runId}/claim-choice`, { claim }),
  runArticles: (runId: number) =>
    request<RunArticlesResponse>('GET', `/api/runs/${runId}/articles`),
  adoptArticle: (id: number) =>
    request<{ id: number; status: string }>('POST', `/api/articles/${id}/adopt`),
  rejectArticle: (id: number, reason: string) =>
    request<{ rejected: boolean }>('POST', `/api/articles/${id}/reject`, { reason }),

  // ---- M5 备选库与发布回流 ----
  reviseArticle: (id: number, title: string, content: string) =>
    request<RevisionOut>('POST', `/api/articles/${id}/revisions`, { title, content }),
  publishArticle: (id: number) =>
    request<{ id: number; status: string }>('POST', `/api/articles/${id}/publish`),
  articleRefs: (id: number) =>
    request<{ items: ArticleRefItem[] }>('GET', `/api/articles/${id}/refs`),
  getSnapshot: (id: number) => request<SnapshotDetail>('GET', `/api/snapshots/${id}`),
  rerunRun: (id: number) => request<RunStartOut>('POST', `/api/runs/${id}/rerun`),
}
