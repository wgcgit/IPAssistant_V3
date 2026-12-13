/** P13 选题运行中：2s 轮询 run 详情；左八节点竖列（状态图标+重试计数），右横幅+输出块。
 * success/partial 自动跳 P14 裁决；failed 按 error_code 映射 CTA（规格 §6）。 */
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { NodeLogItem, RunDetail } from '../api/types'
import AppShell from '../components/AppShell'

const NODE_LABELS: Record<string, string> = {
  read_profile: '读取档案口径',
  deconstruct_audience: '人群痛点拆解',
  collect: '收集竞品快照',
  deconstruct_viral: '爆款骨架拆解',
  cluster_demand: '需求簇归纳',
  generate: '选题卡生成',
  score: '评分与合规闸门',
  gate1: '等待你的裁决',
}

const NODE_NAMES = Object.keys(NODE_LABELS)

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
      return <span className={`${base} bg-blocked/10 text-blocked`} aria-label="被拦截">🛡</span>
    case 'skipped':
      return <span className={`${base} bg-bg text-sub/50`}>—</span>
    default:
      return <span className={`${base} bg-bg text-sub/40`} aria-label="待运行">○</span>
  }
}

/** failed 时按 error_code 映射右侧 CTA（规格 §6 评审收口）。 */
function failedCta(code: string | null): { text: string; to: string; linkText: string } {
  if (code === 'profile_incomplete') {
    return { text: '档案缺少必填项，先去补全账号档案', to: '/profile', linkText: '去补档案' }
  }
  if (['collect_empty', 'too_few_cards', 'structure_3rounds'].includes(code ?? '')) {
    return { text: '素材不够支撑本轮，先补充竞品语料', to: '/competitor', linkText: '去补素材' }
  }
  return { text: '本轮执行失败，可复用输入重跑（重跑入口 M5 开放）', to: '/workbench/topic', linkText: '回到输入页' }
}

export default function RunPage() {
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
        // 终态处理：success/partial → 裁决页；blocked(M3 不产生)/failed → 停在本页出 CTA
        if (
          !jumpedRef.current &&
          (detail.status === 'success' || detail.status === 'partial')
        ) {
          jumpedRef.current = true
          navigate(`/workbench/topic/review/${detail.id}`, { replace: true })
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

  if (error) {
    return (
      <AppShell title={`运行 #${id}`}>
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      </AppShell>
    )
  }
  if (!run) {
    return (
      <AppShell title={`运行 #${id}`}>
        <p className="p-8 text-center text-sm text-sub">加载中…</p>
      </AppShell>
    )
  }

  const running = run.status === 'queued' || run.status === 'running'
  const failed = run.status === 'failed'
  const cta = failed ? failedCta(run.error_code) : null
  const result = run.result ?? {}

  return (
    <AppShell title={`选题运行 #${run.id}`}>
      <div className="flex gap-5">
        {/* 左 · 八节点竖列 */}
        <aside className="w-[320px] shrink-0 rounded border border-line bg-surface p-4 shadow-card" data-testid="node-column">
          <p className="text-xs font-medium text-sub">运行节点</p>
          <ol className="mt-3 space-y-1">
            {(run.nodes.length > 0 ? run.nodes : NODE_NAMES.map((name, i) => ({
              seq: i + 1,
              node_name: name,
              status: 'pending' as const,
              retry_count: 0,
              error: null,
              started_at: null,
              finished_at: null,
              duration_ms: null,
            }))).map((node) => (
              <li key={node.seq} className="flex items-start gap-2 rounded px-2 py-1.5">
                <NodeIcon status={node.status} />
                <div className="min-w-0">
                  <p className={`text-sm ${node.status === 'skipped' ? 'text-sub/50' : 'text-ink'}`}>
                    {NODE_LABELS[node.node_name] ?? node.node_name}
                  </p>
                  {node.status === 'failed' && node.error && (
                    <p className="mt-0.5 pl-0 text-xs text-danger" data-testid={`node-error-${node.seq}`}>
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

        {/* 右 · 横幅 + 输出块 */}
        <div className="min-w-0 flex-1 space-y-4">
          {/* 横幅三态：运行中靛蓝 / 失败红 / 低置信灰 */}
          {running && (
            <div className="flex items-center justify-between rounded bg-primary/10 px-4 py-3" data-testid="banner-running">
              <p className="text-sm text-primary">正在生成选题，预计 1–3 分钟…</p>
              <button
                type="button"
                className="rounded border border-primary/40 px-3 py-1 text-xs text-primary hover:bg-primary/10"
                onClick={() => void cancel()}
              >
                {cancelRequested ? '取消已受理，等待节点边界…' : '取消运行'}
              </button>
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
            </div>
          )}
          {run.low_confidence && !failed && (
            <div className="rounded bg-bg px-4 py-3 text-sm text-sub" data-testid="banner-low-confidence">
              竞品不足 3 篇，本轮结果按低置信度处理，建议采纳前多做人工判断
            </div>
          )}

          {/* 输出块（result 增量键渲染） */}
          <section className="rounded border border-line bg-surface p-4 shadow-card">
            <p className="text-xs font-medium text-sub">运行输出</p>
            {Object.keys(result).length === 0 && (
              <p className="mt-2 text-sm text-sub/70">各节点完成后，素材清单、需求簇、生成进度会在这里逐步出现</p>
            )}
            {result.collected && result.collected.length > 0 && (
              <div className="mt-3" data-testid="out-collected">
                <p className="text-sm font-medium text-ink">竞品素材（{result.collected.length} 篇）</p>
                <ul className="mt-1 space-y-1 text-xs text-sub">
                  {result.collected.map((c) => (
                    <li key={c.snapshot_id}>
                      {c.title} · {c.account} · {c.word_count} 字
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {result.clusters && result.clusters.length > 0 && (
              <div className="mt-3" data-testid="out-clusters">
                <p className="text-sm font-medium text-ink">需求簇</p>
                <ul className="mt-1 space-y-1 text-xs text-sub">
                  {result.clusters.map((c) => (
                    <li key={c.name}>
                      {c.name}：{c.rationale}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {result.skeletons && result.skeletons.length > 0 && (
              <div className="mt-3" data-testid="out-skeletons">
                <p className="text-sm font-medium text-ink">爆款骨架</p>
                <ul className="mt-1 space-y-1 text-xs text-sub">
                  {result.skeletons.map((s) => (
                    <li key={s.snapshot_id}>
                      {s.title}：{Object.keys(s.layers).length}/4 层
                      {s.missing.length > 0 && `（缺 ${s.missing.join('、')}）`}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {result.drafts_progress && (
              <div className="mt-3" data-testid="out-progress">
                <p className="text-sm font-medium text-ink">生成进度</p>
                <p className="mt-1 text-xs text-sub">
                  第 {result.drafts_progress.round} 遍 · 已产出 {result.drafts_progress.produced} 张
                  {result.drafts_progress.note ? ` · ${result.drafts_progress.note}` : ''}
                </p>
              </div>
            )}
            {run.status !== 'queued' && run.status !== 'running' && result.total_cards != null && (
              <div className="mt-3 text-xs text-sub" data-testid="out-summary">
                落库 {result.total_cards} 张 · 合格 {result.qualified_cards} 张 · 被拦{' '}
                {(result.blocked_ids ?? []).length} 张 · 低分丢弃 {result.discarded_low_score ?? 0} 张
              </div>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  )
}
