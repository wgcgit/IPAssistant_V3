/** P14 卡片裁决：三列卡网格（候选+被拦全量）；已裁决 n/N 进度条（分母=total_cards）；
 * blocked 橙灰遮罩只读；驳回弹层 ≥10 字实时计数；批量采纳；导出 JSON 前端下载。 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { CardRisk, TopicCard } from '../api/types'
import AppShell from '../components/AppShell'

function ScoreBar({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-9 shrink-0 text-xs text-sub">{label}</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded bg-bg">
        <div className="h-full rounded bg-primary/60" style={{ width: `${(value / 5) * 100}%` }} />
      </div>
      <span className="w-3 text-right text-xs tabular-nums text-sub">{value}</span>
    </div>
  )
}

function RiskBadge({ risk }: { risk: CardRisk }) {
  const system = risk.source === 'system'
  return (
    <span
      className={`inline-block rounded px-1.5 py-0.5 text-xs ${
        system ? 'bg-blocked/10 text-blocked' : 'bg-primary/5 text-sub'
      }`}
      data-testid={system ? 'risk-system' : 'risk-model'}
    >
      {risk.text}
    </span>
  )
}

function TopicCardView({
  card,
  onAdopt,
  onReject,
}: {
  card: TopicCard
  onAdopt: (c: TopicCard) => void
  onReject: (c: TopicCard) => void
}) {
  const [showReason, setShowReason] = useState(false)
  const totalOk = card.scores.total >= 3.6 && card.scores.diff >= 3
  const copyTitle = (text: string) => {
    void navigator.clipboard?.writeText(text)
  }

  if (card.status === 'blocked') {
    return (
      <div className="relative overflow-hidden rounded border border-blocked/30 bg-surface shadow-card" data-testid={`card-blocked-${card.id}`}>
        <div className="pointer-events-none select-none p-4 opacity-40">
          <p className="text-xs text-sub">{card.display_no} · 第 {card.seq} 张</p>
          <p className="mt-1 line-clamp-2 text-sm font-medium text-ink">{card.claim}</p>
        </div>
        <div className="flex items-center justify-between border-t border-blocked/20 bg-blocked/5 px-4 py-2">
          <span className="rounded bg-blocked/10 px-2 py-0.5 text-xs text-blocked">被系统拦截</span>
          <button
            type="button"
            className="text-xs text-blocked hover:underline"
            onClick={() => setShowReason((v) => !v)}
          >
            {showReason ? '收起拦截原因' : '查看拦截原因'}
          </button>
        </div>
        {showReason && <p className="px-4 pb-3 text-xs text-blocked">{card.blocked_reason}</p>}
      </div>
    )
  }

  return (
    <div className="flex flex-col rounded border border-line bg-surface p-4 shadow-card" data-testid={`card-${card.id}`}>
      <div className="flex items-center justify-between">
        <span className="font-mono text-xs text-sub">{card.display_no}</span>
        <span className="rounded bg-bg px-2 py-0.5 text-xs text-sub">第 {card.seq} 张</span>
      </div>
      <p className="mt-2 text-sm font-medium leading-snug text-ink">{card.claim}</p>

      {/* 三标题 + 钩子小标 + 复制 */}
      <ul className="mt-2 space-y-1">
        {card.titles.map((t) => (
          <li key={t.type} className="flex items-center gap-2 text-xs">
            <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-primary">{t.type}</span>
            <span className="min-w-0 flex-1 truncate text-ink">{t.text}</span>
            <button
              type="button"
              aria-label={`复制标题 ${t.text}`}
              className="shrink-0 text-sub hover:text-primary"
              onClick={() => copyTitle(t.text)}
            >
              复制
            </button>
          </li>
        ))}
      </ul>

      {/* 差异化对照 */}
      <dl className="mt-2 space-y-0.5 rounded bg-bg px-2 py-1.5 text-xs">
        <div className="flex gap-1">
          <dt className="shrink-0 text-sub">别人：</dt>
          <dd className="text-ink/80">{card.angle.others}</dd>
        </div>
        <div className="flex gap-1">
          <dt className="shrink-0 text-sub">我来：</dt>
          <dd className="text-ink/80">{card.angle.mine}</dd>
        </div>
      </dl>

      {/* 痛点引文 */}
      <ul className="mt-2 space-y-0.5 text-xs text-sub">
        {card.pain_refs.map((p) => (
          <li key={p.no}>「{p.text}」</li>
        ))}
      </ul>

      {/* 对标 Chip（置灰，快照页 M5 开放） */}
      <div className="mt-2 flex flex-wrap gap-1">
        {card.ref_snapshots.length === 0 ? (
          <span className="rounded bg-bg px-1.5 py-0.5 text-xs text-sub/60">未引用竞品骨架</span>
        ) : (
          card.ref_snapshots.map((r) => (
            <span
              key={r.snapshot_id}
              title="快照页 M5 开放"
              className="cursor-not-allowed rounded bg-bg px-1.5 py-0.5 text-xs text-sub/60"
            >
              快照 #{r.snapshot_id}
            </span>
          ))
        )}
      </div>

      {/* 四维条 + 总分 */}
      <div className="mt-3 space-y-1 border-t border-line pt-2">
        <ScoreBar label="痛点" value={card.scores.pain} />
        <ScoreBar label="差异" value={card.scores.diff} />
        <ScoreBar label="好讲" value={card.scores.talk} />
        <ScoreBar label="钩子" value={card.scores.hook} />
        <p className={`text-right text-sm font-semibold ${totalOk ? 'text-success' : 'text-danger'}`}>
          总分 {card.scores.total.toFixed(1)}
        </p>
      </div>

      {/* 风险徽标 */}
      {card.risks.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {card.risks.map((r, i) => (
            <RiskBadge key={i} risk={r} />
          ))}
        </div>
      )}

      <div className="mt-auto flex justify-end gap-3 pt-3">
        <button type="button" className="text-sm text-sub hover:text-danger" onClick={() => onReject(card)}>
          驳回
        </button>
        <button
          type="button"
          className="rounded bg-primary px-4 py-1.5 text-sm font-medium text-white hover:opacity-90"
          onClick={() => onAdopt(card)}
        >
          采纳
        </button>
      </div>
    </div>
  )
}

