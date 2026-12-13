/** AppShell：240px 侧栏（导航 + 账号块）。账号块=用户名兜底显示名 + @用户名，
 * 无档案切换、无新建档案入口（1:1 口径）。
 * M4：写稿工作台启用；工作台首页/设置置灰到 M6。 */
import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'

import { useAuth } from '../auth/AuthContext'

function Icon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d={path} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

type Item =
  | { kind: 'group'; label: string }
  | { kind: 'subgroup'; label: string }
  | { kind: 'link'; to: string; label: string; icon: ReactNode }
  | { kind: 'disabled'; label: string; icon: ReactNode }

const ICONS = {
  workbench: <Icon path="M4 13h6V4H4v9Zm0 7h6v-5H4v5Zm10 0h6V11h-6v9Zm0-16v5h6V4h-6Z" />,
  topic: <Icon path="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.6 1 1.4 1 2.5h6c0-1.1.3-1.9 1-2.5A6 6 0 0 0 12 3Z" />,
  script: <Icon path="M4 20h16M6 16l10-10 3 3-10 10H6v-3Z" />,
  article: <Icon path="M6 2h9l5 5v15H6V2Zm9 0v5h5M9 12h6M9 16h6" />,
  runs: <Icon path="M12 8v4l3 3M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />,
  types: <Icon path="M4 6h16M4 12h16M4 18h10" />,
  history: <Icon path="M5 4h5v16H5V4Zm9 0h5v16h-5V4Z" />,
  competitor: <Icon path="M3 12h4l3-7 4 14 3-7h4" />,
  profile: <Icon path="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 9a8 8 0 0 1 16 0" />,
  settings: (
    <Icon path="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7.5 7.5 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7.5 7.5 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.06-.4.1-.8.1-1.2Z" />
  ),
}

const ITEMS: Item[] = [
  { kind: 'link', to: '/workbench', label: '工作台', icon: ICONS.workbench },
  { kind: 'link', to: '/workbench/topic', label: '选题工作台', icon: ICONS.topic },
  { kind: 'link', to: '/workbench/script', label: '写稿工作台', icon: ICONS.script },
  { kind: 'group', label: '资产' },
  { kind: 'subgroup', label: '语料库' },
  { kind: 'link', to: '/types', label: '类型标签', icon: ICONS.types },
  { kind: 'link', to: '/history', label: '历史文章', icon: ICONS.history },
  { kind: 'link', to: '/competitor', label: '竞品文章', icon: ICONS.competitor },
  { kind: 'subgroup', label: '选题库' },
  { kind: 'link', to: '/topics', label: '备选选题', icon: ICONS.topic },
  { kind: 'link', to: '/backup', label: '备选文章', icon: ICONS.article },
  { kind: 'link', to: '/runs', label: '运行记录', icon: ICONS.runs },
  { kind: 'link', to: '/profile', label: '账号档案', icon: ICONS.profile },
  { kind: 'link', to: '/settings', label: '设置', icon: ICONS.settings },
]

function NavChildren() {
  return ITEMS.map((item) => {
    if (item.kind === 'group') {
      return (
        <p key={`g-${item.label}`} className="px-3 pb-1 pt-3 text-xs font-medium text-sub">
          {item.label}
        </p>
      )
    }
    if (item.kind === 'subgroup') {
      return (
        <p key={`s-${item.label}`} className="px-3 pb-1 pt-2 pl-4 text-xs text-sub">
          {item.label}
        </p>
      )
    }
    if (item.kind === 'disabled') {
      return (
        <span
          key={`d-${item.label}`}
          aria-disabled
          className="flex cursor-not-allowed items-center gap-2 rounded px-3 py-2 text-sm text-sub/50"
          title="模块尚未开放"
        >
          {item.icon}
          {item.label}
        </span>
      )
    }
    return (
      <NavLink
        key={`l-${item.to}`}
        to={item.to}
        end={item.to === '/workbench'}
        className={({ isActive }) =>
          `flex items-center gap-2 rounded px-3 py-2 pl-4 text-sm ${
            isActive ? 'bg-primary/10 font-medium text-primary' : 'text-ink hover:bg-bg'
          }`
        }
      >
        {item.icon}
        {item.label}
      </NavLink>
    )
  })
}

export default function AppShell({ children, title }: { children: ReactNode; title: string }) {
  const { me, logout } = useAuth()

  return (
    <div className="flex min-h-screen bg-bg">
      <aside className="sticky top-0 flex h-screen w-[240px] shrink-0 flex-col overflow-y-auto border-r border-line bg-surface">
        <div className="flex items-center gap-2 border-b border-line px-4 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded bg-primary text-sm font-bold text-white">
            IP
          </div>
          <div>
            <p className="text-sm font-semibold text-ink">IPAssistant V3.0</p>
            <p className="text-xs text-sub">ScriptDesk Admin</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-2 py-3" data-testid="sidebar-nav">
          <NavChildren />
        </nav>

        <div className="border-t border-line px-4 py-3" data-testid="account-block">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary">
              {ICONS.profile}
            </div>
            {/* 1:1 口径：无显示名字段，用户名兜底；无切换/无新建 */}
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-ink">{me?.username}</p>
              <p className="truncate text-xs text-sub">@{me?.username}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="mt-3 w-full rounded border border-line py-1.5 text-xs text-sub hover:bg-bg"
          >
            退出登录
          </button>
        </div>
      </aside>

      <main className="min-w-0 flex-1">
        <header className="flex items-center justify-between border-b border-line bg-surface px-6 py-4">
          <h1 className="text-base font-semibold text-ink">{title}</h1>
          {me && <p className="text-xs text-sub">档案完善度 {Math.round(me.profile_completion * 100)}%</p>}
        </header>
        <div className="mx-auto max-w-[980px] px-6 py-6">{children}</div>
      </main>
    </div>
  )
}
