/** P00 工作台首页（M6 规格 §4）：页头两按钮 + 账号摘要条 + 三待办卡 + 最近运行/语料体检。 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { RunListItem, SummaryOut } from '../api/types'
import AppShell from '../components/AppShell'

const KIND_LABEL: Record<string, string> = { topic: '选题', script: '写稿' }

const STATUS_STYLE: Record<string, string> = {
  success: 'bg-success/10 text-success',
  partial: 'bg-unpub/10 text-unpub',
  blocked: 'bg-blocked/10 text-blocked',
  failed: 'bg-danger/10 text-danger',
  running: 'bg-primary/10 text-primary',
  queued: 'bg-bg text-sub',
}

function fmtTime(v: string | null): string {
  return v ? v.replace('T', ' ').slice(5, 16) : '—'
}

function fmtElapsed(run: { started_at: string | null; finished_at: string | null }): string {
  if (!run.started_at) return '—'
  const end = run.finished_at ? new Date(run.finished_at).getTime() : Date.now()
  const sec = Math.max(0, Math.round((end - new Date(run.started_at).getTime()) / 1000))
  return sec >= 60 ? `${Math.floor(sec / 60)}m${sec % 60}s` : `${sec}s`
}

function TodoCard({
  label,
  unit,
  count,
  caption,
  to,
  testid,
}: {
  label: string
  unit: string
  count: number
  caption: string
  to: string | null
  testid: string
}) {
  const grey = count === 0 || !to
  const inner = (
    <div
      className={`flex items-center justify-between rounded border border-line bg-surface p-5 shadow-card ${
        grey ? 'opacity-60' : 'cursor-pointer hover:border-primary/40'
      }`}
      data-testid={testid}
    >
      <div>
        <p className="text-xs text-sub">{label}</p>
        <p className="mt-1 text-3xl font-semibold tabular-nums text-ink">
          {count}
          <span className="ml-1 text-sm font-normal text-sub">{count === 0 ? '暂无' : unit}</span>
        </p>
        <p className="mt-1 text-xs text-sub/70">{count === 0 ? '暂无待处理' : caption}</p>
      </div>
      {!grey && <span className="text-lg text-sub/50">→</span>}
    </div>
  )
  return grey ? inner : <Link to={to}>{inner}</Link>
}

export default function WorkbenchPage() {
  const [summary, setSummary] = useState<SummaryOut | null>(null)
  const [runs, setRuns] = useState<RunListItem[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    Promise.all([api.getSummary(), api.listRuns(1, 8)])
      .then(([sum, runOut]) => {
        setSummary(sum)
        setRuns(runOut.items)
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : '加载失败'))
      .finally(() => setLoading(false))
  }, [])

  const corpusEmpty =
    !!summary &&
    summary.corpus.competitor === 0 &&
    summary.corpus.history === 0 &&
    summary.corpus.types === 0 &&
    summary.corpus.unpublished_backup === 0
  const allEmpty = !!summary && summary.pending_topic_cards === 0 && summary.pending_drafts === 0 && summary.low_confidence_runs === 0 && corpusEmpty
  const noProfile = !!summary && summary.track === ''
  const updated = summary?.profile_updated_at ? summary.profile_updated_at.slice(5, 10).replace('-', '-') : ''

  return (
    <AppShell title="工作台">
      {error && (
        <p role="alert" className="mb-3 text-sm text-danger">
          {error}
        </p>
      )}

      {/* 页头：主操作只有一个实心（附录 A） */}
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold text-ink">工作台</h1>
        <div className="flex gap-2">
          <Link to="/workbench/script" className="rounded border border-line px-4 py-2 text-sm text-ink hover:bg-bg">
            开始写稿
          </Link>
          <Link
            to="/workbench/topic"
            className="rounded bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90"
            data-testid="new-topic-btn"
          >
            新建选题
          </Link>
        </div>
      </div>

      {/* 账号摘要条（可点进档案；track 为空 → 引导文案，拍板二轮第 9 条） */}
      {summary && (
        <Link
          to="/profile"
          className="mt-4 flex items-center gap-6 rounded border border-line bg-surface px-4 py-3 text-sm shadow-card hover:border-primary/40"
          data-testid="summary-strip"
        >
          <span className="text-sub">
            账号 <span className="font-medium text-ink">{summary.account}</span>
          </span>
          {noProfile ? (
            <span className="font-medium text-primary" data-testid="no-profile-hint">
              还没填档案 →
            </span>
          ) : (
            <>
              <span className="text-sub">
                赛道 <span className="text-ink">{summary.track}</span>
              </span>
              <span className="text-sub">
                实测语速 <span className="tabular-nums text-ink">{summary.speed_wpm}</span> 字每分
              </span>
              <span className="text-sub">
                档案更新于 <span className="text-ink">{updated}</span>
              </span>
            </>
          )}
        </Link>
      )}

      {/* 三张待办卡（拍板②③） */}
      <div className="mt-4 grid grid-cols-3 gap-4">
        <TodoCard
          label="待裁决选题卡"
          unit="张"
          count={summary?.pending_topic_cards ?? 0}
          caption="去运行页裁决未处理的卡"
          to={summary?.pending_topic_run_id ? `/workbench/topic/review/${summary.pending_topic_run_id}` : null}
          testid="todo-topics"
        />
        <TodoCard
          label="待采纳稿件"
          unit="篇"
          count={summary?.pending_drafts ?? 0}
          caption="去 A/B 对比页采纳或驳回"
          to={summary?.pending_draft_run_id ? `/workbench/script/review/${summary.pending_draft_run_id}` : null}
          testid="todo-drafts"
        />
        <TodoCard
          label="低置信运行"
          unit="个"
          count={summary?.low_confidence_runs ?? 0}
          caption="素材不足的运行，建议补语料后重跑"
          to="/runs"
          testid="todo-lowconf"
        />
      </div>

      {/* 下半区 2:1 */}
      <div className="mt-4 flex gap-4">
        <section className="min-w-0 flex-[2] rounded border border-line bg-surface p-4 shadow-card">
          <p className="text-sm font-medium text-ink">最近运行</p>
          {runs.length === 0 ? (
            <p className="mt-3 text-sm text-sub" data-testid="recent-runs-empty">
              还没有运行记录
            </p>
          ) : (
            <ul className="mt-2 space-y-1.5" data-testid="recent-runs">
              {runs.map((r) => (
                <li key={r.id}>
                  <Link
                    to={`/runs?run=${r.id}`}
                    className="flex items-center gap-3 rounded border border-line px-3 py-2 text-sm hover:bg-bg"
                    data-testid={`recent-run-${r.id}`}
                  >
                    <span className="w-10 shrink-0 text-ink">{KIND_LABEL[r.kind] ?? r.kind}</span>
                    <span className={`rounded px-2 py-0.5 text-xs ${STATUS_STYLE[r.status] ?? 'bg-bg text-sub'}`}>
                      {r.status}
                    </span>
                    {r.low_confidence && <span className="rounded bg-lowconf/10 px-2 py-0.5 text-xs text-lowconf">低置信</span>}
                    <span className="min-w-0 flex-1 truncate text-sub">{fmtTime(r.started_at)}</span>
                    <span className="shrink-0 tabular-nums text-sub">{fmtElapsed(r)}</span>
                    <span className="shrink-0 tabular-nums text-sub/70">{r.token_usage} tok</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link to="/runs" className="mt-3 inline-block text-xs text-primary hover:underline" data-testid="view-all-runs">
            查看全部 →
          </Link>
        </section>

        <section className="min-w-0 flex-1 rounded border border-line bg-surface p-4 shadow-card">
          <p className="text-sm font-medium text-ink">语料体检</p>
          <ul className="mt-2 space-y-1.5 text-sm" data-testid="corpus-health">
            <li
              className={`flex items-center justify-between rounded px-2 py-1.5 ${
                (summary?.corpus.competitor ?? 0) < 3 ? 'bg-unpub/10' : ''
              }`}
              data-testid="health-competitor"
            >
              <span className="text-sub">竞品文章</span>
              <span className={`tabular-nums ${(summary?.corpus.competitor ?? 0) < 3 ? 'font-medium text-unpub' : 'text-ink'}`}>
                {summary?.corpus.competitor ?? 0} 篇{(summary?.corpus.competitor ?? 0) < 3 && <span className="ml-1 text-xs">· 建议至少 3 篇</span>}
              </span>
            </li>
            <li className="flex items-center justify-between px-2 py-1.5">
              <span className="text-sub">历史文章</span>
              <span className="tabular-nums text-ink">{summary?.corpus.history ?? 0} 篇</span>
            </li>
            <li className="flex items-center justify-between px-2 py-1.5">
              <span className="text-sub">类型标签</span>
              <span className="tabular-nums text-ink">{summary?.corpus.types ?? 0} 个</span>
            </li>
            <li className="flex items-center justify-between px-2 py-1.5">
              <span className="text-sub">未发布备选稿</span>
              <span className="tabular-nums text-ink">{summary?.corpus.unpublished_backup ?? 0} 篇</span>
            </li>
          </ul>
          {allEmpty && (
            <div className="mt-3 rounded border border-primary/30 bg-primary/5 p-3" data-testid="empty-guide">
              <p className="text-xs text-sub">先填账号档案 → 再投喂 3 篇竞品文章</p>
              <Link
                to="/profile"
                className="mt-2 inline-block rounded bg-primary px-3 py-1.5 text-xs font-medium text-white hover:opacity-90"
                data-testid="go-profile-btn"
              >
                去填账号档案
              </Link>
            </div>
          )}
        </section>
      </div>

      {loading && !summary && !error && <p className="mt-6 text-center text-sm text-sub">加载中…</p>}
    </AppShell>
  )
}
