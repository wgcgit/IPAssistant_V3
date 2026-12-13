/** P16 写稿运行中：2s 轮询 run 详情；左六节点竖列（claim 可呈 blocked 橙盾）；右双栏稿位随
 * structures/drafts/timing/compliance 增量填充；claim 二选一面板；终态自动跳 P17；failed 映射 CTA（规格 §6）。 */
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { ComplianceHit, EssayKey, NodeLogItem, RunDetail } from '../api/types'
import AppShell from '../components/AppShell'

const NODE_LABELS: Record<string, string> = {
  claim: '主张定立',
  structure: '结构策划（A/B）',
  colloquial: '口语稿生成',
  timing: '时长校准',
  compliance: '合规双门',
  package: '包装落库',
}

const NODE_NAMES = Object.keys(NODE_LABELS)
const ESSAY_KEYS: EssayKey[] = ['a', 'b']

function NodeIcon({ status }: { status: NodeLogItem['status'] }) {
  const base = 'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs'
  switch (status) {
    case 'success':
      return <span className={`${base} bg-success/10 text-success`}>✓</span>
    case 'running':
      return (
        <span className={`${base} animate-spin border-2 border-primary border-t-transparent`} aria-label="运行中" />
      )
    case 'failed':
      return <span className={`${base} bg-danger/10 text-danger`}>✕</span>
    case 'blocked':
      return (
        <span className={`${base} bg-blocked/10 text-blocked`} aria-label="等待裁决">
          🛡
        </span>
      )
    case 'skipped':
      return <span className={`${base} bg-bg text-sub/50`}>—</span>
    default:
      return <span className={`${base} bg-bg text-sub/40`} aria-label="待运行">○</span>
  }
}

/** failed 时按 error_code 映射 CTA（规格 §6：claim 超时回 P15 重开；compliance_fail 提示重试入口 M5）。 */
function failedCta(code: string | null): { text: string; to: string; linkText: string } {
  if (code === 'claim_ambiguous_timeout') {
    return { text: '主张二选一等待超时', to: '/workbench/script', linkText: '回输入页重开一轮' }
  }
  if ((code ?? '').startsWith('compliance_fail')) {
    return { text: '改写后语言硬指标仍不达标', to: '/workbench/script', linkText: '回输入页重开（重试入口 M5 开放）' }
  }
  return { text: '本轮执行失败，可回输入页重开', to: '/workbench/script', linkText: '回到输入页' }
}

function HitBadge({ hit }: { hit: ComplianceHit }) {
  const system = hit.source === 'system'
  return (
    <span
      className={`inline-block rounded px-1.5 py-0.5 text-xs ${
        system ? 'bg-blocked/10 text-blocked' : 'bg-primary/5 text-sub'
      }`}
      data-testid={system ? 'risk-system' : 'risk-model'}
    >
      {hit.text}
    </span>
  )
}

