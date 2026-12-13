/** P21 设置（M6 规格 §5）：三 tab——账号与安全 / 运行记录入口 / 用户管理（仅 admin）。
 * 内容口径统一在账号档案，本页不重复（规格拍板⑤⑥）。 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { FormEvent } from 'react'

import { api, ApiError } from '../api/client'
import type { AdminUser } from '../api/types'
import AppShell from '../components/AppShell'
import { useAuth } from '../auth/AuthContext'

const TABS = [
  { key: 'account', label: '账号与安全' },
  { key: 'runs', label: '运行记录' },
] as const

type TabKey = (typeof TABS)[number]['key'] | 'users'

export default function SettingsPage() {
  const { me } = useAuth()
  const isAdmin = me?.role === 'admin'
  const [tab, setTab] = useState<TabKey>('account')

  return (
    <AppShell title="设置">
      <h1 className="text-lg font-semibold text-ink">设置</h1>
      {/* 恰好 3 个 tab（非 admin 不渲染用户管理）；口径提示一行 */}
      <div className="mt-3 flex items-center gap-1 border-b border-line" data-testid="settings-tabs">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            className={`rounded-t px-4 py-2 text-sm ${
              tab === t.key ? 'border-b-2 border-primary font-medium text-primary' : 'text-sub hover:text-ink'
            }`}
            data-testid={`tab-${t.key}`}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
        {isAdmin && (
          <button
            type="button"
            className={`rounded-t px-4 py-2 text-sm ${
              tab === 'users' ? 'border-b-2 border-primary font-medium text-primary' : 'text-sub hover:text-ink'
            }`}
            data-testid="tab-users"
            onClick={() => setTab('users')}
          >
            用户管理
          </button>
        )}
      </div>
      <p className="mt-2 text-xs text-sub/70">
        禁用词、价值观底线等内容口径统一放在账号档案，本页不再重复。
      </p>

      {tab === 'account' && <AccountTab />}
      {tab === 'runs' && <RunsTab />}
      {tab === 'users' && isAdmin && <UsersTab />}
    </AppShell>
  )
}

function AccountTab() {
  const { me } = useAuth()
  const [oldPwd, setOldPwd] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (newPwd !== confirm) {
      setError('两次输入的新密码不一致')
      return
    }
    setBusy(true)
    try {
      await api.changePassword(oldPwd || undefined, newPwd)
      setToast('密码已修改，其它会话已下线')
      setOldPwd('')
      setNewPwd('')
      setConfirm('')
      window.setTimeout(() => setToast(''), 2500)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '修改失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-4 max-w-[560px] rounded border border-line bg-surface p-5 shadow-card" data-testid="account-tab">
      <div className="flex items-center gap-3">
        <span className="text-sm font-medium text-ink">{me?.username}</span>
        <span
          className={`rounded px-2 py-0.5 text-xs ${me?.role === 'admin' ? 'bg-primary/10 text-primary' : 'bg-bg text-sub'}`}
          data-testid="role-badge"
        >
          {me?.role === 'admin' ? 'admin' : 'user'}
        </span>
      </div>
      <p className="mt-2 text-xs text-sub">
        最近登录时间：{me?.last_login_at ? me.last_login_at.replace('T', ' ') : '—'}
      </p>

      <form className="mt-4 space-y-3" onSubmit={submit} data-testid="change-pwd-form">
        <p className="text-xs font-medium text-sub">修改密码（至少 10 位，且同时包含字母与数字）</p>
        <input
          type="password"
          className="w-full rounded border border-line px-3 py-2 text-sm"
          placeholder="旧密码"
          aria-label="旧密码"
          value={oldPwd}
          onChange={(e) => setOldPwd(e.target.value)}
        />
        <input
          type="password"
          className="w-full rounded border border-line px-3 py-2 text-sm"
          placeholder="新密码"
          aria-label="新密码"
          value={newPwd}
          onChange={(e) => setNewPwd(e.target.value)}
          required
        />
        <input
          type="password"
          className="w-full rounded border border-line px-3 py-2 text-sm"
          placeholder="确认新密码"
          aria-label="确认新密码"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          required
        />
        {error && (
          <p role="alert" className="text-sm text-danger" data-testid="pwd-error">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="rounded bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
          data-testid="change-pwd-btn"
        >
          修改密码
        </button>
      </form>
      <p className="mt-4 text-xs text-sub/70">首次登录已强制改密，初始密码不再可用，也不在任何页面出现。</p>
      {toast && (
        <div role="status" data-testid="toast" className="fixed bottom-6 right-6 rounded border border-success/30 bg-surface px-4 py-2 text-sm text-success shadow-card">
          {toast}
        </div>
      )}
    </section>
  )
}

function RunsTab() {
  const [total, setTotal] = useState<number | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .listRuns(1, 1)
      .then((out) => setTotal(out.total))
      .catch((err) => setError(err instanceof ApiError ? err.message : '加载失败'))
  }, [])

  return (
    <section className="mt-4 rounded border border-line bg-surface p-5 shadow-card" data-testid="runs-tab">
      <p className="text-sm text-ink">
        共 <span className="tabular-nums font-medium">{total ?? '…'}</span> 轮运行
        {error && <span className="ml-2 text-danger">{error}</span>}
      </p>
      <p className="mt-1 text-xs text-sub/70">运行详情（节点进度/产物/复用快照重跑）在运行记录页查看。</p>
      <Link to="/runs" className="mt-3 inline-block text-sm text-primary hover:underline" data-testid="go-runs-link">
        进入 →
      </Link>
    </section>
  )
}

