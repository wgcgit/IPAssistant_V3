/** P06 竞品文章列表：三控件工具栏（账号下拉/类型下拉/搜索——无排序）+ 归档状态下拉 + 表格。
 * 拆解完整度四格小方块（缺层空心）+ 低置信灰标；归档行带「已归档」标并可恢复；
 * 「待采集清单」按钮置灰（数据面在 M3）。 */
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { ArticleListItem, ArticleType } from '../api/types'
import AppShell from '../components/AppShell'
import Ellipsis from '../components/Ellipsis'
import { ArticleToolbar } from './HistoryListPage'

const LAYER_KEYS = ['hook', 'structure', 'evidence', 'conversion'] as const
const PAGE_SIZE = 20
type StatusFilter = 'all' | 'active' | 'archived'
const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'active', label: '活跃中' },
  { value: 'archived', label: '已归档' },
]

function CompletenessSquares({ missing }: { missing: string[] }) {
  return (
    <span className="inline-flex items-center gap-1" aria-label="拆解完整度">
      {LAYER_KEYS.map((key) => (
        <span
          key={key}
          title={key}
          className={`inline-block h-2.5 w-2.5 rounded-sm ${
            missing.includes(key) ? 'border border-sub/50 bg-transparent' : 'bg-primary'
          }`}
        />
      ))}
    </span>
  )
}

