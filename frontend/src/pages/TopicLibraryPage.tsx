/** P08 备选选题库：类型/状态分段/搜索工具栏 + 表格（T 编号/主张/四维微条+总分/状态/已生成/最近生成/操作）。
 * 「用它写稿」M4 起可点，带 ?topic= 跳写稿输入页；最近生成时间来自后端计数（规格 §6）。
 * 分段「未生成/已生成」按**采纳稿数**（generated_count）筛——与表格「已生成 N 篇」列同口径；
 * 生命周期 status（generating/generated）只说明「写稿跑过」，未必有稿被采纳，
 * 拿它筛会把「已生成 0 篇」的选题误踢出「未生成」（2026-12-15 真机修掉）。 */
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { ArticleType, TopicListItem } from '../api/types'
import AppShell from '../components/AppShell'
import Ellipsis from '../components/Ellipsis'
import { topicStatusLabel } from '../utils/topicStatus'

type StatusSegment = 'all' | 'not_generated' | 'generated'
/** 未生成=0 篇；已生成=≥1 篇；all=不限 */
const SEGMENT_GENERATED: Record<StatusSegment, 0 | 1 | undefined> = {
  all: undefined,
  not_generated: 0,
  generated: 1,
}

type ArchiveState = 'all' | 'active' | 'archived'
const ARCHIVE_OPTIONS: [ArchiveState, string][] = [
  ['active', '未删除'],
  ['archived', '已删除'],
  ['all', '全部'],
]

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
  const [archiveState, setArchiveState] = useState<ArchiveState>('active')
  const [q, setQ] = useState('')

  useEffect(() => {
    api
      .listTypes()
      .then(setTypes)
      .catch(() => undefined)
  }, [])

  const load = useCallback(() => {
    setLoading(true)
    return api
      .listTopics({
        type_id: typeId ?? undefined,
        generated: SEGMENT_GENERATED[segment],
        status_filter: archiveState,
        q: q.trim() || undefined,
      })
      .then((out) => {
        setItems(out.items)
        setTotal(out.total)
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : '加载失败'))
      .finally(() => setLoading(false))
  }, [typeId, segment, archiveState, q])

  useEffect(() => {
    void load()
  }, [load])

  const onArchive = async (t: TopicListItem) => {
    if (!window.confirm(`确定删除「${t.claim.slice(0, 18)}…」？删除后不在默认列表里，可在「已删除」中恢复（软删除，数据不丢）`)) return
    try {
      await api.archiveTopic(t.id)
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '删除失败')
    }
  }

  const onRestore = async (t: TopicListItem) => {
    try {
      await api.restoreTopic(t.id)
      await load()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '恢复失败')
    }
  }

  return (
    <AppShell title="生成选题库" wide>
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
        <select
          aria-label="删除状态筛选"
          data-testid="archive-filter"
          className="rounded border border-line bg-surface px-2 py-1.5 text-sm"
          value={archiveState}
          onChange={(e) => setArchiveState(e.target.value as ArchiveState)}
        >
          {ARCHIVE_OPTIONS.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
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

      <div className="overflow-x-auto rounded border border-line bg-surface shadow-card">
        {loading ? (
          <p className="p-8 text-center text-sm text-sub">加载中…</p>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16" data-testid="topics-empty">
            <p className="text-sm text-sub">
              {segment !== 'all'
                ? '没有符合当前筛选的选题'
                : archiveState === 'archived'
                  ? '没有已删除的选题'
                  : archiveState === 'active'
                    ? '备选库还是空的。通过一轮选题运行并在裁决中采纳后，选题会沉淀在这里'
                    : '没有符合当前筛选的选题'}
            </p>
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
                <th className="px-4 py-2 whitespace-nowrap font-medium">编号</th>
                <th className="px-4 py-2 font-medium">主张</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">类型</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">四维分</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">状态</th>
                <th className="px-4 py-2 whitespace-nowrap text-right font-medium">已生成</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">最近生成</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((t) => (
                <tr key={t.id} className="border-b border-line/60 last:border-0">
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-sub">{t.display_no}</td>
                  <td className="max-w-[26rem] px-4 py-2.5 text-ink">
                    <Link to={`/topics/${t.id}`} className="block hover:text-primary hover:underline">
                      <Ellipsis text={t.claim} />
                    </Link>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-sub">{t.type_name ?? '—'}</td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <ScoreMicro t={t} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-sub">
                    {topicStatusLabel(t)}
                    {t.archived && (
                      <span
                        className="ml-2 rounded bg-line px-1 py-0.5 text-xs text-sub"
                        data-testid="archived-badge"
                      >
                        已删除
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">{t.generated_count}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-sub">{t.last_generated_at ?? '—'}</td>
                  <td className="w-[1%] whitespace-nowrap px-4 py-2.5">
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
                    {t.archived ? (
                      <button
                        type="button"
                        className="ml-3 text-sub hover:underline"
                        onClick={() => void onRestore(t)}
                        data-testid={`restore-topic-${t.id}`}
                      >
                        恢复
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="ml-3 text-sub hover:underline"
                        onClick={() => void onArchive(t)}
                        data-testid={`delete-topic-${t.id}`}
                      >
                        删除
                      </button>
                    )}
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
