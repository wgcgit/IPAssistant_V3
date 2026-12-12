/** 首登强制改密层（P01-1）：无关闭入口；新密码 + 确认；成功后回到业务界面。 */
import { useState } from 'react'
import type { FormEvent } from 'react'

import { api, ApiError } from '../api/client'
import { useAuth } from './AuthContext'

function strengthHint(pwd: string): { text: string; cls: string } {
  if (!pwd) return { text: '未输入', cls: 'text-sub' }
  const checks = [pwd.length >= 10, /[A-Za-z]/.test(pwd), /\d/.test(pwd)]
  const passed = checks.filter(Boolean).length
  if (passed === 3) return { text: '强度：合格', cls: 'text-success' }
  if (passed === 2) return { text: '强度：一般（≥10 位且含字母与数字）', cls: 'text-unpub' }
  return { text: '强度：弱（≥10 位且含字母与数字）', cls: 'text-danger' }
}

export function ChangePasswordGate() {
  const { clearMustChangePwd } = useAuth()
  const [newPassword, setNewPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (newPassword !== confirm) {
      setError('两次输入的新密码不一致')
      return
    }
    setBusy(true)
    try {
      await api.changePassword(undefined, newPassword) // 首登改密：旧密码可不填
      await clearMustChangePwd()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '修改失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50" data-testid="pwd-gate">
      <div className="w-[420px] rounded-lg border border-line bg-surface p-6 shadow-card">
        <h2 className="text-lg font-semibold text-ink">首次登录请修改密码</h2>
        <p className="mt-1 text-sm text-sub">为保障账号安全，请设置新的登录密码后继续使用</p>
        <form className="mt-5 space-y-4" onSubmit={submit}>
          <div>
            <label className="block text-sm text-ink" htmlFor="gate-new-password">
              新密码
            </label>
            <input
              id="gate-new-password"
              type="password"
              autoComplete="new-password"
              className="mt-1 w-full rounded border border-line px-3 py-2 text-sm focus:border-primary focus:outline-none"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            <p className={`mt-1 text-xs ${strengthHint(newPassword).cls}`}>{strengthHint(newPassword).text}</p>
          </div>
          <div>
            <label className="block text-sm text-ink" htmlFor="gate-confirm-password">
              确认新密码
            </label>
            <input
              id="gate-confirm-password"
              type="password"
              autoComplete="new-password"
              className="mt-1 w-full rounded border border-line px-3 py-2 text-sm focus:border-primary focus:outline-none"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
            />
          </div>
          {error && <p className="text-sm text-danger">{error}</p>}
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded bg-primary py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            {busy ? '提交中…' : '修改后继续'}
          </button>
        </form>
      </div>
    </div>
  )
}
