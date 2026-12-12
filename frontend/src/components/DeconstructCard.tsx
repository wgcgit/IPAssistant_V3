/** 模型分析结果卡（P05 六格 / P07 四层）：只读红线（无 input/textarea）、缺层低置信、
 * 「重新分析」按钮 + 分析中/排队中状态。刷新逻辑由父页轮询提供。 */
import type { DeconstructData } from '../api/types'

const HISTORY_LAYERS: Array<{ key: string; label: string }> = [
  { key: 'hook', label: '钩子' },
  { key: 'resonance', label: '共鸣场景' },
  { key: 'claim', label: '主张' },
  { key: 'argument', label: '论证' },
  { key: 'quote', label: '金句' },
  { key: 'cta', label: '行动指令' },
]

const COMPETITOR_LAYERS: Array<{ key: string; label: string }> = [
  { key: 'hook', label: 'hook 钩子' },
  { key: 'structure', label: 'structure 结构' },
  { key: 'evidence', label: 'evidence 证据' },
  { key: 'conversion', label: 'conversion 转化' },
]

export default function DeconstructCard({
  mode,
  deconstruct,
  status,
  queued,
  error,
  onReanalyze,
  busy,
}: {
  mode: 'history' | 'competitor'
  deconstruct: DeconstructData | null
  status: 'pending' | 'running' | 'done' | 'failed'
  queued: boolean
  error: string | null
  onReanalyze: () => void
  busy: boolean
}) {
  const layers = mode === 'history' ? HISTORY_LAYERS : COMPETITOR_LAYERS
  const missing: string[] = deconstruct?.missing ?? []
  const analyzing = status === 'pending' || status === 'running'

  return (
    <section className="rounded border border-line bg-surface p-5 shadow-card" data-testid="deconstruct-card">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink">
          模型分析{mode === 'history' ? '结果' : ' · 爆款四层拆解'}
          <span className="ml-2 rounded bg-primary/10 px-1.5 py-0.5 text-xs font-normal text-primary">模型分析</span>
        </h2>
        <button
          type="button"
          className="rounded border border-line px-3 py-1 text-xs text-sub hover:bg-bg disabled:opacity-50"
          onClick={onReanalyze}
          disabled={busy}
        >
          重新分析
        </button>
      </div>

      {analyzing ? (
        <p className="py-8 text-center text-sm text-sub" data-testid="deconstruct-running">
          {queued ? '排队中，稍后自动开始分析…' : '模型正在分析…'}
        </p>
      ) : status === 'failed' ? (
        <div className="py-8 text-center" data-testid="deconstruct-failed">
          <p className="text-sm text-danger">{error || '分析失败'}</p>
          <p className="mt-1 text-xs text-sub">可点击右上角「重新分析」重试</p>
        </div>
      ) : deconstruct === null ? (
        <p className="py-8 text-center text-sm text-sub">还没有分析结果</p>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
          {layers.map(({ key, label }) => {
            const isMissing = missing.includes(key) || !deconstruct.layers[key]
            return (
              <div
                key={key}
                className={`rounded border p-3 ${isMissing ? 'border-line bg-bg' : 'border-line bg-surface'}`}
                data-testid={`layer-${key}`}
              >
                <p className="text-xs font-medium text-sub">{label}</p>
                {isMissing ? (
                  <p className="mt-1 text-sm text-sub/70">
                    未识别到该层
                    <span className="ml-1 rounded bg-line px-1 py-0.5 text-xs text-sub">低置信</span>
                  </p>
                ) : (
                  <p className="mt-1 text-sm leading-5 text-ink">{deconstruct.layers[key]}</p>
                )}
              </div>
            )
          })}
        </div>
      )}

      <p className="mt-4 text-xs leading-5 text-sub">
        {mode === 'history'
          ? '这些是系统调用模型对正文做的拆解，写稿与选题时作为同化参照使用，人工不填写。'
          : '拆解由系统调用模型生成，人工只提供标题、正文、链接与互动数据；缺层标「低置信」，不可手填。'}
      </p>
    </section>
  )
}
