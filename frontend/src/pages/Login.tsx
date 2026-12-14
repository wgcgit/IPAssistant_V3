/** P01 登录/注册（.stitch/designs/P01-0.png）：居中卡片、登录/注册切换。
 * M6 拍板⑦：登录成功落 /workbench；注册成功落 /profile（按钮文案「注册并进入档案」）。 */
import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Navigate } from 'react-router-dom'

import { ApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'

export default function Login() {
  const { me, loading, login, register } = useAuth()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // 本次会话里最后一次成功动作的模式：决定已登录后的落点（拍板⑦）
  const lastAction = useRef<'login' | 'register'>('login')

  if (!loading && me) {
    // 已登录（含未改密）交给全局守卫分流；落点按最后成功动作拆分
    return <Navigate to={lastAction.current === 'register' ? '/profile' : '/workbench'} replace />
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (mode === 'register') {
      // 前端预校验用户名（与后端同一字符集）——不发必然 422 的请求
      const name = username.trim()
      if (!/^[A-Za-z0-9_.+@-]{3,50}$/.test(name)) {
        setError('用户名只能包含字母、数字、下划线、点、减号、加号和 @（可直接用邮箱），长度 3–50 位')
        return
      }
    }
    setBusy(true)
    lastAction.current = mode
    try {
      if (mode === 'login') await login(username, password)
      else await register(username, password)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '请求失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg px-4">
      <div className="w-[400px] rounded-lg border border-line bg-surface p-8 shadow-card">
        <h1 className="text-xl font-bold text-ink">IPAssistant V3.0</h1>
        <p className="mt-1 text-sm text-sub">
          {mode === 'login' ? '登录您的创作者内容管理工作台' : '注册新的创作者内容管理工作台账号'}
        </p>
        <form className="mt-6 space-y-4" onSubmit={submit}>
          <div>
            <label className="block text-sm text-ink" htmlFor="username">
              用户名
            </label>
            <input
              id="username"
              className="mt-1 w-full rounded border border-line px-3 py-2 text-sm focus:border-primary focus:outline-none"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
            />
          </div>
          <div>
            <label className="block text-sm text-ink" htmlFor="password">
              密码
            </label>
            <input
              id="password"
              type="password"
              className="mt-1 w-full rounded border border-line px-3 py-2 text-sm focus:border-primary focus:outline-none"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
            />
            {mode === 'register' && (
              <p className="mt-1 text-xs text-sub">用户名 3–50 位，可用字母、数字 _ . - + @（可直接用邮箱）；密码至少 10 位且含字母与数字</p>
            )}
          </div>
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded bg-primary py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            {busy ? '提交中…' : mode === 'login' ? '登录' : '注册并进入档案'}
          </button>
        </form>
        <div className="mt-4 text-center text-sm">
          {mode === 'login' ? (
            <span className="text-sub">
              还没有账号？
              <button
                type="button"
                className="ml-1 text-primary hover:underline"
                onClick={() => {
                  setMode('register')
                  setError('')
                }}
              >
                注册
              </button>
            </span>
          ) : (
            <span className="text-sub">
              已有账号？
              <button
                type="button"
                className="ml-1 text-primary hover:underline"
                onClick={() => {
                  setMode('login')
                  setError('')
                }}
              >
                登录
              </button>
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
