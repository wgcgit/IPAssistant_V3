/** P05 历史文章详情/编辑：左正文区（标题+正文）右信息栏（340px）+ 整宽模型分析六格。
 * 无版本痕迹；编辑态页头按钮变 取消/保存；被引用列表 M2 空态。 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { ArticleDetail, ArticleType } from '../api/types'
import AppShell from '../components/AppShell'
import DeconstructCard from '../components/DeconstructCard'

const POLL_MAX = 15
const POLL_INTERVAL_MS = 2000

function fmtDuration(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return m > 0 ? `${m}分${s}秒` : `${s}秒`
}

export default function HistoryDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const isNew = id === 'new'
  const numericId = isNew ? null : Number(id)

  const [detail, setDetail] = useState<ArticleDetail | null>(null)
  const [types, setTypes] = useState<ArticleType[]>([])
  const [editing, setEditing] = useState(isNew)
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [typeId, setTypeId] = useState<number | null>(null)
  const [publishedDate, setPublishedDate] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [pageError, setPageError] = useState('')
  const [toast, setToast] = useState('')
  const [busy, setBusy] = useState(false)
  const pollCount = useRef(0)

  const loadTypes = useCallback(() => {
    api.listTypes('active').then(setTypes).catch(() => undefined)
  }, [])

  const loadDetail = useCallback(
    async (silent = false) => {
      if (numericId === null) return
      if (!silent) setBusy(true)
      try {
        const d = await api.getArticle(numericId)
        setDetail(d)
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          setPageError('文章不存在')
        } else if (!silent) {
          setPageError(err instanceof ApiError ? err.message : '加载失败')
        }
      } finally {
        if (!silent) setBusy(false)
      }
    },
    [numericId],
  )

  useEffect(() => {
    loadTypes()
    if (numericId !== null) {
      void loadDetail()
    }
  }, [loadTypes, loadDetail, numericId])

  // 详情加载后填充表单（编辑中不覆盖用户输入；轮询刷新也不覆盖）
  useEffect(() => {
    if (!detail || editing) return
    setTitle(detail.title)
    setContent(detail.content)
    setTypeId(detail.type_id)
    setPublishedDate(detail.published_date ?? '')
  }, [detail, editing])

  // 拆解轮询：pending/running 或 queued 时每 2s 拉一次，最多 15 次
  useEffect(() => {
    if (!detail) return
    const analyzing =
      detail.deconstruct_status === 'pending' ||
      detail.deconstruct_status === 'running' ||
      detail.deconstruct_queued
    if (!analyzing || pollCount.current >= POLL_MAX) return
    const t = window.setTimeout(() => {
      pollCount.current += 1
      void loadDetail(true)
    }, POLL_INTERVAL_MS)
    return () => window.clearTimeout(t)
  }, [detail, loadDetail])

  const startNewPoll = () => {
    pollCount.current = 0
  }

  const save = async () => {
    setFieldError('')
    if (!title.trim()) {
      setFieldError('标题不能为空')
      return
    }
    if (!content.trim()) {
      setFieldError('正文不能为空')
      return
    }
    setBusy(true)
    try {
      const body = {
        type_id: typeId,
        title: title.trim(),
        content,
        source_url: '',
        account_name: '',
        metrics: {},
        published_date: publishedDate || null,
      }
      const saved = isNew
        ? await api.createArticle({ ...body, origin: 'history' })
        : await api.updateArticle(numericId!, body)
      startNewPoll()
      if (isNew) {
        navigate(`/history/${saved.id}`, { replace: true })
        setEditing(false) // navigate 不重挂载组件，state 需手动复位
      } else {
        setDetail(saved)
        setEditing(false)
      }
      setToast('已保存')
      window.setTimeout(() => setToast(''), 2500)
    } catch (err) {
      setFieldError(err instanceof ApiError ? err.message : '保存失败')
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!detail) return
    if (!window.confirm(`确定删除「${detail.title}」？该操作不可恢复（不影响已生成的快照）`)) return
    try {
      await api.deleteArticle(detail.id)
      navigate('/history')
    } catch (err) {
      setPageError(err instanceof ApiError ? err.message : '删除失败')
    }
  }

  const reanalyze = async () => {
    if (!detail) return
    setBusy(true)
    try {
      await api.reanalyze(detail.id)
      startNewPoll()
      await loadDetail(true)
    } catch (err) {
      setPageError(err instanceof ApiError ? err.message : '操作失败')
    } finally {
      setBusy(false)
    }
  }

  if (pageError && !detail && !isNew) {
    return (
      <AppShell title="历史文章">
        <p role="alert" className="text-sm text-danger">
          {pageError}
        </p>
      </AppShell>
    )
  }

  return (
    <AppShell title="历史文章">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex gap-2">
          {!isNew && !editing && (
            <>
              <button
                type="button"
                onClick={() => void remove()}
                className="rounded border border-line px-3 py-1.5 text-sm text-sub hover:bg-bg hover:text-danger"
              >
                删除
              </button>
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="rounded bg-primary px-4 py-1.5 text-sm font-medium text-white hover:opacity-90"
              >
                编辑
              </button>
            </>
          )}
          {(editing || isNew) && (
            <>
              {!isNew && (
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false)
                    setFieldError('')
                    if (detail) {
                      setTitle(detail.title)
                      setContent(detail.content)
                      setTypeId(detail.type_id)
                      setPublishedDate(detail.published_date ?? '')
                    }
                  }}
                  className="rounded border border-line px-4 py-1.5 text-sm text-sub hover:bg-bg"
                >
                  取消
                </button>
              )}
              <button
                type="button"
                onClick={() => void save()}
                disabled={busy}
                className="rounded bg-primary px-4 py-1.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                保存
              </button>
            </>
          )}
        </div>
        {detail && (
          <p className="text-xs text-sub">
            字数 <span className="font-mono tabular-nums">{detail.word_count}</span> · 时长{' '}
            <span className="font-mono tabular-nums">{fmtDuration(detail.est_duration_sec)}</span>
          </p>
        )}
      </div>

      {fieldError && (
        <p role="alert" className="mb-3 text-sm text-danger">
          {fieldError}
        </p>
      )}

      <div className="flex gap-5">
        <div className="min-w-0 flex-[1.7] rounded border border-line bg-surface p-5 shadow-card">
          <label className="block text-sm text-ink" htmlFor="art-title">
            标题
          </label>
          <input
            id="art-title"
            className="mt-1 w-full rounded border border-line px-3 py-2 text-sm focus:border-primary focus:outline-none disabled:bg-bg disabled:text-sub"
            value={title}
            disabled={!editing}
            onChange={(e) => setTitle(e.target.value)}
          />
          <label className="mt-4 block text-sm text-ink" htmlFor="art-content">
            正文
          </label>
          <textarea
            id="art-content"
            rows={16}
            className="mt-1 w-full rounded border border-line px-3 py-2 text-sm leading-6 focus:border-primary focus:outline-none disabled:bg-bg disabled:text-sub"
            value={content}
            disabled={!editing}
            placeholder="整篇口播稿原文，段落之间空行即可，不拆钩子/共鸣/主张/论证/金句/行动"
            onChange={(e) => setContent(e.target.value)}
          />
        </div>

        <div className="w-[300px] shrink-0 space-y-4">
          <div className="rounded border border-line bg-surface p-4 shadow-card">
            <p className="text-xs font-medium text-sub">基本信息</p>
            <dl className="mt-2 space-y-2 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-sub">分类</dt>
                {editing ? (
                  <select
                    aria-label="分类"
                    className="w-40 rounded border border-line px-2 py-1 text-sm"
                    value={typeId ?? ''}
                    onChange={(e) => setTypeId(e.target.value === '' ? null : Number(e.target.value))}
                  >
                    <option value="">未分类</option>
                    {types.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <dd className="text-ink">{detail?.type_name ?? '未分类'}</dd>
                )}
              </div>
              <div className="flex justify-between">
                <dt className="text-sub">字数</dt>
                <dd className="font-mono tabular-nums">{detail?.word_count ?? '—'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-sub">时长</dt>
                <dd className="font-mono tabular-nums">
                  {detail ? fmtDuration(detail.est_duration_sec) : '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-sub">发布日期</dt>
                {editing ? (
                  <input
                    aria-label="发布日期"
                    type="date"
                    className="w-40 rounded border border-line px-2 py-1 text-sm"
                    value={publishedDate}
                    onChange={(e) => setPublishedDate(e.target.value)}
                  />
                ) : (
                  <dd className="text-ink">{detail?.published_date ?? '—'}</dd>
                )}
              </div>
              <div className="flex justify-between">
                <dt className="text-sub">来源</dt>
                <dd className="text-ink">手工录入</dd>
              </div>
            </dl>
          </div>

          <div className="rounded border border-line bg-surface p-4 shadow-card">
            <p className="text-xs font-medium text-sub">被引用列表</p>
            {detail && detail.usage.items.length > 0 ? (
              <ul className="mt-2 space-y-1" data-testid="usage-list">
                {detail.usage.items.map((u) => (
                  <li key={`${u.run_id}-${u.captured_at}`} className="text-xs">
                    <span className="text-ink">{u.label}</span>
                    <span className="ml-1 text-sub/70">{u.captured_at.replace('T', ' ')}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-sub/70" data-testid="usage-empty">
                还没有被引用记录（选题/写稿运行后会在这里出现）
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="mt-5">
        {isNew && !detail ? (
          <p className="rounded border border-line bg-surface p-5 text-sm text-sub shadow-card">
            保存后系统会自动对正文做模型拆解
          </p>
        ) : detail ? (
          <div>
            {editing && (
              <p className="mb-2 text-xs text-sub">保存后模型分析将重新生成，已生成的快照不受影响</p>
            )}
            <DeconstructCard
              mode="history"
              deconstruct={detail.deconstruct}
              status={detail.deconstruct_status}
              queued={detail.deconstruct_queued}
              error={detail.deconstruct_error}
              onReanalyze={() => void reanalyze()}
              busy={busy}
            />
          </div>
        ) : null}
      </div>

      {toast && (
        <div
          role="status"
          data-testid="toast"
          className="fixed bottom-6 right-6 rounded border border-success/30 bg-surface px-4 py-2 text-sm text-success shadow-card"
        >
          {toast}
        </div>
      )}
    </AppShell>
  )
}