export default function CompetitorListPage() {
  const navigate = useNavigate()
  const [types, setTypes] = useState<ArticleType[]>([])
  const [accounts, setAccounts] = useState<string[]>([])
  const [account, setAccount] = useState('')
  const [typeId, setTypeId] = useState<number | null>(null)
  const [q, setQ] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [page, setPage] = useState(1)
  const [items, setItems] = useState<ArticleListItem[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api.listTypes('active').then(setTypes).catch(() => undefined)
  }, [])

  const load = useCallback(
    (silent = false) => {
      if (!silent) setLoading(true)
      api
        .listArticles({
          origin: 'competitor',
          type_id: typeId ?? undefined,
          account: account || undefined,
          q: q || undefined,
          status_filter: statusFilter,
          page,
          page_size: PAGE_SIZE,
        })
        .then((resp) => {
          setItems(resp.items)
          setTotal(resp.total)
          setLoaded(true)
          const names = Array.from(new Set(resp.items.map((i) => i.account_name).filter(Boolean)))
          setAccounts((prev) => Array.from(new Set([...prev, ...names])))
        })
        .catch((err) => setError(err instanceof ApiError ? err.message : '加载失败'))
        .finally(() => setLoading(false))
    },
    [typeId, account, q, statusFilter, page],
  )

  useEffect(() => {
    load()
  }, [load])

  const archive = async (a: ArticleListItem) => {
    if (!window.confirm(`确定归档「${a.title}」？归档后不再出现在「活跃中」筛选里，可在「已归档」中恢复`)) return
    try {
      await api.patchArticleStatus(a.id, 'archived')
      load(true)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '操作失败')
    }
  }

  const restore = async (a: ArticleListItem) => {
    try {
      await api.patchArticleStatus(a.id, 'active')
      load(true)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '操作失败')
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <AppShell title="竞品文章" wide>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm text-sub">
          共 <span className="font-mono tabular-nums">{total}</span> 篇
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            disabled
            title="待采集清单将在选题工作台（M3）上线后可用"
            className="rounded border border-line px-4 py-2 text-sm text-sub/50"
          >
            待采集清单
          </button>
          <button
            type="button"
            onClick={() => navigate('/competitor/new')}
            className="rounded bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90"
          >
            录入竞品
          </button>
        </div>
      </div>

      <ArticleToolbar
        types={types}
        typeId={typeId}
        onType={(v) => {
          setTypeId(v)
          setPage(1)
        }}
        q={q}
        onQ={(v) => {
          setQ(v)
          setPage(1)
        }}
        accounts={accounts}
        account={account}
        onAccount={(v) => {
          setAccount(v)
          setPage(1)
        }}
        extra={
          <select
            aria-label="归档状态"
            data-testid="archive-filter"
            className="rounded border border-line bg-surface px-2 py-1.5 text-sm"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as StatusFilter)
              setPage(1)
            }}
          >
            {STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        }
      />

      {error && (
        <p role="alert" className="mb-3 text-sm text-danger">
          {error}
        </p>
      )}

      <div className="overflow-x-auto rounded border border-line bg-surface shadow-card">
        {loading && !loaded ? (
          <p className="p-8 text-center text-sm text-sub">加载中…</p>
        ) : items.length === 0 ? (
          <div className="py-16 text-center" data-testid="competitor-empty">
            <p className="text-sm text-sub">
              {statusFilter === 'archived'
                ? '没有已归档的竞品文章'
                : statusFilter === 'active'
                  ? '没有活跃中的竞品文章，点「录入竞品」贴上第一篇对标笔记'
                  : '还没有竞品文章，点「录入竞品」贴上第一篇对标笔记'}
            </p>
          </div>
        ) : (
          <table className="w-full text-sm" data-testid="competitor-table">
            <thead>
              <tr className="border-b border-line text-left text-xs text-sub">
                <th className="px-4 py-2 font-medium">标题</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">对标账号</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">互动数据</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">类型</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">拆解完整度</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">原文</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((a) => (
                <tr key={a.id} className="border-b border-line/60 last:border-0">
                  <td className="max-w-[24rem] px-4 py-2.5">
                    <button
                      type="button"
                      className="flex max-w-full items-center gap-2 text-left text-ink hover:text-primary"
                      onClick={() => navigate(`/competitor/${a.id}`)}
                    >
                      <span className="min-w-0 flex-1">
                        <Ellipsis text={a.title} />
                      </span>
                      {a.low_confidence && (
                        <span className="shrink-0 rounded bg-line px-1 py-0.5 text-xs text-sub">低置信</span>
                      )}
                      {a.status === 'archived' && (
                        <span className="shrink-0 rounded bg-line px-1 py-0.5 text-xs text-sub" data-testid="archived-badge">
                          已归档
                        </span>
                      )}
                    </button>
                  </td>
                  <td className="max-w-[10rem] px-4 py-2.5 text-sub">
                    <Ellipsis text={a.account_name || '—'} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs tabular-nums text-sub">
                    {a.metrics.likes ?? '·'} · {a.metrics.collects ?? '·'} · {a.metrics.comments ?? '·'}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    {a.type_name ? (
                      <span className="rounded bg-primary/10 px-2 py-0.5 text-xs text-primary">{a.type_name}</span>
                    ) : (
                      <span className="text-xs text-sub">未分类</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <CompletenessSquares missing={a.deconstruct_missing} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    {a.source_url ? (
                      <a
                        href={a.source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-primary hover:underline"
                        aria-label={`打开原文 ${a.title}`}
                      >
                        ↗
                      </a>
                    ) : (
                      <span className="text-sub/40">—</span>
                    )}
                  </td>
                  <td className="w-[1%] whitespace-nowrap px-4 py-2.5">
                    <button
                      type="button"
                      className="text-primary hover:underline"
                      onClick={() => navigate(`/competitor/${a.id}`)}
                    >
                      查看
                    </button>
                    {a.status === 'archived' ? (
                      <button
                        type="button"
                        data-testid="restore-btn"
                        className="ml-3 text-primary hover:underline"
                        onClick={() => void restore(a)}
                      >
                        恢复
                      </button>
                    ) : (
                      <button type="button" className="ml-3 text-sub hover:text-danger" onClick={() => void archive(a)}>
                        归档
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {totalPages > 1 && (
        <div className="mt-3 flex items-center justify-between text-sm text-sub">
          <span>
            第 {page} / {totalPages} 页
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded border border-line px-3 py-1 hover:bg-bg disabled:opacity-50"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              上一页
            </button>
            <button
              type="button"
              className="rounded border border-line px-3 py-1 hover:bg-bg disabled:opacity-50"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              下一页
            </button>
          </div>
        </div>
      )}
    </AppShell>
  )
}
