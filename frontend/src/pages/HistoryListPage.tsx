/** P04 历史文章列表：类型下拉/搜索/排序下拉（仅发布日期与字数，M2）+ 表格 + 分页。
 * 无状态与日期筛选（历史文章一律已发布）；无「生成」灰标（M5 回流才有）；无版本数列。 */
import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { ArticleListItem, ArticleType } from '../api/types'
import AppShell from '../components/AppShell'
import Ellipsis from '../components/Ellipsis'

const PAGE_SIZE = 20

function fmtDuration(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return m > 0 ? `${m}分${s}秒` : `${s}秒`
}

export function ArticleToolbar({
  types,
  typeId,
  onType,
  q,
  onQ,
  sort,
  onSort,
  showSort,
  accounts,
  account,
  onAccount,
  extra,
}: {
  types: ArticleType[]
  typeId: number | null
  onType: (v: number | null) => void
  q: string
  onQ: (v: string) => void
  sort?: 'date' | 'words'
  onSort?: (v: 'date' | 'words') => void
  showSort?: boolean
  accounts?: string[]
  account?: string
  onAccount?: (v: string) => void
  extra?: ReactNode
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      {accounts && onAccount && (
        <select
          aria-label="对标账号"
          className="rounded border border-line bg-surface px-2 py-1.5 text-sm"
          value={account ?? ''}
          onChange={(e) => onAccount(e.target.value)}
        >
          <option value="">全部账号</option>
          {accounts.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      )}
      <select
        aria-label="类型"
        className="rounded border border-line bg-surface px-2 py-1.5 text-sm"
        value={typeId ?? ''}
        onChange={(e) => onType(e.target.value === '' ? null : Number(e.target.value))}
      >
        <option value="">全部类型</option>
        {types.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      <input
        aria-label="搜索"
        placeholder="搜标题关键词"
        className="w-56 rounded border border-line px-3 py-1.5 text-sm focus:border-primary focus:outline-none"
        value={q}
        onChange={(e) => onQ(e.target.value)}
      />
      {showSort && onSort && (
        <select
          aria-label="排序"
          className="rounded border border-line bg-surface px-2 py-1.5 text-sm"
          value={sort ?? 'date'}
          onChange={(e) => onSort(e.target.value as 'date' | 'words')}
        >
          <option value="date">发布日期</option>
          <option value="words">字数</option>
        </select>
      )}
      {extra}
    </div>
  )
}

export default function HistoryListPage() {
  const navigate = useNavigate()
  const [types, setTypes] = useState<ArticleType[]>([])
  const [typeId, setTypeId] = useState<number | null>(null)
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'date' | 'words'>('date')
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
        .listArticles({ origin: 'history', type_id: typeId ?? undefined, q: q || undefined, sort, page, page_size: PAGE_SIZE })
        .then((resp) => {
          setItems(resp.items)
          setTotal(resp.total)
          setLoaded(true)
        })
        .catch((err) => setError(err instanceof ApiError ? err.message : '加载失败'))
        .finally(() => setLoading(false))
    },
    [typeId, q, sort, page],
  )

  useEffect(() => {
    load()
  }, [load])

  const remove = async (a: ArticleListItem) => {
    if (!window.confirm(`确定删除「${a.title}」？该操作不可恢复（不影响已生成的快照）`)) return
    try {
      await api.deleteArticle(a.id)
      load(true)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '删除失败')
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <AppShell title="历史文章" wide>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm text-sub">
          共 <span className="font-mono tabular-nums">{total}</span> 篇
        </p>
        <button
          type="button"
          onClick={() => navigate('/history/new')}
          className="rounded bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90"
        >
          手工录入
        </button>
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
        sort={sort}
        onSort={setSort}
        showSort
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
          <div className="py-16 text-center" data-testid="history-empty">
            {total === 0 && !q && typeId === null ? (
              <p className="text-sm text-sub">还没有历史文章，先手工录入一篇，或者去写稿工作台生成第一篇</p>
            ) : (
              <p className="text-sm text-sub">没有匹配的文章，清除筛选</p>
            )}
          </div>
        ) : (
          <table className="w-full text-sm" data-testid="history-table">
            <thead>
              <tr className="border-b border-line text-left text-xs text-sub">
                <th className="px-4 py-2 font-medium">标题</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">类型</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">发布日期</th>
                <th className="px-4 py-2 text-right font-medium">字数</th>
                <th className="px-4 py-2 text-right font-medium">时长</th>
                <th className="px-4 py-2 text-right font-medium">被引用</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((a) => {
                const isGenerated = a.origin === 'generated'
                const detailPath = isGenerated ? `/backup/${a.id}` : `/history/${a.id}`
                return (
                <tr key={a.id} className="border-b border-line/60 last:border-0" data-testid={isGenerated ? `history-generated-${a.id}` : undefined}>
                  <td className="max-w-[24rem] px-4 py-2.5">
                    <button
                      type="button"
                      className="flex max-w-full items-center gap-2 text-left text-ink hover:text-primary"
                      onClick={() => navigate(detailPath)}
                    >
                      <span className="min-w-0 flex-1">
                        <Ellipsis text={a.title} />
                      </span>
                      {isGenerated && (
                        <span className="shrink-0 rounded bg-sub/10 px-1.5 py-0.5 text-xs text-sub" data-testid={`generated-badge-${a.id}`}>
                          备选稿
                        </span>
                      )}
                    </button>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    {a.type_name ? (
                      <span className="rounded bg-primary/10 px-2 py-0.5 text-xs text-primary">{a.type_name}</span>
                    ) : (
                      <span className="text-xs text-sub">未分类</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-sub">{a.published_date ?? '—'}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">{a.word_count}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">{fmtDuration(a.est_duration_sec)}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">{a.usage_count}</td>
                  <td className="w-[1%] whitespace-nowrap px-4 py-2.5">
                    <button type="button" className="text-primary hover:underline" onClick={() => navigate(detailPath)}>
                      查看
                    </button>
                    {!isGenerated && (
                      <>
                        <button
                          type="button"
                          className="ml-3 text-primary hover:underline"
                          onClick={() => navigate(`/history/${a.id}?edit=1`)}
                        >
                          编辑
                        </button>
                        <button type="button" className="ml-3 text-sub hover:text-danger" onClick={() => void remove(a)}>
                          删除
                        </button>
                      </>
                    )}
                  </td>
                </tr>
                )
              })}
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
