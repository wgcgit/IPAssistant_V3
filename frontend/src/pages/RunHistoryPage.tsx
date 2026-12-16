/** P20 运行记录（M5 拍板⑨⑩）：表格（节点方块行=node_statuses）+ 480px 详情抽屉
 * （?run= 自动开）+ 产物区两态 + 复用输入快照重跑。 */
import { useCallback, useEffect, useState } from 'react'
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { RunDetail, RunListItem } from '../api/types'
import AppShell from '../components/AppShell'
import Ellipsis from '../components/Ellipsis'

const NODE_COLOR: Record<string, string> = {
  success: 'bg-success',
  running: 'bg-primary',
  failed: 'bg-danger',
  blocked: 'bg-blocked',
  skipped: 'bg-line',
  pending: 'bg-line',
}

const KIND_LABEL: Record<string, string> = { topic: '选题', script: '写稿' }

const STATUS_STYLE: Record<string, string> = {
  success: 'bg-success/10 text-success',
  partial: 'bg-unpub/10 text-unpub',
  blocked: 'bg-blocked/10 text-blocked',
  failed: 'bg-danger/10 text-danger',
  running: 'bg-primary/10 text-primary',
  queued: 'bg-bg text-sub',
}

function NodeSquares({ statuses }: { statuses: string[] }) {
  return (
    <span className="inline-flex gap-0.5" data-testid="node-squares">
      {statuses.map((s, i) => (
        <span key={i} className={`h-1.5 w-1.5 rounded-sm ${NODE_COLOR[s] ?? 'bg-line'}`} />
      ))}
    </span>
  )
}

function fmtTime(v: string | null): string {
  return v ? v.replace('T', ' ').slice(5, 16) : '—'
}

function fmtElapsed(run: { started_at: string | null; finished_at: string | null }): string {
  if (!run.started_at || !run.finished_at) return '—'
  const sec = Math.max(0, (new Date(run.finished_at).getTime() - new Date(run.started_at).getTime()) / 1000)
  return sec >= 60 ? `${Math.floor(sec / 60)}m${Math.round(sec % 60)}s` : `${Math.round(sec)}s`
}

