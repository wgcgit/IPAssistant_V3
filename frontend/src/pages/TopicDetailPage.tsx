/** P09 备选选题详情：主张大字 + 基本信息 8+2 键值 + 三列（标题方向/差异化对照/痛点对标引用）
 * + 已生成稿件列表（M5 真数据）+ 来源运行接 P20 抽屉 + 快照 Chip 接 P18；「用它写稿」带 ?topic=（规格 §6）。 */
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { TopicDetail } from '../api/types'
import AppShell from '../components/AppShell'

function ScoreRow({ label, name, value, reason }: { label: string; name: string; value: number; reason?: string }) {
  return (
    <div className="flex items-start gap-2 border-b border-line/60 py-2 last:border-0">
      <span className="w-12 shrink-0 text-xs text-sub">
        {label} {name}
      </span>
      <span className="w-6 shrink-0 text-sm font-medium tabular-nums text-ink">{value}</span>
      <span className="min-w-0 flex-1 text-xs text-sub">{reason || '—'}</span>
    </div>
  )
}

export default function TopicDetailPage() {
  const { id } = useParams()
  const [topic, setTopic] = useState<TopicDetail | null>(null)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')

  useEffect(() => {
    api
      .getTopic(Number(id))
      .then(setTopic)
      .catch((err) => setError(err instanceof ApiError ? err.message : '加载失败'))
  }, [id])

  const copyClaim = () => {
    if (!topic) return
    void navigator.clipboard?.writeText(topic.claim)
    setToast('主张已复制')
    window.setTimeout(() => setToast(''), 2000)
  }

  if (error) {
    return (
      <AppShell title="选题详情">
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      </AppShell>
    )
  }
  if (!topic) {
    return (
      <AppShell title="选题详情">
        <p className="p-8 text-center text-sm text-sub">加载中…</p>
      </AppShell>
    )
  }

  const s = topic.scores

  return (
    <AppShell title={`选题 ${topic.display_no}`}>
      {/* 主张区 */}
      <div className="rounded border border-line bg-surface p-5 shadow-card">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="font-mono text-xs text-sub">
              {topic.display_no} · 来自运行 #R{topic.run_id} · {topic.type_name ?? '无类型'}
            </p>
            <h2 className="mt-1 text-lg font-semibold leading-snug text-ink" data-testid="topic-claim">
              {topic.claim}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="rounded bg-success/10 px-2 py-0.5 text-xs text-success">
              {topic.status === 'adopted' ? '未生成' : topic.status === 'generating' ? '生成中' : '已生成'}
            </span>
            <button type="button" className="text-xs text-sub hover:text-primary" onClick={copyClaim}>
              复制主张
            </button>
          </div>
        </div>
      </div>

      {/* 基本信息 8+2 键值 */}
      <div className="mt-4 grid grid-cols-2 gap-4">
        <div className="rounded border border-line bg-surface p-4 shadow-card">
          <p className="text-xs font-medium text-sub">四维明细（系统重算总分 {s.total?.toFixed(1)}）</p>
          <div className="mt-1">
            <ScoreRow label="痛点" name="pain" value={s.pain} reason={s.reasons?.pain} />
            <ScoreRow label="差异" name="diff" value={s.diff} reason={s.reasons?.diff} />
            <ScoreRow label="好讲" name="talk" value={s.talk} reason={s.reasons?.talk} />
            <ScoreRow label="钩子" name="hook" value={s.hook} reason={s.reasons?.hook} />
          </div>
        </div>
        <div className="rounded border border-line bg-surface p-4 shadow-card">
          <p className="text-xs font-medium text-sub">风险说明</p>
          {topic.risks.length === 0 ? (
            <p className="mt-2 text-sm text-sub/70">无风险标注</p>
          ) : (
            <ul className="mt-2 space-y-1.5">
              {topic.risks.map((r, i) => (
                <li key={i} className="text-xs">
                  <span
                    className={`mr-1 rounded px-1 py-0.5 ${
                      r.source === 'system' ? 'bg-blocked/10 text-blocked' : 'bg-primary/5 text-sub'
                    }`}
                  >
                    {r.source === 'system' ? '系统判的' : '模型说的'}
                  </span>
                  <span className="text-ink/80">{r.text}</span>
                </li>
              ))}
            </ul>
          )}
          <dl className="mt-3 space-y-1 border-t border-line pt-2 text-xs">
            <div className="flex justify-between">
              <dt className="text-sub">已生成稿件</dt>
              <dd className="text-ink">{topic.generated_count} 篇</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-sub">最近生成时间</dt>
              <dd className="text-ink">{topic.last_generated_at ?? '—'}</dd>
            </div>
          </dl>
        </div>
      </div>

      {/* 三列 */}
      <div className="mt-4 grid grid-cols-3 gap-4">
        <div className="rounded border border-line bg-surface p-4 shadow-card">
          <p className="text-xs font-medium text-sub">三个标题方向</p>
          <ul className="mt-2 space-y-2">
            {topic.titles.map((t) => (
              <li key={t.type} className="text-xs">
                <span className="rounded bg-primary/10 px-1.5 py-0.5 text-primary">{t.type}</span>
                <p className="mt-1 text-ink">{t.text}</p>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded border border-line bg-surface p-4 shadow-card">
          <p className="text-xs font-medium text-sub">差异化对照</p>
          <div className="mt-2 space-y-2 text-xs">
            <p className="text-sub">
              别人怎么讲
              <span className="mt-0.5 block text-ink/80">{topic.angle.others}</span>
            </p>
            <p className="text-sub">
              我怎么讲
              <span className="mt-0.5 block text-ink/80">{topic.angle.mine}</span>
            </p>
          </div>
        </div>
        <div className="rounded border border-line bg-surface p-4 shadow-card">
          <p className="text-xs font-medium text-sub">痛点与对标引用</p>
          <ul className="mt-2 space-y-1 text-xs text-sub">
            {topic.pain_refs.map((p) => (
              <li key={p.no}>「{p.text}」</li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap gap-1">
            {topic.ref_snapshots.length === 0 ? (
              <span className="rounded bg-bg px-1.5 py-0.5 text-xs text-sub/60">未引用竞品骨架</span>
            ) : (
              topic.ref_snapshots.map((r) => (
                <Link
                  key={r.snapshot_id}
                  to={`/snapshots/${r.snapshot_id}`}
                  className="rounded bg-bg px-1.5 py-0.5 text-xs text-primary hover:underline"
                  data-testid={`snapshot-chip-${r.snapshot_id}`}
                >
                  快照 #{r.snapshot_id}
                </Link>
              ))
            )}
          </div>
        </div>
      </div>

      {/* 已生成稿件（M5 拍板⑬：真数据，行点击新 tab 开 P11） */}
      <div className="mt-4 rounded border border-line bg-surface p-4 shadow-card">
        <p className="text-xs font-medium text-sub">已生成稿件</p>
        {topic.generated_articles.length === 0 ? (
          <p className="mt-2 text-sm text-sub/70" data-testid="generated-empty">
            还没有从这条选题生成过稿件（写稿运行采纳后在这里出现）
          </p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm" data-testid="generated-list">
            {topic.generated_articles.map((g) => (
              <li key={g.id}>
                <a
                  href={`/backup/${g.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 rounded px-1 py-1 text-xs hover:bg-bg"
                >
                  <span className="font-mono text-sub">{g.display_no}</span>
                  <span className="text-sub">v{g.version_no}</span>
                  <span className="tabular-nums text-sub">{g.word_count} 字 · {g.est_duration_sec}s</span>
                  <span
                    className={`rounded px-1.5 py-0.5 ${
                      g.status === 'published' ? 'bg-success/10 text-success' : 'bg-unpub/10 text-unpub'
                    }`}
                  >
                    {g.status === 'published' ? '已发布' : '已采纳'}
                  </span>
                  <span className="ml-auto text-sub/70">{g.updated_at.replace('T', ' ').slice(0, 16)}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* 操作条（M5：来源运行接 P20 抽屉；用它写稿 M4 起可点） */}
      <div className="mt-5 flex items-center justify-between border-t border-line pt-4">
        <Link to={`/runs?run=${topic.run_id}`} className="text-sm text-primary hover:underline" data-testid="view-source-run">
          查看来源运行
        </Link>
        <Link
          to={`/workbench/script?topic=${topic.id}`}
          className="rounded bg-primary px-6 py-2.5 text-sm font-medium text-white hover:opacity-90"
          data-testid="write-with-topic"
        >
          用它写稿
        </Link>
      </div>

      <p className="mt-3 text-xs text-sub">
        <Link to="/topics" className="text-primary hover:underline">
          返回列表
        </Link>
      </p>

      {toast && (
        <div role="status" data-testid="toast" className="fixed bottom-6 right-6 rounded border border-success/30 bg-surface px-4 py-2 text-sm text-success shadow-card">
          {toast}
        </div>
      )}
    </AppShell>
  )
}
