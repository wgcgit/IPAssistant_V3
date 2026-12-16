/** AppShell：240px 侧栏（品牌 logo + 四组可折叠导航 + 账号块）。
 * 账号块=用户名兜底显示名 + @用户名，无档案切换、无新建档案入口（1:1 口径）。
 * 导航结构（2026-12-16 主理人口径）：一级=工作台/生成内容库/知识库/我的（可展开收起，默认展开），
 * 二级=具体页面（可点击进入）。一级用「底色+加粗+深色」区分，二级缩进+竖线导轨。 */
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'

import { useAuth } from '../auth/AuthContext'

function Icon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d={path} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

const ICONS = {
  workbench: <Icon path="M4 13h6V4H4v9Zm0 7h6v-5H4v5Zm10 0h6V11h-6v9Zm0-16v5h6V4h-6Z" />,
  topic: <Icon path="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.6 1 1.4 1 2.5h6c0-1.1.3-1.9 1-2.5A6 6 0 0 0 12 3Z" />,
  script: <Icon path="M4 20h16M6 16l10-10 3 3-10 10H6v-3Z" />,
  article: <Icon path="M6 2h9l5 5v15H6V2Zm9 0v5h5M9 12h6M9 16h6" />,
  library: <Icon path="M4 4h4v16H4V4Zm6 0h4v16h-4V4Zm6 0h4v16h-4V4Z" />,
  knowledge: <Icon path="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5Zm4 3h8M8 12h6" />,
  runs: <Icon path="M12 8v4l3 3M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />,
  types: <Icon path="M4 6h16M4 12h16M4 18h10" />,
  history: <Icon path="M5 4h5v16H5V4Zm9 0h5v16h-5V4Z" />,
  competitor: <Icon path="M3 12h4l3-7 4 14 3-7h4" />,
  profile: <Icon path="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 9a8 8 0 0 1 16 0" />,
  settings: (
    <Icon path="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2-1.2L14.5 3h-5l-.4 2.6a7.5 7.5 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 2 1.2l.4 2.6h5l.4-2.6a7.5 7.5 0 0 0 2-1.2l2.4-1 2-3.4-2-1.6c.06-.4.1-.8.1-1.2Z" />
  ),
}

type NavChild = { to: string; label: string; icon: ReactNode }

type NavGroup = { key: string; label: string; icon: ReactNode; children: NavChild[] }

const NAV_GROUPS: NavGroup[] = [
  {
    key: 'workbench',
    label: '工作台',
    icon: ICONS.workbench,
    children: [
      { to: '/workbench/topic', label: '选题', icon: ICONS.topic },
      { to: '/workbench/script', label: '口播稿', icon: ICONS.script },
    ],
  },
  {
    key: 'library',
    label: '生成内容库',
    icon: ICONS.library,
    children: [
      { to: '/topics', label: '生成选题库', icon: ICONS.topic },
      { to: '/backup', label: '生成口播稿库', icon: ICONS.article },
    ],
  },
  {
    key: 'knowledge',
    label: '知识库',
    icon: ICONS.knowledge,
    children: [
      { to: '/types', label: '类型标签', icon: ICONS.types },
      { to: '/history', label: '历史文章', icon: ICONS.history },
      { to: '/competitor', label: '竞品文章', icon: ICONS.competitor },
    ],
  },
  {
    key: 'mine',
    label: '我的',
    icon: ICONS.profile,
    children: [
      { to: '/profile', label: '账号档案', icon: ICONS.profile },
      { to: '/runs', label: '运行记录', icon: ICONS.runs },
      { to: '/settings', label: '设置', icon: ICONS.settings },
    ],
  },
]

const STORAGE_KEY = 'ipa.nav.collapsed'

function useCollapsed(): [Record<string, boolean>, (key: string) => void] {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  // 展开状态持久化：刷新后保留用户上次的手动收起（默认全展开）
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (raw) setCollapsed(JSON.parse(raw) as Record<string, boolean>)
    } catch {
      /* localStorage 不可用时忽略 */
    }
  }, [])
  const toggle = (key: string) => {
    setCollapsed((prev) => {
      const next = { ...prev, [key]: !prev[key] }
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        /* 忽略写入失败 */
      }
      return next
    })
  }
  return [collapsed, toggle]
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      aria-hidden
    >
      <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function NavGroups() {
  const [collapsed, toggle] = useCollapsed()
  return (
    <div className="space-y-2" data-testid="sidebar-nav">
      {NAV_GROUPS.map((g) => {
        const open = !collapsed[g.key]
        return (
          <div key={g.key} data-testid={`nav-group-${g.key}`}>
            {/* 一级标题整行可点（点标题/图标/箭头都收起或展开） */}
            <button
              type="button"
              aria-expanded={open}
              aria-label={`${g.label} ${open ? '收起' : '展开'}`}
              data-testid={`nav-toggle-${g.key}`}
              onClick={() => toggle(g.key)}
              className="flex w-full items-center gap-2 rounded-md bg-bg px-3 py-2 text-left text-ink hover:bg-line/40"
            >
              <span className="flex items-center gap-2 text-sm font-semibold">
                {g.icon}
                {g.label}
              </span>
              <span className="ml-auto text-sub">
                <Chevron open={open} />
              </span>
            </button>
            {open && (
              <ul className="ml-4 mt-1 space-y-0.5 border-l border-line pl-2">
                {g.children.map((c) => (
                  <li key={c.to}>
                    <NavLink
                      to={c.to}
                      className={({ isActive }) =>
                        `flex items-center gap-2 rounded px-3 py-1.5 text-sm transition-colors ${
                          isActive
                            ? 'bg-primary/10 font-medium text-primary'
                            : 'text-sub hover:bg-bg hover:text-ink'
                        }`
                      }
                    >
                      {c.icon}
                      {c.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      })}
    </div>
  )
}

export default function AppShell({
  children,
  title,
  wide = false,
}: {
  children: ReactNode
  title: string
  /** 列表页用宽版：不满 980px 居中，铺满内容区 ⇒ 宽表格不出现横向滚动条 */
  wide?: boolean
}) {
  const { me, logout } = useAuth()

  return (
    <div className="flex min-h-screen bg-bg">
      <aside className="sticky top-0 flex h-screen w-[240px] shrink-0 flex-col overflow-y-auto border-r border-line bg-surface">
        {/* 品牌区：logo（附图1）+ 站名，点击回工作台首页 */}
        <Link
          to="/workbench"
          className="flex items-center gap-2.5 border-b border-line px-4 py-4 hover:bg-bg"
          data-testid="brand"
        >
          <img
            src="/logo.png"
            alt="口播助理"
            className="h-9 w-9 shrink-0 rounded-full border border-line bg-bg object-contain"
            data-testid="brand-logo"
          />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-ink">口播助理</p>
            <p className="truncate text-xs text-sub">选题 · 口播稿 · 语料库</p>
          </div>
        </Link>

        <nav className="flex-1 overflow-y-auto px-2 py-3">
          <NavGroups />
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
        <div className={wide ? 'w-full px-4 py-5' : 'mx-auto max-w-[980px] px-6 py-6'}>{children}</div>
      </main>
    </div>
  )
}