function UsersTab() {
  const [users, setUsers] = useState<AdminUser[]>([])
  const [creating, setCreating] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<'admin' | 'user'>('user')
  const [createError, setCreateError] = useState('')
  const [patchError, setPatchError] = useState('')
  const [busy, setBusy] = useState(false)

  const reload = () =>
    api
      .listUsers()
      .then(setUsers)
      .catch(() => setUsers([]))

  useEffect(() => {
    void reload()
  }, [])

  const submitCreate = async (e: FormEvent) => {
    e.preventDefault()
    setCreateError('')
    setBusy(true)
    try {
      await api.createUser(username.trim(), password, role)
      setCreating(false)
      setUsername('')
      setPassword('')
      setRole('user')
      void reload()
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : '创建失败')
    } finally {
      setBusy(false)
    }
  }

  const toggle = (u: AdminUser) => {
    const next = u.status === 'active' ? 'disabled' : 'active'
    if (window.confirm(`确认${next === 'disabled' ? '停用' : '启用'}用户 ${u.username}？`)) {
      setPatchError('')
      api
        .patchUser(u.id, next)
        .then(reload)
        .catch((err) => setPatchError(err instanceof ApiError ? err.message : '操作失败'))
    }
  }

  return (
    <section className="mt-4 rounded border border-line bg-surface shadow-card" data-testid="users-tab">
      <div className="flex items-center justify-between px-4 py-3">
        <p className="text-sm font-medium text-ink">用户管理</p>
        <button
          type="button"
          className="rounded bg-primary px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
          data-testid="create-user-btn"
          onClick={() => setCreating(true)}
        >
          新建用户
        </button>
      </div>
      <table className="w-full text-sm" data-testid="users-table">
        <thead>
          <tr className="border-b border-line text-left text-xs text-sub">
            <th className="px-4 py-2 font-medium">用户名</th>
            <th className="px-4 py-2 font-medium">角色</th>
            <th className="px-4 py-2 font-medium">状态</th>
            <th className="px-4 py-2 font-medium">最近登录</th>
            <th className="px-4 py-2 text-right font-medium">档案完善度</th>
            <th className="px-4 py-2 font-medium">操作</th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id} className="border-b border-line/60 last:border-0">
              <td className="px-4 py-2.5 text-ink">{u.username}</td>
              <td className="px-4 py-2.5 text-sub">{u.role}</td>
              <td className="px-4 py-2.5">
                <span
                  className={`rounded px-2 py-0.5 text-xs ${
                    u.status === 'active' ? 'bg-success/10 text-success' : 'bg-lowconf/10 text-lowconf'
                  }`}
                >
                  {u.status === 'active' ? '启用' : '停用'}
                </span>
              </td>
              <td className="px-4 py-2.5 text-sub">{u.last_login_at ? u.last_login_at.replace('T', ' ') : '—'}</td>
              <td className="px-4 py-2.5 text-right tabular-nums text-sub">{Math.round(u.profile_completion * 100)}%</td>
              <td className="px-4 py-2.5 text-xs">
                <button type="button" className="text-primary hover:underline" onClick={() => toggle(u)}>
                  {u.status === 'active' ? '停用' : '启用'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {patchError && (
        <p role="alert" className="px-4 pb-2 text-xs text-danger" data-testid="patch-user-error">
          {patchError}
        </p>
      )}
      <p className="px-4 py-3 text-xs text-sub/70">一个用户对应一个账号档案，不设档案切换。</p>

      {creating && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/40" onClick={() => setCreating(false)}>
          <div
            className="w-[380px] rounded-lg border border-line bg-surface p-6 shadow-card"
            onClick={(e) => e.stopPropagation()}
            data-testid="create-user-modal"
          >
            <p className="text-base font-semibold text-ink">新建用户</p>
            <form className="mt-3 space-y-3" onSubmit={submitCreate}>
              <input
                className="w-full rounded border border-line px-3 py-2 text-sm"
                placeholder="用户名（3–50 位字母数字_.-）"
                aria-label="用户名"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
              <input
                type="password"
                className="w-full rounded border border-line px-3 py-2 text-sm"
                placeholder="初始密码（至少 10 位，且同时包含字母与数字）"
                aria-label="初始密码"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <select
                className="w-full rounded border border-line px-3 py-2 text-sm"
                aria-label="角色"
                value={role}
                onChange={(e) => setRole(e.target.value as 'admin' | 'user')}
              >
                <option value="user">user</option>
                <option value="admin">admin</option>
              </select>
              {createError && (
                <p role="alert" className="text-sm text-danger" data-testid="create-user-error">
                  {createError}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  className="rounded border border-line px-4 py-2 text-sm text-sub hover:bg-bg"
                  onClick={() => setCreating(false)}
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
                  data-testid="confirm-create-user"
                >
                  创建
                </button>
              </div>
            </form>
            <p className="mt-3 text-xs text-sub/70">新建用户首登强制改密。</p>
          </div>
        </div>
      )}
    </section>
  )
}
