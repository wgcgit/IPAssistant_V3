/** 统一 fetch 客户端：Bearer 注入；401 清态回登录；403 MUST_CHANGE_PWD 通知全局态。 */
import type { AdminUser, MeInfo, ProfileData, TokenOut } from './types'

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
      text = first?.msg ? `参数不合法：${first.msg}` : '参数不合法'
    } else {
      text = JSON.stringify(detail)
    }
    super(text)
    this.status = status
    this.code = code
    this.message = text
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {}
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const resp = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })

  if (resp.status === 401) {
    setToken(null)
    onUnauthorized?.()
    throw new ApiError(401, '未登录或会话已失效')
  }
  if (resp.status === 403) {
    const detail = await safeJson(resp)
    const err = new ApiError(403, detail)
    if (err.code === 'MUST_CHANGE_PWD') onMustChangePwd?.()
    throw err
  }
  if (!resp.ok) {
    throw new ApiError(resp.status, await safeJson(resp))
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
  listUsers: () => request<AdminUser[]>('GET', '/api/admin/users'),
  createUser: (username: string, password: string, role: 'admin' | 'user') =>
    request<AdminUser>('POST', '/api/admin/users', { username, password, role }),
  patchUser: (id: number, status: 'active' | 'disabled') =>
    request<AdminUser>('PATCH', `/api/admin/users/${id}`, { status }),
}