export default function ReviewPage() {
  const { id } = useParams()
  const runId = Number(id)
  const [cards, setCards] = useState<TopicCard[]>([])
  const [totalCards, setTotalCards] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const [rejecting, setRejecting] = useState<TopicCard | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [rejectError, setRejectError] = useState('')
  const [busy, setBusy] = useState(false)

  const reload = useCallback(() => {
    return api
      .runTopics(runId)
      .then((out) => {
        setCards(out.items)
        setTotalCards(out.total_cards)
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

  const candidates = cards.filter((c) => c.status === 'candidate')
  const adjudicated = totalCards - candidates.length

  const adopt = async (card: TopicCard) => {
    try {
      await api.adoptTopic(card.id)
      showToast(`已采纳 ${card.display_no}`)
      void reload()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '采纳失败')
    }
  }

  const adoptAll = async () => {
    try {
      const out = await api.adoptAll(runId)
      showToast(`已批量采纳 ${out.adopted} 张`)
      void reload()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '批量采纳失败')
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
      await api.rejectTopic(rejecting.id, rejectReason.trim())
      showToast(`已驳回 ${rejecting.display_no}，下一轮将作为负样本`)
      setRejecting(null)
      setRejectReason('')
      void reload()
    } catch (err) {
      setRejectError(err instanceof ApiError ? err.message : '驳回失败')
    } finally {
      setBusy(false)
    }
  }

  const exportJson = () => {
    const payload = cards.map((c) => ({
      display_no: c.display_no,
      claim: c.claim,
      titles: c.titles,
      angle: c.angle,
      pain_refs: c.pain_refs,
      scores: c.scores,
      risks: c.risks,
      status: c.status,
    }))
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `选题卡-运行${runId}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const done = useMemo(() => candidates.length === 0 && !loading, [candidates, loading])

  return (
    <AppShell title={`选题裁决 · 运行 #${runId}`}>
      {error && (
        <p role="alert" className="mb-3 text-sm text-danger">
          {error}
        </p>
      )}
      {loading ? (
        <p className="p-8 text-center text-sm text-sub">加载中…</p>
      ) : (
        <>
          {/* 进度 + 操作条 */}
          <div className="mb-4 flex items-center justify-between rounded border border-line bg-surface px-4 py-3 shadow-card">
            <div className="flex items-center gap-3" data-testid="adjudication-progress">
              <span className="text-sm text-ink">
                已裁决 {adjudicated}/{totalCards}
              </span>
              <div className="h-2 w-40 overflow-hidden rounded bg-bg">
                <div
                  className="h-full rounded bg-primary transition-all"
                  style={{ width: `${totalCards > 0 ? (adjudicated / totalCards) * 100 : 0}%` }}
                />
              </div>
              {done && (
                <span className="text-xs text-success" data-testid="all-done">
                  全部裁决完成
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <button type="button" className="rounded border border-line px-3 py-1.5 text-xs text-sub hover:bg-bg" onClick={exportJson}>
                导出 JSON
              </button>
              <button
                type="button"
                className="rounded bg-primary px-4 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-40"
                disabled={candidates.length === 0}
                onClick={() => void adoptAll()}
                data-testid="adopt-all"
              >
                批量采纳（{candidates.length}）
              </button>
            </div>
          </div>

          {/* 三列卡网格 */}
          <div className="grid grid-cols-3 gap-3" data-testid="card-grid">
            {cards.map((card) => (
              <TopicCardView key={card.id} card={card} onAdopt={(c) => void adopt(c)} onReject={setRejecting} />
            ))}
          </div>
          {cards.length === 0 && (
            <p className="rounded border border-line bg-surface p-8 text-center text-sm text-sub">
              本轮没有落库的选题卡
            </p>
          )}
        </>
      )}

      {/* 驳回弹层 */}
      {rejecting && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/50">
          <div className="w-[440px] rounded-lg border border-line bg-surface p-6 shadow-card" data-testid="reject-modal">
            <h2 className="text-base font-semibold text-ink">驳回 {rejecting.display_no}</h2>
            <p className="mt-1 text-xs text-sub">被驳回的主张会归档，并在下一轮生成时作为负样本注入</p>
            <textarea
              className="mt-3 w-full rounded border border-line px-3 py-2 text-sm"
              rows={3}
              maxLength={500}
              aria-label="驳回理由"
              placeholder="为什么驳回？至少 10 字（例：和上一条主张重复，且没有案例支撑）"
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
