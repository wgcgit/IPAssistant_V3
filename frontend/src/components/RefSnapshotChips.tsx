/** 选题卡「引用的竞品骨架」chip 组：显示借用了竞品的哪一层，可点进快照页看原文。 */
import { Link } from 'react-router-dom'

export interface RefSnapshot {
  snapshot_id: number
  borrowed_layer?: string
}

const LAYER_LABEL: Record<string, string> = {
  hook: '钩子',
  structure: '结构',
  evidence: '证据',
  conversion: '转化',
}

function layerText(layer?: string): string {
  const key = (layer ?? '').trim()
  if (!key) return '骨架'
  return LAYER_LABEL[key] ?? key
}

export default function RefSnapshotChips({ refs }: { refs: RefSnapshot[] | undefined | null }) {
  const list = refs ?? []
  if (list.length === 0) {
    return (
      <div className="mt-2 flex flex-wrap gap-1">
        <span className="rounded bg-bg px-1.5 py-0.5 text-xs text-sub/60">未引用竞品骨架</span>
      </div>
    )
  }
  return (
    <div className="mt-2 flex flex-wrap gap-1" data-testid="ref-chips">
      {list.map((r) => (
        <Link
          key={`${r.snapshot_id}-${r.borrowed_layer ?? ''}`}
          to={`/snapshots/${r.snapshot_id}`}
          title={`借鉴竞品快照 #${r.snapshot_id} 的${layerText(r.borrowed_layer)}层`}
          data-testid={`snapshot-chip-${r.snapshot_id}`}
          className="rounded bg-primary/10 px-1.5 py-0.5 text-xs text-primary hover:underline"
        >
          对标·{layerText(r.borrowed_layer)}
        </Link>
      ))}
    </div>
  )
}
