/** P17 双稿裁决：顶部共用主张条；等宽双栏（S 编号+结构 Chip / 六段正文+秒数 / 指标条同行对齐 /
 * 未通过项摘要+成对按钮同基线）；单栏采纳后另一栏置灰「本轮已锁定」；驳回弹层 ≥10 字；
 * run=blocked 整页原因清单；导出提词卡置灰提示 M5（规格 §6）。 */
import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useParams } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { ComplianceHit, ComplianceInfo, EssayKey, RunDetail, ScriptArticleItem } from '../api/types'
import AppShell from '../components/AppShell'

const ESSAY_KEYS: EssayKey[] = ['a', 'b']
const ESSAY_LABELS: Record<EssayKey, string> = { a: '稿 A', b: '稿 B' }

function HitBadge({ hit }: { hit: ComplianceHit }) {
  const system = hit.source === 'system'
  return (
    <span
      className={`inline-block rounded px-1.5 py-0.5 text-xs ${
        system ? 'bg-blocked/10 text-blocked' : 'bg-primary/5 text-sub'
      }`}
      data-testid={system ? 'hit-system' : 'hit-model'}
    >
      {hit.text}
    </span>
  )
}

/** 指标行：两栏同行对齐，差异超阈值高亮（规格 §6）。 */
function MetricRow({
  label,
  a,
  b,
  render,
  highlight,
  testid,
}: {
  label: string
  a: string
  b: string
  render?: (v: string) => ReactNode
  highlight?: boolean
  testid?: string
}) {
  const cell = (v: string) =>
    render ? (
      render(v)
    ) : (
      <span className={highlight ? 'font-medium text-unpub' : 'text-ink'}>{v}</span>
    )
  return (
    <div className="flex items-center gap-2 text-xs" data-testid={testid}>
      <span className="w-[7.5em] shrink-0 text-sub">{label}</span>
      <span className="flex-1 text-right tabular-nums">{cell(a)}</span>
      <span className="flex-1 text-right tabular-nums">{cell(b)}</span>
    </div>
  )
}

function pct(v: number | undefined): string {
  return `${((v ?? 0) * 100).toFixed(0)}%`
}