export default function RunHistoryPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const [items, setItems] = useState<RunListItem[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [openId, setOpenId] = useState<number | null>(searchParams.get('run') ? Number(searchParams.get('run')) : null)
  const [detail, setDetail] = useState<RunDetail | null>(null)
  const [rerunning, setRerunning] = useState(false)

  const reload = useCallback(() => {
    return api
      .listRuns(1, 50)
      .then((out) => {
        setItems(out.items)
        setTotal(out.total)
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : '加载失败'))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  // 抽屉：openId 变化时拉详情；?run= 直开
  useEffect(() => {
    if (openId == null) {
      setDetail(null)
      return
    }
    api
      .getRun(openId)
      .then(setDetail)
      .catch((err) => setError(err instanceof ApiError ? err.message : '加载失败'))
  }, [openId])

  const openDrawer = (id: number) => {
    setOpenId(id)
    setSearchParams({ run: String(id) })
  }
  const closeDrawer = () => {
    setOpenId(null)
    setSearchParams({})
  }

  const rerun = async () => {
    if (!detail) return
    setRerunning(true)
    try {
      const out = await api.rerunRun(detail.id)
      navigate(detail.kind === 'script' ? `/workbench/script/run/${out.id}` : `/workbench/topic/run/${out.id}`)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '重跑失败')
    } finally {
      setRerunning(false)
    }
  }

  return (
    <AppShell title="运行记录" wide>
      {error && (
        <p role="alert" className="mb-3 text-sm text-danger">
          {error}
        </p>
      )}
      {loading ? (
        <p className="p-8 text-center text-sm text-sub">加载中…</p>
      ) : items.length === 0 ? (
        <p className="rounded border border-line bg-surface p-8 text-center text-sm text-sub" data-testid="runs-empty">
          还没有运行记录
        </p>
      ) : (
        <div className="overflow-x-auto rounded border border-line bg-surface shadow-card">
          <table className="w-full text-sm" data-testid="runs-table">
            <thead>
              <tr className="border-b border-line text-left text-xs text-sub">
                <th className="px-4 py-2 whitespace-nowrap font-medium">Run ID</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">类型</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">状态</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">发起时间</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">耗时</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">节点进度</th>
                <th className="px-4 py-2 whitespace-nowrap text-right font-medium">token</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id} className="cursor-pointer border-b border-line/60 last:border-0 hover:bg-bg" onClick={() => openDrawer(r.id)}>
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-sub">#R{r.id}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-ink">{KIND_LABEL[r.kind] ?? r.kind}</td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <span className={`rounded px-2 py-0.5 text-xs ${STATUS_STYLE[r.status] ?? 'bg-bg text-sub'}`} data-testid={`run-status-${r.id}`}>
                      {r.status}
                    </span>
                    {r.low_confidence && (
                      <span className="ml-1 rounded bg-lowconf/10 px-2 py-0.5 text-xs text-lowconf" data-testid={`run-lowconf-${r.id}`}>
                        低置信
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-sub">{fmtTime(r.started_at)}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-sub">{fmtElapsed(r)}</td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <NodeSquares statuses={r.node_statuses} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-sub">{r.token_usage}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs">
                    <button type="button" className="text-primary hover:underline" onClick={(e) => { e.stopPropagation(); openDrawer(r.id) }}>
                      查看节点
                    </button>
                    <button
                      type="button"
                      className="ml-2 text-primary hover:underline"
                      data-testid={`rerun-${r.id}`}
                      onClick={async (e) => {
                        e.stopPropagation()
                        try {
                          const out = await api.rerunRun(r.id)
                          navigate(r.kind === 'script' ? `/workbench/script/run/${out.id}` : `/workbench/topic/run/${out.id}`)
                        } catch (err) {
                          setError(err instanceof ApiError ? err.message : '重跑失败')
                        }
                      }}
                    >
                      复用快照重跑
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!loading && items.length > 0 && <p className="mt-2 text-xs text-sub">共 {total} 条</p>}

      {/* 480px 详情抽屉 */}
      {openId != null && (
        <div className="fixed inset-0 z-40 flex justify-end bg-ink/40" data-testid="run-drawer" onClick={closeDrawer}>
          <aside
            className="w-[480px] overflow-y-auto border-l border-line bg-surface p-5"
            onClick={(e) => e.stopPropagation()}
          >
            {!detail ? (
              <p className="p-8 text-center text-sm text-sub">加载中…</p>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-ink">Run#R{detail.id} · {KIND_LABEL[detail.kind]}</h2>
                  <button type="button" className="text-sm text-sub hover:text-ink" onClick={closeDrawer}>
                    关闭
                  </button>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div><dt className="text-sub">状态</dt><dd className="text-ink">{detail.status}</dd></div>
                  <div><dt className="text-sub">耗时</dt><dd className="text-ink">{fmtElapsed(detail)}</dd></div>
                  <div><dt className="text-sub">token</dt><dd className="text-ink tabular-nums">{detail.token_usage}</dd></div>
                  <div><dt className="text-sub">错误码</dt><dd className="text-ink">{detail.error_code ?? '—'}</dd></div>
                </dl>

                <p className="mt-4 text-xs font-medium text-sub">节点</p>
                <ol className="mt-1 space-y-1" data-testid="drawer-nodes">
                  {detail.nodes.map((n) => (
                    <li key={n.seq} className="flex items-center justify-between rounded bg-bg px-2.5 py-1.5 text-xs">
                      <span className="text-ink">{n.seq}. {n.node_name}</span>
                      <span className="flex items-center gap-2 text-sub">
                        {n.retry_count > 0 && <span>重试 {n.retry_count}/3</span>}
                        <span>{n.status}</span>
                        {n.error && (
                          <span className="max-w-[18rem] text-danger">
                            <Ellipsis text={n.error} />
                          </span>
                        )}
                      </span>
                    </li>
                  ))}
                </ol>

                <p className="mt-4 text-xs font-medium text-sub">产物</p>
                {detail.status === 'success' ? (
                  <div className="mt-1 text-sm" data-testid="drawer-products">
                    <RouterLink
                      to={detail.kind === 'script' ? `/workbench/script/review/${detail.id}` : `/workbench/topic/review/${detail.id}`}
                      className="text-primary hover:underline"
                    >
                      进入{detail.kind === 'script' ? '双稿裁决' : '选题裁决'} →
                    </RouterLink>
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-sub" data-testid="drawer-no-products">
                    未采纳产物不对外展示
                  </p>
                )}

                <button
                  type="button"
                  disabled={rerunning}
                  className="mt-5 w-full rounded bg-primary py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
                  data-testid="drawer-rerun"
                  onClick={() => void rerun()}
                >
                  {rerunning ? '发起中…' : '复用输入快照重跑'}
                </button>
              </>
            )}
          </aside>
        </div>
      )}
    </AppShell>
  )
}
