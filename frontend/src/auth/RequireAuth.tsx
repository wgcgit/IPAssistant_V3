/** 路由守卫：未登录 → /login；must_change_pwd 未改密 → 只渲染改密层（业务页不可见）。 */
import { Navigate } from 'react-router-dom'
import type { ReactNode } from 'react'

import { useAuth } from './AuthContext'
import { ChangePasswordGate } from './ChangePasswordGate'

export function RequireAuth({ children }: { children: ReactNode }) {
  const { me, loading } = useAuth()
  if (loading) {
    return <div className="flex min-h-screen items-center justify-center text-sub">加载中…</div>
  }
  if (!me) {
    return <Navigate to="/login" replace />
  }
  if (me.must_change_pwd) {
    // 首登强制改密：业务页不可渲染，只渲染不可关闭的改密层（P01-1）
    return <ChangePasswordGate />
  }
  return <>{children}</>
}