export default function ScriptReviewPage() {
  const { id } = useParams()
  const runId = Number(id)
  const [items, setItems] = useState<ScriptArticleItem[]>([])
  const [essayOf, setEssayOf] = useState<Record<number, EssayKey>>({})
  const [claimText, setClaimText] = useState('')
  const [run, setRun] = useState<RunDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const [rejecting, setRejecting] = useState<ScriptArticleItem | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [rejectError, setRejectError] = useState('')
  const [busy, setBusy] = useState(false)

  const reload = useCallback(() => {
    return Promise.all([api.runArticles(runId), api.getRun(runId)])
      .then(([arts, runDetail]) => {
        setItems(arts.items)
        setClaimText(arts.claim ?? '')
        setRun(runDetail)
        const map: Record<number, EssayKey> = {}
        const articles: Partial<Record<EssayKey, number | null>> = runDetail.result.articles ?? {}
        for (const key of ESSAY_KEYS) {
          const aid = articles[key]
          if (aid) map[aid] = key
        }
        setEssayOf(map)
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : '加载失败'))
      .finally(() => setLoading(false))
  }, [runId])

  useEffect(() => {
    void reload()
  }, [reload])

  const showToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(''), 2500)
  }

  const adoptedAny = items.some((i) => i.status === 'adopted')

  const adopt = async (item: ScriptArticleItem) => {
    try {
      await api.adoptArticle(item.id)
      showToast(`已采纳 ${item.display_no}，计数已回写选题`)
      void reload()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '采纳失败')
    }
  }

  const submitReject = async () => {
    if (!rejecting) return
    if (rejectReason.trim().length < 10) {
      setRejectError('驳回理由至少 10 字')
      return
    }
    setRejectError('')
    setBusy(true)
    try {
      await api.rejectArticle(rejecting.id, rejectReason.trim())
      showToast(`已驳回 ${rejecting.display_no}，下一轮写稿将作为负样本`)
      setRejecting(null)
      setRejectReason('')
      void reload()
    } catch (err) {
      setRejectError(err instanceof ApiError ? err.message : '驳回失败')
    } finally {
      setBusy(false)
    }
  }

  if (error) {
    return (
      <AppShell title={`双稿裁决 · 运行 #${runId}`}>
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      </AppShell>
    )
  }
  if (loading) {
    return (
      <AppShell title={`双稿裁决 · 运行 #${runId}`}>
        <p className="p-8 text-center text-sm text-sub">加载中…</p>
      </AppShell>
    )
  }

  // run=blocked：两篇全拦 → 整页原因清单、无操作按钮（规格 §6）
  const runBlocked = run?.status === 'blocked'
  if (runBlocked) {
    const compliance: Partial<Record<EssayKey, ComplianceInfo>> = run?.result.compliance ?? {}
    return (
      <AppShell title={`双稿裁决 · 运行 #${runId}`}>
        <div className="rounded border border-blocked/30 bg-surface p-6 shadow-card" data-testid="blocked-panel">
          <h2 className="text-base font-semibold text-blocked">本轮两篇稿件均被合规拦截，未落库</h2>
          {claimText && <p className="mt-2 text-sm text-sub">本轮主张：{claimText}</p>}
          <ul className="mt-4 space-y-3" data-testid="blocked-reasons">
            {ESSAY_KEYS.map((key) => (
              <li key={key}>
                <p className="text-sm font-medium text-ink">{ESSAY_LABELS[key]}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {(compliance[key]?.hits ?? []).map((h, i) => (
                    <HitBadge key={i} hit={h} />
                  ))}
                  {(compliance[key]?.hits ?? []).length === 0 && (
                    <span className="text-xs text-sub">{run?.result.error ?? '未产生稿件'}</span>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-sub">
            可回
            <a className="text-primary hover:underline" href="/workbench/script">
              写稿输入页
            </a>
            调整口径后重开一轮
          </p>
        </div>
      </AppShell>
    )
  }

  const metrics = (key: EssayKey): ScriptArticleItem | undefined =>
    items.find((i) => essayOf[i.id] === key)

  const itemA = metrics('a')
  const itemB = metrics('b')
  const pctDiff = (x: number, y: number) => (x + y === 0 ? 0 : Math.abs(x - y) / ((x + y) / 2))

  return (
    <AppShell title={`双稿裁决 · 运行 #${runId}`}>
      {/* 顶部固定共用主张条 */}
      <div className="sticky top-0 z-10 rounded border border-line bg-surface px-4 py-3 shadow-card" data-testid="claim-bar">
        <p className="text-xs font-medium text-sub">本轮共用主张</p>
        <p className="mt-0.5 text-sm text-ink">{claimText || '—'}</p>
      </div>

      {/* 指标表头行（与栏对齐） */}
      <div className="mt-4 flex items-center gap-2 text-xs text-sub" data-testid="metric-header">
        <span className="w-[7.5em] shrink-0">指标（A | B）</span>
        <span className="flex-1 text-right">{itemA ? itemA.display_no : '—'}</span>
        <span className="flex-1 text-right">{itemB ? itemB.display_no : '—'}</span>
      </div>
      <div className="mt-1 space-y-1 rounded border border-line bg-surface px-4 py-3 shadow-card">
        <MetricRow
          label="字数"
          a={itemA ? String(itemA.word_count) : '—'}
          b={itemB ? String(itemB.word_count) : '—'}
          highlight={itemA != null && itemB != null && pctDiff(itemA.word_count, itemB.word_count) > 0.1}
          testid="metric-words"
        />
        <MetricRow
          label="预估时长"
          a={itemA ? `${itemA.est_duration_sec}s${itemA.timing_ok ? '' : '（未达标）'}` : '—'}
          b={itemB ? `${itemB.est_duration_sec}s${itemB.timing_ok ? '' : '（未达标）'}` : '—'}
          render={(v) => {
            const bad = v.includes('未达标')
            return <span className={bad ? 'text-danger' : 'text-success'} data-testid="timing-cell">{v}</span>
          }}
          testid="metric-duration"
        />
        <MetricRow
          label="单句超标率"
          a={itemA ? pct(itemA.indicator.sentence_overrun_rate) : '—'}
          b={itemB ? pct(itemB.indicator.sentence_overrun_rate) : '—'}
          highlight={
            itemA != null &&
            itemB != null &&
            Math.abs((itemA.indicator.sentence_overrun_rate ?? 0) - (itemB.indicator.sentence_overrun_rate ?? 0)) > 0.05
          }
          testid="metric-overrun"
        />
        <MetricRow
          label="书面词命中"
          a={itemA ? String(itemA.indicator.formal_word_hits ?? 0) : '—'}
          b={itemB ? String(itemB.indicator.formal_word_hits ?? 0) : '—'}
          highlight={
            itemA != null &&
            itemB != null &&
            Math.abs((itemA.indicator.formal_word_hits ?? 0) - (itemB.indicator.formal_word_hits ?? 0)) >= 1
          }
          testid="metric-formal"
        />
        <MetricRow
          label="复用率"
          a={itemA ? pct(itemA.indicator.reuse_rate) : '—'}
          b={itemB ? pct(itemB.indicator.reuse_rate) : '—'}
          highlight={
            itemA != null &&
            itemB != null &&
            Math.abs((itemA.indicator.reuse_rate ?? 0) - (itemB.indicator.reuse_rate ?? 0)) > 0.05
          }
          testid="metric-reuse"
        />
      </div>

      {/* 等宽双栏 */}
      <div className="mt-4 grid grid-cols-2 items-stretch gap-4" data-testid="review-columns">
        {ESSAY_KEYS.map((key) => {
          const item = metrics(key)
          if (item == null) {
            // 单栏缺失两种来由：被拦（partial，不落库）或已驳回（行删+负样本归档）
            const wasBlocked = run?.result.compliance?.[key]?.blocked ?? false
            return (
              <section
                key={`miss-${key}`}
                className="rounded border border-blocked/30 bg-surface p-6 text-center shadow-card"
                data-testid={`essay-missing-${key}`}
              >
                <p className="text-sm text-blocked" data-testid={`missing-reason-${key}`}>
                  {wasBlocked ? '本篇被拦，不可见' : '本篇已驳回，已归档为负样本'}
                </p>
                <p className="mt-1 text-xs text-sub">
                  {wasBlocked ? '被拦稿件不落库，拦截原因见运行页横幅' : '下一轮写稿时作为负样本注入'}
                </p>
              </section>
            )
          }
          const locked = adoptedAny && item.status === 'draft'
          return (
            <section
              key={key}
              className={`flex flex-col rounded border border-line bg-surface p-4 shadow-card ${locked ? 'opacity-50' : ''}`}
              data-testid={`essay-col-${key}`}
            >
              {/* 栏头：S 编号 + 稿别 + 结构 Chip（无按钮） */}
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <span className="font-mono text-xs text-sub">{item.display_no}</span>
                  <span className="text-sm font-semibold text-ink">{ESSAY_LABELS[key]}</span>
                </span>
                <span className="rounded bg-primary/10 px-2 py-0.5 text-xs text-primary" data-testid={`structure-chip-${key}`}>
                  {item.structure_type}
                  {item.structure_reason ? ` · ${item.structure_reason}` : ''}
                </span>
              </div>

              {/* 六段正文 */}
              <div className="mt-3 space-y-2">
                {item.paragraphs.map((p) => (
                  <div key={p.label}>
                    <p className="text-xs font-medium text-primary">
                      {p.label}
                      {p.seconds != null && <span className="ml-1 font-normal text-sub/70">{p.seconds}s</span>}
                    </p>
                    <p className="mt-0.5 text-sm leading-relaxed text-ink/90">{p.text}</p>
                  </div>
                ))}
              </div>

              {/* 栏底：未通过项摘要 + 成对按钮（严格同基线） */}
              <div className="mt-auto pt-4">
                {(item.indicator.hits ?? []).length > 0 && (
                  <div className="mb-3 flex flex-wrap gap-1" data-testid={`hits-${key}`}>
                    {item.indicator.hits.map((h, i) => (
                      <HitBadge key={i} hit={h} />
                    ))}
                  </div>
                )}
                <div className="flex items-center justify-between border-t border-line pt-3">
                  {item.status === 'adopted' ? (
                    <span className="text-sm font-medium text-success" data-testid={`adopted-flag-${key}`}>
                      已采纳
                    </span>
                  ) : (
                    <span className="text-xs text-sub">未通过项如左；驳回将作为下一轮负样本</span>
                  )}
                  {item.status === 'adopted' ? (
                    <span />
                  ) : locked ? (
                    <span className="text-xs text-sub" data-testid={`locked-flag-${key}`}>
                      本轮已锁定
                    </span>
                  ) : (
                    <span className="flex gap-3">
                      <button
                        type="button"
                        className="rounded border border-danger px-4 py-1.5 text-sm text-danger hover:bg-danger/5"
                        data-testid={`reject-btn-${key}`}
                        onClick={() => {
                          setRejecting(item)
                          setRejectReason('')
                          setRejectError('')
                        }}
                      >
                        驳回
                      </button>
                      <button
                        type="button"
                        className="rounded bg-success px-4 py-1.5 text-sm font-medium text-white hover:opacity-90"
                        data-testid={`adopt-btn-${key}`}
                        onClick={() => void adopt(item)}
                      >
                        采纳
                      </button>
                    </span>
                  )}
                </div>
              </div>
            </section>
          )
        })}
      </div>

      {/* 吸底导出条（M5 置灰） */}
      <div className="sticky bottom-0 flex items-center justify-between border-t border-line bg-bg py-3">
        <p className="text-xs text-sub">两篇同主张异结构，按 PRD 只采纳一篇；未采纳稿进入备选库（M5 开放）</p>
        <span
          className="cursor-not-allowed rounded border border-line px-4 py-2 text-sm text-sub/50"
          title="导出提词卡 M5 开放"
          data-testid="export-card-disabled"
        >
          导出提词卡（M5 开放）
        </span>
      </div>

      {/* 驳回弹层 */}
      {rejecting && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/50">
          <div className="w-[440px] rounded-lg border border-line bg-surface p-6 shadow-card" data-testid="reject-modal">
            <h2 className="text-base font-semibold text-ink">驳回 {rejecting.display_no}</h2>
            <p className="mt-1 text-xs text-sub">稿件会删除并归档为负样本，下一轮写稿时注入</p>
            <textarea
              className="mt-3 w-full rounded border border-line px-3 py-2 text-sm"
              rows={3}
              maxLength={500}
              aria-label="驳回理由"
              placeholder="为什么驳回？至少 10 字（例：开头太慢，论证段没有案例支撑）"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
            <p className={`mt-1 text-right text-xs ${rejectReason.trim().length >= 10 ? 'text-success' : 'text-sub'}`}>
              {rejectReason.trim().length}/10 字起
            </p>
            {rejectError && (
              <p role="alert" className="text-sm text-danger">
                {rejectError}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="rounded border border-line px-4 py-2 text-sm text-sub hover:bg-bg"
                onClick={() => {
                  setRejecting(null)
                  setRejectReason('')
                  setRejectError('')
                }}
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                className="rounded bg-danger px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
                onClick={() => void submitReject()}
              >
                确认驳回
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div role="status" data-testid="toast" className="fixed bottom-6 right-6 rounded border border-success/30 bg-surface px-4 py-2 text-sm text-success shadow-card">
          {toast}
        </div>
      )}
    </AppShell>
  )
}