export default function ScriptRunPage() {
  const { id } = useParams()
  const runId = Number(id)
  const navigate = useNavigate()
  const [run, setRun] = useState<RunDetail | null>(null)
  const [error, setError] = useState('')
  const [cancelRequested, setCancelRequested] = useState(false)
  const jumpedRef = useRef(false)

  useEffect(() => {
    let alive = true
    const tick = async () => {
      try {
        const detail = await api.getRun(runId)
        if (!alive) return
        setRun(detail)
        // 终态：success/partial/blocked → P17 裁决；failed 停在本页出 CTA
        if (
          !jumpedRef.current &&
          (detail.status === 'success' || detail.status === 'partial' || detail.status === 'blocked')
        ) {
          jumpedRef.current = true
          navigate(`/workbench/script/review/${detail.id}`, { replace: true })
          return
        }
        if (detail.status === 'queued' || detail.status === 'running') {
          window.setTimeout(tick, 2000)
        }
      } catch (err) {
        if (alive) setError(err instanceof ApiError ? err.message : '加载失败')
      }
    }
    void tick()
    return () => {
      alive = false
    }
  }, [runId, navigate])

  const cancel = async () => {
    if (!run) return
    if (!window.confirm('确定取消本轮运行？已完成的部分不会保留')) return
    try {
      await api.cancelRun(run.id)
      setCancelRequested(true)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '取消失败')
    }
  }

  const chooseClaim = async (claim: string) => {
    try {
      await api.claimChoice(runId, claim)
      // 选择受理后立即拉一次，等待环醒来前 UI 先给出反馈
      const detail = await api.getRun(runId)
      setRun(detail)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '选择失败')
    }
  }

  if (error) {
    return (
      <AppShell title={`写稿运行 #${id}`}>
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      </AppShell>
    )
  }
  if (!run) {
    return (
      <AppShell title={`写稿运行 #${id}`}>
        <p className="p-8 text-center text-sm text-sub">加载中…</p>
      </AppShell>
    )
  }

  const running = run.status === 'queued' || run.status === 'running'
  const failed = run.status === 'failed'
  const cta = failed ? failedCta(run.error_code) : null
  const result = run.result ?? {}
  const claimNode = run.nodes.find((n) => n.node_name === 'claim')
  const claimWaiting =
    running && Array.isArray(result.claim_candidates) && result.claim_candidates.length >= 2 && !result.claim_chosen
  const structures = result.structures
  const drafts = result.drafts
  const timing = result.timing
  const compliance = result.compliance

  return (
    <AppShell title={`写稿运行 #${run.id}`}>
      <div className="flex gap-5">
        {/* 左 · 六节点竖列 */}
        <aside className="w-[300px] shrink-0 rounded border border-line bg-surface p-4 shadow-card" data-testid="node-column">
          <p className="text-xs font-medium text-sub">运行节点</p>
          <ol className="mt-3 space-y-1">
            {(run.nodes.length > 0
              ? run.nodes
              : NODE_NAMES.map((name, i) => ({
                  seq: i + 1,
                  node_name: name,
                  status: 'pending' as const,
                  retry_count: 0,
                  error: null,
                  started_at: null,
                  finished_at: null,
                  duration_ms: null,
                }))
            ).map((node) => (
              <li key={node.seq} className="flex items-start gap-2 rounded px-2 py-1.5">
                <NodeIcon status={node.status} />
                <div className="min-w-0">
                  <p className={`text-sm ${node.status === 'skipped' ? 'text-sub/50' : 'text-ink'}`}>
                    {NODE_LABELS[node.node_name] ?? node.node_name}
                  </p>
                  {node.status === 'blocked' && (
                    <p className="text-xs text-blocked" data-testid="node-blocked-hint">
                      {node.node_name === 'claim' ? '模型给出两个并列主张，等你二选一' : node.error ?? ''}
                    </p>
                  )}
                  {node.status === 'failed' && node.error && (
                    <p className="mt-0.5 text-xs text-danger" data-testid={`node-error-${node.seq}`}>
                      {node.error}
                    </p>
                  )}
                  {node.retry_count > 0 && node.status !== 'pending' && (
                    <p className="text-xs text-sub">重试 {node.retry_count}/3</p>
                  )}
                  {node.status === 'success' && node.duration_ms != null && (
                    <p className="text-xs text-sub/70">{(node.duration_ms / 1000).toFixed(1)}s</p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </aside>

        {/* 右 · 横幅 + 双栏稿位 */}
        <div className="min-w-0 flex-1 space-y-4">
          {running && (
            <div className="rounded bg-primary/10 px-4 py-3" data-testid="banner-running">
              <div className="flex items-center justify-between">
                <p className="text-sm text-primary">正在写稿，两篇约需 1–3 分钟…</p>
                <button
                  type="button"
                  className="rounded border border-primary/40 px-3 py-1 text-xs text-primary hover:bg-primary/10"
                  onClick={() => void cancel()}
                >
                  {cancelRequested ? '取消已受理，等待节点边界…' : '取消运行'}
                </button>
              </div>
              {/* 拍板⑮：排队提示（claim 等待占用执行席时的静态说明） */}
              <p className="mt-1 text-xs text-primary/70">另一轮运行在等待主张二选一时，本轮会短暂排队</p>
            </div>
          )}
          {failed && (
            <div className="rounded bg-danger/10 px-4 py-3" data-testid="banner-failed">
              <p className="text-sm text-danger">
                运行失败
                {cancelRequested && run.error_code === 'cancelled_by_user' ? '（你取消了本轮运行）' : ''}
                {result.error ? `：${result.error}` : ''}
              </p>
              {cta && (
                <p className="mt-1 text-sm text-sub">
                  {cta.text}
                  <Link className="ml-2 text-primary hover:underline" to={cta.to}>
                    {cta.linkText}
                  </Link>
                </p>
              )}
              {/* 拍板⑯：claim 超时带候选重开 */}
              {run.error_code === 'claim_ambiguous_timeout' && (result.claim_candidates ?? []).length >= 2 && (
                <div className="mt-2 flex flex-wrap gap-2" data-testid="claim-retry">
                  <span className="text-xs text-sub">以候选主张重开：</span>
                  {(result.claim_candidates ?? []).map((c) => (
                    <Link
                      key={c}
                      to={`/workbench/script?claim=${encodeURIComponent(c)}`}
                      className="rounded border border-primary/40 px-2.5 py-1 text-xs text-primary hover:bg-primary/5"
                    >
                      {c.slice(0, 24)}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
          {run.low_confidence && !failed && (
            <div className="rounded bg-bg px-4 py-3 text-sm text-sub" data-testid="banner-low-confidence">
              本轮没有带参考素材，结果按低置信度处理，采纳前建议多做人工判断
            </div>
          )}

          {/* 双栏稿位 */}
          <div className="grid grid-cols-2 gap-4" data-testid="essay-columns">
            {ESSAY_KEYS.map((key) => {
              const structure = structures?.[key]
              const draft = drafts?.[key]
              const t = timing?.[key]
              const comp = compliance?.[key]
              return (
                <section key={key} className="rounded border border-line bg-surface p-4 shadow-card" data-testid={`essay-${key}`}>
                  <p className="text-xs font-medium text-sub">
                    稿 {key.toUpperCase()}
                    {structure && ` · ${structure.type}`}
                  </p>
                  {!structure && <p className="mt-2 text-sm text-sub/70">结构策划完成后，这里出现两栏骨架</p>}
                  {structure && (
                    <ul className="mt-2 space-y-1 text-xs text-sub">
                      {structure.segments.map((seg) => (
                        <li key={seg.label} className="flex items-center justify-between rounded bg-bg px-2 py-1">
                          <span>{seg.label}</span>
                          <span>{seg.seconds}s</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {draft && (
                    <div className="mt-3 space-y-2" data-testid={`draft-${key}`}>
                      {draft.map((p) => (
                        <div key={p.label}>
                          <p className="text-xs font-medium text-primary">{p.label}</p>
                          <p className="mt-0.5 text-sm leading-relaxed text-ink/90">{p.text}</p>
                        </div>
                      ))}
                    </div>
                  )}
                  {t && !t.ok && (
                    <div className="mt-3 rounded bg-danger/10 px-3 py-2 text-xs text-danger" data-testid={`timing-flag-${key}`}>
                      时长未达标：偏离目标 {t.deviation > 0 ? '+' : ''}
                      {(t.deviation * 100).toFixed(0)}%（估 {t.est_duration}s），已按最接近版本保留
                    </div>
                  )}
                  {t && t.ok && (
                    <div className="mt-3 rounded bg-success/5 px-3 py-2 text-xs text-success" data-testid={`timing-ok-${key}`}>
                      时长达标：估 {t.est_duration}s（偏离 {(t.deviation * 100).toFixed(0)}%）
                    </div>
                  )}
                  {comp && (comp.blocked || comp.hits.length > 0) && (
                    <div className="mt-3 rounded bg-blocked/10 px-3 py-2" data-testid={`compliance-flag-${key}`}>
                      <p className="text-xs text-blocked">{comp.blocked ? '本篇被合规拦截，不会落库' : '语言指标触发改写'}</p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {comp.hits.map((h, i) => (
                          <HitBadge key={i} hit={h} />
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              )
            })}
          </div>
        </div>
      </div>

      {/* claim 二选一面板 */}
      {claimWaiting && claimNode?.status === 'blocked' && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/50" data-testid="claim-panel">
          <div className="w-[520px] rounded-lg border border-line bg-surface p-6 shadow-card">
            <h2 className="text-base font-semibold text-ink">模型给出两个并列主张，请二选一</h2>
            <p className="mt-1 text-xs text-sub">选择后从结构策划继续，本轮不中断</p>
            <div className="mt-4 space-y-2">
              {(result.claim_candidates ?? []).map((c) => (
                <button
                  key={c}
                  type="button"
                  className="w-full rounded border border-line px-3 py-2 text-left text-sm hover:bg-bg"
                  data-testid={`claim-option`}
                  onClick={() => void chooseClaim(c)}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  )
}
