/** P18 快照页（M5 拍板⑧ / PRD §3.2）：单栏只读正文 + 黄条 + 仅两个按钮（查看原文外链置灰/返回）。
 * 不出现对比双栏、逐句 diff、变更幅度（红线）。 */
import { useEffect, useState } from 'react'
import { Link as RouterLink, useParams } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { SnapshotDetail } from '../api/types'
import AppShell from '../components/AppShell'

export default function SnapshotPage() {
  const { id } = useParams()
  const [snap, setSnap] = useState<SnapshotDetail | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .getSnapshot(Number(id))
      .then(setSnap)
      .catch((err) => setError(err instanceof ApiError ? err.message : '加载失败'))
  }, [id])

  if (error) {
    return (
      <AppShell title="快照">
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      </AppShell>
    )
  }
  if (!snap) {
    return (
      <AppShell title="快照">
        <p className="p-8 text-center text-sm text-sub">加载中…</p>
      </AppShell>
    )
  }

  return (
    <AppShell title="快照">
      {/* 工具条：面包屑 + 灰字 + 仅两个按钮 */}
      <div className="flex items-center justify-between rounded border border-line bg-surface px-4 py-3 shadow-card">
        <div className="min-w-0">
          <p className="text-xs text-sub" data-testid="snapshot-breadcrumb">
            快照 · 存于 Run#R{snap.run_id}
          </p>
          <p className="truncate text-sm font-medium text-ink">{snap.title}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          {snap.source_url ? (
            <a
              href={snap.source_url}
              target="_blank"
              rel="noreferrer"
              className="rounded border border-line px-3 py-1.5 text-xs text-primary hover:bg-bg"
              data-testid="view-source"
            >
              查看原文 ↗
            </a>
          ) : (
            <span
              className="cursor-not-allowed rounded border border-line px-3 py-1.5 text-xs text-sub/50"
              title="原文无链接"
              data-testid="view-source-disabled"
            >
              查看原文 ↗
            </span>
          )}
          <RouterLink to="/backup" className="rounded border border-line px-3 py-1.5 text-xs text-sub hover:bg-bg">
            返回稿件
          </RouterLink>
        </div>
      </div>

      {/* 单栏只读正文 */}
      <div className="mx-auto mt-4 max-w-[860px]">
        <div className="rounded border border-line bg-[#FAFAFA] p-6" data-testid="snapshot-pane">
          <p className="mb-3 inline-block rounded bg-unpub/10 px-2 py-1 text-xs text-unpub" data-testid="snapshot-banner">
            这是快照，不随原文变化
          </p>
          <div className="space-y-3">
            {snap.content_copy.split(/\n{2,}/).map((block, i) => (
              <p key={i} className="text-sm leading-relaxed text-ink/90">
                {block}
              </p>
            ))}
          </div>
        </div>
        <p className="mt-2 text-xs text-sub" data-testid="snapshot-footnote">
          快照生成于 {snap.created_at.replace('T', ' ')} · {snap.word_count} 字 ·
          原文被修改或删除都不影响这条快照；本轮写稿与复算只读快照，要看最新内容点右上「查看原文」
        </p>
      </div>
    </AppShell>
  )
}
