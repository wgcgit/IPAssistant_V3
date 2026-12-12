/** 全局认证态：token 持久化、/me 拉取、登录/登出/改密刷新。 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

import { api, getToken, setToken, setMustChangePwdHandler, setUnauthorizedHandler } from '../api/client'
import type { MeInfo } from '../api/types'

interface AuthState {
  me: MeInfo | null
  loading: boolean
  login: (username: string, password: string) => Promise<void>
  register: (username: string, password: string) => Promise<void>
  logout: () => Promise<void>
  refresh: () => Promise<void>
  /** must_change_pwd 状态翻转后由改密弹层调用 */
  clearMustChangePwd: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<MeInfo | null>(null)
  const [loading, setLoading] = useState<boolean>(!!getToken())

  const refresh = useCallback(async () => {
    const info = await api.me()
    setMe(info)
  }, [])

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setMe(null)
      setToken(null)
    })
    setMustChangePwdHandler(() => {
      setMe((prev) => (prev ? { ...prev, must_change_pwd: true } : prev))
    })
    return () => {
      setUnauthorizedHandler(null)
      setMustChangePwdHandler(null)
    }
  }, [])

  useEffect(() => {
    if (!getToken()) {
      setLoading(false)
      return
    }
    refresh()
      .catch(() => {
        setToken(null)
        setMe(null)
      })
      .finally(() => setLoading(false))
  }, [refresh])

  const login = useCallback(
    async (username: string, password: string) => {
      const out = await api.login(username, password)
      setToken(out.token)
      await refresh()
    },
    [refresh],
  )

  const register = useCallback(
    async (username: string, password: string) => {
      const out = await api.register(username, password)
      setToken(out.token)
      await refresh()
    },
    [refresh],
  )

  const logout = useCallback(async () => {
    try {
      await api.logout()
    } finally {
      setToken(null)
      setMe(null)
    }
  }, [])

  const clearMustChangePwd = useCallback(async () => {
    await refresh() // 改密后服务端 must_change_pwd=False，拉回最新态
  }, [refresh])

  const value = useMemo(
    () => ({ me, loading, login, register, logout, refresh, clearMustChangePwd }),
    [me, loading, login, register, logout, refresh, clearMustChangePwd],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth 必须在 AuthProvider 内使用')
  return ctx
}
