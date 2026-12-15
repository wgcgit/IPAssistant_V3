/** P11 备选文章详情（M5 拍板①②③）：左正文（只读/修订态）+ 右信息栏（基本信息/指标红绿/
 * 版本列表/参考文章状态点卡/操作）+ 下方模型分析三格；修订态吸底「保存为新版本 · 将重算指标」。 */
import { useCallback, useEffect, useState } from 'react'
import { Link as RouterLink, useParams, useSearchParams } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { ArticleDetail, ArticleRefItem, RevisionOut, ScriptIndicator } from '../api/types'
import AppShell from '../components/AppShell'

function MetricCell({ label, value, bad, good }: { label: string; value: string; bad?: boolean; good?: boolean }) {
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-sub">{label}</span>
      <span className={`tabular-nums ${bad ? 'text-danger' : good ? 'text-success' : 'text-ink'}`} data-testid={`metric-${label}`}>
        {value}
      </span>
    </div>
  )
}

function pct(v: number | undefined): string {
  return `${((v ?? 0) * 100).toFixed(0)}%`
}

export default function BackupDetailPage() {
  const { id } = useParams()
  const articleId = Number(id)
  const [searchParams] = useSearchParams()
  const [art, setArt] = useState<ArticleDetail | null>(null)
  const [refs, setRefs] = useState<ArticleRefItem[]>([])
  const [versionNos, setVersionNos] = useState<number[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(searchParams.get('edit') === '1')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [saveError, setSaveError] = useState('')
  const [toast, setToast] = useState('')
  const [busy, setBusy] = useState(false)

  const reload = useCallback(() => {
    return Promise.all([api.getArticle(articleId), api.articleRefs(articleId)])
      .then(([detail, refOut]) => {
        setArt(detail)
        setRefs(refOut.items)
        setTitle(detail.title)
        // 修订初值：按版本段落拼回空行分隔文本；无版本（异常）则整篇
        const v = detail.version
        setContent(v?.paragraphs?.length ? v.paragraphs.map((p) => p.text).join('\n\n') : detail.content)
        const current = v?.version_no ?? 1
        setVersionNos((prev) => (prev.includes(current) ? prev : [...prev, current].sort((a, b) => a - b)))
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : '加载失败'))
      .finally(() => setLoading(false))
  }, [articleId])

  useEffect(() => {
    void reload()
  }, [reload])

  const showToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(''), 2500)
  }

  const saveRevision = async () => {
    if (!art) return
    setSaveError('')
    if (content.trim().split(/\n{2,}/).filter((b) => b.trim()).length !== 6) {
      setSaveError('口播稿为六段结构，请按空行分隔成六段')
      return
    }
    setBusy(true)
    try {
      const out: RevisionOut = await api.reviseArticle(art.id, title.trim(), content)
      showToast(`已保存为 v${out.version_no}，指标已重算`)
      setEditing(false)
      setVersionNos((prev) => (prev.includes(out.version_no) ? prev : [...prev, out.version_no].sort((a, b) => a - b)))
      void reload()
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : '保存失败')
    } finally {
      setBusy(false)
    }
  }

  if (error && !art) {
    return (
      <AppShell title="备选文章详情">
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      </AppShell>
    )
  }
  if (loading || !art) {
    return (
      <AppShell title="备选文章详情">
        <p className="p-8 text-center text-sm text-sub">加载中…</p>
      </AppShell>
    )
  }

  const version = art.version
  const indicator = (version?.indicator ?? {}) as ScriptIndicator
  const structureType = version?.structure_type ?? ''
  const structureReason = version?.structure_reason ?? null
  const paragraphs = version?.paragraphs ?? []
  const timingOk = (indicator.timing_ok ?? 1) === 1
  const overrunBad = (indicator.sentence_overrun_rate ?? 0) > 0.2
  const formalBad = (indicator.formal_word_hits ?? 0) >= 3
  const reuseBad = (indicator.reuse_rate ?? 0) > 0.3
  const displayNo = `S-${(art.script_no ?? 0).toString().padStart(3, '0')}`
  const currentVersionNo = versionNos[versionNos.length - 1] ?? 1

  return (
    <AppShell title={`备选文章 · ${displayNo}`}>
      {error && (
        <p role="alert" className="mb-3 text-sm text-danger">
          {error}
        </p>
      )}

      <div className="flex gap-5">
        {/* 左 · 正文 60% */}
        <div className="min-w-0 flex-[3] rounded border border-line bg-surface p-4 shadow-card">
          {editing ? (
            <>
              <label className="block text-sm text-ink" htmlFor="rev-title">
                标题
              </label>
              <input
                id="rev-title"
                className="mt-1 w-full rounded border border-line px-3 py-2 text-sm"
                value={title}
                maxLength={200}
                onChange={(e) => setTitle(e.target.value)}
              />
              <label className="mt-3 block text-sm text-ink" htmlFor="rev-content">
                正文（段落之间空行分隔，恰六段）
              </label>
              <textarea
                id="rev-content"
                className="mt-1 w-full rounded border border-line px-3 py-2 text-sm leading-relaxed"
                rows={18}
                value={content}
                onChange={(e) => setContent(e.target.value)}
              />
              {saveError && (
                <p role="alert" className="mt-2 text-sm text-danger" data-testid="save-error">
                  {saveError}
                </p>
              )}
              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  className="rounded border border-line px-4 py-2 text-sm text-sub hover:bg-bg"
                  onClick={() => {
                    setEditing(false)
                    setSaveError('')
                    setTitle(art.title)
                  }}
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className="rounded bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
                  data-testid="save-revision"
                  onClick={() => void saveRevision()}
                >
                  保存为新版本 · 将重算指标
                </button>
              </div>
            </>
          ) : (
            <>
              <h2 className="text-base font-semibold text-ink" data-testid="detail-title">
                {art.title}
              </h2>
              <div className="mt-3 space-y-2" data-testid="detail-paragraphs">
                {(paragraphs.length ? paragraphs : [{ label: '', text: art.content }]).map((p, i) => (
                  <div key={i}>
                    {p.label && <p className="text-xs font-medium text-primary">{p.label}{p.seconds != null && <span className="ml-1 font-normal text-sub/70">{p.seconds}s</span>}</p>}
                    <p className="mt-0.5 text-sm leading-relaxed text-ink/90">{p.text}</p>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* 右 · 信息栏 340px */}
        <aside className="w-[340px] shrink-0 space-y-4">
          <section className="rounded border border-line bg-surface p-4 shadow-card">
            <p className="text-xs font-medium text-sub">基本信息</p>
            <div className="mt-2 space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-sub">S 编号</span>
                <span className="font-mono text-xs text-ink">{displayNo}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-sub">状态</span>
                <span
                  className={`rounded px-2 py-0.5 text-xs ${
                    art.status === 'published' ? 'bg-success/10 text-success' : 'bg-unpub/10 text-unpub'
                  }`}
                >
                  {art.status === 'published' ? '已发布' : '已采纳'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-sub">类型</span>
                <span className="text-ink">{art.type_name ?? '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-sub">当前版本</span>
                <span className="text-ink">v{currentVersionNo}</span>
              </div>
            </div>
            {/* 版本列表（拍板：仅展示，当前高亮） */}
            <div className="mt-2 flex flex-wrap gap-1" data-testid="version-list">
              {versionNos.map((n) => (
                <span
                  key={n}
                  className={`rounded px-1.5 py-0.5 text-xs ${
                    n === currentVersionNo ? 'bg-primary/10 font-medium text-primary' : 'bg-bg text-sub'
                  }`}
                >
                  v{n}
                </span>
              ))}
            </div>
          </section>

          <section className="space-y-1.5 rounded border border-line bg-surface p-4 shadow-card">
            <p className="text-xs font-medium text-sub">指标（本地重算口径）</p>
            <MetricCell label="字数" value={String(art.word_count)} />
            <MetricCell
              label="预估时长"
              value={`${art.est_duration_sec}s${timingOk ? '' : '（未达标）'}`}
              bad={!timingOk}
              good={timingOk}
            />
            <MetricCell label="单句超标率" value={pct(indicator.sentence_overrun_rate)} bad={overrunBad} />
            <MetricCell label="书面词命中" value={String(indicator.formal_word_hits ?? 0)} bad={formalBad} />
            <MetricCell label="模板句复用率" value={pct(indicator.reuse_rate)} bad={reuseBad} />
          </section>

          <section className="rounded border border-line bg-surface p-4 shadow-card">
            <p className="text-xs font-medium text-sub">参考文章（不可变快照）</p>
            {refs.length === 0 ? (
              <p className="mt-2 text-xs text-sub/70">本轮未带参考素材</p>
            ) : (
              <ul className="mt-2 space-y-1.5" data-testid="ref-list">
                {refs.map((r) => (
                  <li key={r.snapshot_id}>
                    <RouterLink
                      to={`/snapshots/${r.snapshot_id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="新标签页打开快照（对照原文不影响本页）"
                      className="flex items-center gap-2 rounded border border-line px-2.5 py-1.5 text-xs hover:bg-bg"
                    >
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${r.ref_state === 'changed' ? 'bg-unpub' : 'bg-success'}`}
                        aria-label={r.ref_state === 'changed' ? '原文已改' : '一致'}
                      />
                      <span className="min-w-0 flex-1 truncate text-ink">{r.title}</span>
                      <span className="shrink-0 text-sub/70">快照 {r.captured_at.slice(5, 16)}</span>
                      <span className="shrink-0 text-sub/70" aria-hidden="true">
                        ↗
                      </span>
                    </RouterLink>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded border border-line bg-surface p-4 shadow-card">
            <p className="text-xs font-medium text-sub">操作</p>
            <div className="mt-2 flex flex-col gap-2">
              {!editing && (
                <button
                  type="button"
                  className="rounded border border-primary/40 px-3 py-1.5 text-sm text-primary hover:bg-primary/5"
                  data-testid="edit-btn"
                  onClick={() => setEditing(true)}
                >
                  修订（生成新版本）
                </button>
              )}
              {art.status !== 'published' && (
                <button
                  type="button"
                  className="rounded border border-line px-3 py-1.5 text-sm text-ink hover:bg-bg"
                  data-testid="publish-btn"
                  onClick={() => void api.publishArticle(art.id).then(() => {
                    showToast('已标记发布，已进入历史文章视图')
                    void reload()
                  })}
                >
                  标记已发布
                </button>
              )}
              <RouterLink
                to={`/articles/${art.id}/card`}
                className="rounded border border-line px-3 py-1.5 text-center text-sm text-ink hover:bg-bg"
                data-testid="card-link"
              >
                导出提词卡
              </RouterLink>
            </div>
          </section>
        </aside>
      </div>

      {/* 下方整宽 · 模型分析结果（只读三格） */}
      <section className="mt-4 grid grid-cols-3 gap-4 rounded border border-line bg-surface p-4 shadow-card" data-testid="model-analysis">
        <div>
          <p className="text-xs font-medium text-sub">采用结构</p>
          <p className="mt-1 text-sm text-ink">{structureType || '—'}</p>
        </div>
        <div>
          <p className="text-xs font-medium text-sub">结构选择理由</p>
          <p className="mt-1 text-sm text-ink">{structureReason ?? '用户指定，无模型理由'}</p>
        </div>
        <div>
          <p className="text-xs font-medium text-sub">合规结论</p>
          <p className="mt-1 text-sm text-ink">
            {(indicator.hits ?? []).length === 0
              ? '无命中项'
              : (indicator.hits ?? []).map((h, i) => (
                  <span key={i} className={`mr-1 inline-block rounded px-1.5 py-0.5 text-xs ${h.source === 'system' ? 'bg-blocked/10 text-blocked' : 'bg-primary/5 text-sub'}`}>
                    {h.text}
                  </span>
                ))}
          </p>
        </div>
        <p className="col-span-3 text-xs text-sub/70">
          结构、理由与合规结论均由模型与规则产出，人工只改正文；正文改动后指标与结论同步重算。
        </p>
      </section>

      {toast && (
        <div role="status" data-testid="toast" className="fixed bottom-6 right-6 rounded border border-success/30 bg-surface px-4 py-2 text-sm text-success shadow-card">
          {toast}
        </div>
      )}
    </AppShell>
  )
}
