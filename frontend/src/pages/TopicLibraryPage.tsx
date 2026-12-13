/** P08 备选选题库：类型/状态分段/搜索工具栏 + 表格（T 编号/主张/四维微条+总分/已生成/最近生成/操作）。
 * 「用它写稿」M4 起可点，带 ?topic= 跳写稿输入页；最近生成时间来自后端计数（规格 §6）。 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { ArticleType, TopicListItem } from '../api/types'
import AppShell from '../components/AppShell'

type StatusSegment = 'all' | 'not_generated' | 'generated'
const SEGMENT_STATUS: Record<StatusSegment, 'all' | 'adopted' | 'generated'> = {
  all: 'all',
  not_generated: 'adopted',
  generated: 'generated',
}

function ScoreMicro({ t }: { t: TopicListItem }) {
  const dims: [string, number][] = [
    ['痛', t.scores.pain],
    ['差', t.scores.diff],
    ['讲', t.scores.talk],
    ['钩', t.scores.hook],
  ]
  return (
    <span className="flex items-center gap-1.5">
      {dims.map(([label, v]) => (
        <span key={label} className="text-xs text-sub" title={label}>
          {label}
          <span className="ml-0.5 tabular-nums text-ink">{v}</span>
        </span>
      ))}
      <span
        className={`ml-1 rounded px-1.5 py-0.5 text-xs font-medium tabular-nums ${
          t.scores.total >= 3.6 ? 'bg-success/10 text-success' : 'bg-danger/10 text-danger'
        }`}
      >
        {t.scores.total?.toFixed(1)}
      </span>
    </span>
  )
}

export default function TopicLibraryPage() {
  const [types, setTypes] = useState<ArticleType[]>([])
  const [items, setItems] = useState<TopicListItem[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [typeId, setTypeId] = useState<number | null>(null)
  const [segment, setSegment] = useState<StatusSegment>('all')
  const [q, setQ] = useState('')

  useEffect(() => {
    api
      .listTypes()
      .then(setTypes)
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    setLoading(true)
    api
      .listTopics({
        type_id: typeId ?? undefined,
        status: SEGMENT_STATUS[segment],
        q: q.trim() || undefined,
      })
      .then((out) => {
        setItems(out.items)
        setTotal(out.total)
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : '加载失败'))
      .finally(() => setLoading(false))
  }, [typeId, segment, q])

  return (
    <AppShell title="备选选题库">
      <p className="mb-3 rounded bg-bg px-3 py-2 text-xs text-sub">
        通过关卡裁决的选题在这里沉淀；写稿时从这里出发，生成后回流记录
      </p>

      {/* 工具栏 */}
      <div className="mb-3 flex items-center gap-3">
        <select
          aria-label="类型筛选"
          className="rounded border border-line px-2 py-1.5 text-sm"
          value={typeId ?? ''}
          onChange={(e) => setTypeId(e.target.value ? Number(e.target.value) : null)}
        >
          <option value="">全部类型</option>
          {types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <div className="flex rounded border border-line" role="group" aria-label="状态分段">
          {(
            [
              ['all', '全部'],
              ['not_generated', '未生成'],
              ['generated', '已生成'],
            ] as [StatusSegment, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`px-3 py-1.5 text-sm ${segment === key ? 'bg-primary/10 font-medium text-primary' : 'text-sub hover:bg-bg'}`}
              onClick={() => setSegment(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <input
          aria-label="搜索主张"
          className="ml-auto w-56 rounded border border-line px-3 py-1.5 text-sm"
          placeholder="搜索主张…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>

      {error && (
        <p role="alert" className="mb-3 text-sm text-danger">
          {error}
        </p>
      )}

      <div className="rounded border border-line bg-surface shadow-card">
        {loading ? (
          <p className="p-8 text-center text-sm text-sub">加载中…</p>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16" data-testid="topics-empty">
            <p className="text-sm text-sub">备选库还是空的。通过一轮选题运行并在裁决中采纳后，选题会沉淀在这里</p>
            <Link
              to="/workbench/topic"
              className="mt-4 rounded bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90"
            >
              去开一轮选题
            </Link>
          </div>
        ) : (
          <table className="w-full text-sm" data-testid="topics-table">
            <thead>
              <tr className="border-b border-line text-left text-xs text-sub">
                <th className="px-4 py-2 font-medium">编号</th>
                <th className="px-4 py-2 font-medium">主张</th>
                <th className="px-4 py-2 font-medium">类型</th>
                <th className="px-4 py-2 font-medium">四维分</th>
                <th className="px-4 py-2 text-right font-medium">已生成</th>
                <th className="px-4 py-2 font-medium">最近生成</th>
                <th className="px-4 py-2 font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((t) => (
                <tr key={t.id} className="border-b border-line/60 last:border-0">
                  <td className="px-4 py-2.5 font-mono text-xs text-sub">{t.display_no}</td>
                  <td className="max-w-[260px] truncate px-4 py-2.5 text-ink">
                    <Link to={`/topics/${t.id}`} className="hover:text-primary hover:underline">
                      {t.claim}
                    </Link>
                  </td>
                  <td className="px-4 py-2.5 text-sub">{t.type_name ?? '—'}</td>
                  <td className="px-4 py-2.5">
                    <ScoreMicro t={t} />
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{t.generated_count}</td>
                  <td className="px-4 py-2.5 text-sub">{t.last_generated_at ?? '—'}</td>
                  <td className="px-4 py-2.5">
                    <Link to={`/topics/${t.id}`} className="text-primary hover:underline">
                      查看
                    </Link>
                    <Link
                      to={`/workbench/script?topic=${t.id}`}
                      className="ml-3 text-primary hover:underline"
                      data-testid={`write-with-${t.id}`}
                    >
                      用它写稿
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {!loading && items.length > 0 && (
        <p className="mt-2 text-xs text-sub">共 {total} 条</p>
      )}
    </AppShell>
  )
}
