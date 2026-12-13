/** P19 提词卡（M5 拍板⑪）：820px 单栏打印友好；六行主表；导出 Markdown/复制全文/打印。
 * 页脚风险条本期不渲染（类型卡二期）。 */
import { useEffect, useState } from 'react'
import { Link as RouterLink, useParams } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { ArticleDetail, ProfileData } from '../api/types'
import AppShell from '../components/AppShell'

function fmtDuration(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return m > 0 ? `${m} 分 ${s} 秒` : `${s} 秒`
}

export default function PromptCardPage() {
  const { id } = useParams()
  const [art, setArt] = useState<ArticleDetail | null>(null)
  const [profile, setProfile] = useState<ProfileData | null>(null)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    Promise.all([api.getArticle(Number(id)), api.getProfile()])
      .then(([detail, prof]) => {
        setArt(detail)
        setProfile(prof)
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : '加载失败'))
  }, [id])

  if (error) {
    return (
      <AppShell title="提词卡">
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      </AppShell>
    )
  }
  if (!art) {
    return (
      <AppShell title="提词卡">
        <p className="p-8 text-center text-sm text-sub">加载中…</p>
      </AppShell>
    )
  }

  const version = art.version
  const rows = version?.prompt_card ?? []
  const displayNo = `S-${(art.script_no ?? 0).toString().padStart(3, '0')}`

  const buildMarkdown = (): string => {
    const lines: string[] = []
    lines.push(`# ${art.title}`)
    lines.push('')
    lines.push(`${displayNo} v${version?.version_no ?? 1} · 预估 ${fmtDuration(art.est_duration_sec)} · ${art.word_count} 字`)
    lines.push('')
    lines.push('| 段落 | 首句提示 | 预计秒数 | 累计时间 | 换气点 | 强调词 |')
    lines.push('|---|---|---|---|---|---|')
    for (const r of rows) {
      lines.push(
        `| ${r.seg} | ${r.first_prompt} | ${r.seconds} | ${r.cumulative} | ${r.breath || '—'} | ${r.emphasis || '—'} |`,
      )
    }
    if (rows.length === 0) {
      lines.push('（提词卡待重算：本轮包装未产出，可在修订后重算）')
    }
    return lines.join('\n')
  }

  const exportMd = () => {
    const blob = new Blob([buildMarkdown()], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `提词卡-${displayNo}.md`
    a.click()
    URL.revokeObjectURL(url)
  }

  const copyAll = () => {
    void navigator.clipboard?.writeText(buildMarkdown()).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    })
  }

  return (
    <div className="min-h-screen bg-bg print:bg-white">
      {/* 本页独立布局（不用 AppShell）：打印时侧导航天然不存在，仅头部按钮组带 print:hidden */}
      <div className="print:hidden">
        <div className="mx-auto max-w-[820px] px-6 py-6">
          <RouterLink to={art.origin === 'generated' ? `/backup/${art.id}` : '/history'} className="text-xs text-primary hover:underline">
            ← 返回稿件
          </RouterLink>
          <div className="mt-3 flex items-center justify-between">
            <h1 className="text-lg font-semibold text-ink">提词卡</h1>
            <div className="flex gap-2 print:hidden">
              <button type="button" className="rounded border border-line px-3 py-1.5 text-xs text-primary hover:bg-bg" data-testid="export-md" onClick={exportMd}>
                导出 Markdown
              </button>
              <button type="button" className="rounded border border-line px-3 py-1.5 text-xs text-primary hover:bg-bg" data-testid="copy-all" onClick={copyAll}>
                {copied ? '已复制' : '复制全文'}
              </button>
              <button type="button" className="rounded bg-primary px-3 py-1.5 text-xs font-medium text-white hover:opacity-90" data-testid="print-btn" onClick={() => window.print()}>
                打印
              </button>
            </div>
          </div>

          <div className="mt-4 rounded border border-line bg-surface p-6 shadow-card print:border-0 print:shadow-none">
            {/* 头部信息条 */}
            <p className="text-sm text-ink" data-testid="card-header">
              <span className="font-semibold">{art.title}</span>
              <span className="ml-2 font-mono text-xs text-sub">
                {displayNo} v{version?.version_no ?? 1}
              </span>
              <span className="ml-2 text-xs text-sub">
                预估 {fmtDuration(art.est_duration_sec)} · {art.word_count} 字 · 语速 {profile?.speed_wpm ?? '—'} 字/分
              </span>
            </p>

            {/* 六行主表 */}
            {rows.length === 0 ? (
              <p className="mt-4 text-sm text-sub" data-testid="card-empty">
                提词卡待重算（本轮包装未产出）；修订保存新版本后自动带上继承卡
              </p>
            ) : (
              <table className="mt-4 w-full text-sm" data-testid="card-table">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-sub">
                    <th className="py-2 font-medium">段落</th>
                    <th className="py-2 font-medium">首句提示</th>
                    <th className="py-2 text-right font-medium">预计秒数</th>
                    <th className="py-2 text-right font-medium">累计时间</th>
                    <th className="py-2 font-medium">换气点</th>
                    <th className="py-2 font-medium">强调词</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.seg} className="border-b border-line/60 break-inside-avoid last:border-0">
                      <td className="py-2 text-xs font-medium text-primary">{r.seg}</td>
                      <td className="py-2 text-sm font-bold text-ink">{r.first_prompt}</td>
                      <td className="py-2 text-right font-mono tabular-nums">{r.seconds}s</td>
                      <td className="py-2 text-right font-mono tabular-nums text-sub">{r.cumulative}s</td>
                      <td className="py-2 text-xs text-sub">{r.breath || '—'}</td>
                      <td className="py-2 text-xs">
                        {r.emphasis ? <mark className="bg-unpub/15 px-1 text-ink">{r.emphasis}</mark> : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {/* 页脚风险条：本期不渲染（拍板⑪，类型卡二期启用后才有数据来源） */}
          </div>
        </div>
      </div>
    </div>
  )
}
