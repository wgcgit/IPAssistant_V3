/** P07 竞品文章详情/编辑：三段卡片 + 引用记录空态 + 吸底「保存」「保存并去选题」。
 * 保存标题或正文触发模型重新分析（不阻塞保存）；四层拆解只读。 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { ArticleDetail, ArticleType } from '../api/types'
import AppShell from '../components/AppShell'
import DeconstructCard from '../components/DeconstructCard'

const POLL_MAX = 15
const POLL_INTERVAL_MS = 2000

export default function CompetitorDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const isNew = id === 'new'
  const numericId = isNew ? null : Number(id)

  const [detail, setDetail] = useState<ArticleDetail | null>(null)
  const [types, setTypes] = useState<ArticleType[]>([])
  const [title, setTitle] = useState('')
  const [accountName, setAccountName] = useState('')
  const [sourceUrl, setSourceUrl] = useState('')
  const [publishedDate, setPublishedDate] = useState('')
  const [typeId, setTypeId] = useState<number | null>(null)
  const [likes, setLikes] = useState('')
  const [collects, setCollects] = useState('')
  const [comments, setComments] = useState('')
  const [content, setContent] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [pageError, setPageError] = useState('')
  const [toast, setToast] = useState('')
  const [busy, setBusy] = useState(false)
  const pollCount = useRef(0)

  const loadDetail = useCallback(
    async (silent = false) => {
      if (numericId === null) return
      if (!silent) setBusy(true)
      try {
        const d = await api.getArticle(numericId)
        setDetail(d)
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) setPageError('文章不存在')
        else if (!silent) setPageError(err instanceof ApiError ? err.message : '加载失败')
      } finally {
        if (!silent) setBusy(false)
      }
    },
    [numericId],
  )

  useEffect(() => {
    api.listTypes('active').then(setTypes).catch(() => undefined)
    if (numericId !== null) void loadDetail()
  }, [loadDetail, numericId])

  useEffect(() => {
    if (detail) {
      setTitle(detail.title)
      setAccountName(detail.account_name)
      setSourceUrl(detail.source_url)
      setPublishedDate(detail.published_date ?? '')
      setTypeId(detail.type_id)
      setLikes(detail.metrics.likes != null ? String(detail.metrics.likes) : '')
      setCollects(detail.metrics.collects != null ? String(detail.metrics.collects) : '')
      setComments(detail.metrics.comments != null ? String(detail.metrics.comments) : '')
      setContent(detail.content)
    }
  }, [detail])

  // 拆解轮询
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

  const buildBody = () => ({
    type_id: typeId,
    title: title.trim(),
    content,
    source_url: sourceUrl.trim(),
    account_name: accountName.trim(),
    metrics: {
      likes: likes === '' ? undefined : Number(likes),
      collects: collects === '' ? undefined : Number(collects),
      comments: comments === '' ? undefined : Number(comments),
    },
    published_date: publishedDate || null,
  })

  const validate = (): string => {
    if (!title.trim()) return '标题不能为空'
    if (!content.trim()) return '正文不能为空'
    if (!sourceUrl.trim()) return '原文链接不能为空'
    if (!accountName.trim()) return '对标账号不能为空'
    if (typeId === null) return '请选择类型标签'
    for (const [name, v] of [
      ['点赞', likes],
      ['收藏', collects],
      ['评论', comments],
    ] as const) {
      if (v !== '' && (!/^\d+$/.test(v) || Number(v) < 0)) return `${name}数必须是非负整数`
    }
    return ''
  }

  const save = async (gotoTopic: boolean) => {
    const err = validate()
    setFieldError(err)
    if (err) return
    setBusy(true)
    try {
      const body = buildBody()
      const saved = isNew
        ? await api.createArticle({ ...body, origin: 'competitor' })
        : await api.updateArticle(numericId!, body)
      pollCount.current = 0
      if (isNew) navigate(`/competitor/${saved.id}`, { replace: true })
      else setDetail(saved)
      if (gotoTopic) {
        window.alert('保存成功。「去选题」将在选题工作台（M3）上线后开放')
      } else {
        setToast('已保存')
        window.setTimeout(() => setToast(''), 2500)
      }
    } catch (e) {
      setFieldError(e instanceof ApiError ? e.message : '保存失败')
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!detail) return
    if (!window.confirm(`确定删除「${detail.title}」？该操作不可恢复（不影响已生成的快照）`)) return
    try {
      await api.deleteArticle(detail.id)
      navigate('/competitor')
    } catch (err) {
      setPageError(err instanceof ApiError ? err.message : '删除失败')
    }
  }

  const reanalyze = async () => {
    if (!detail) return
    setBusy(true)
    try {
      await api.reanalyze(detail.id)
      pollCount.current = 0
      await loadDetail(true)
    } catch (err) {
      setPageError(err instanceof ApiError ? err.message : '操作失败')
    } finally {
      setBusy(false)
    }
  }

  if (pageError && !detail && !isNew) {
    return (
      <AppShell title="竞品文章">
        <p role="alert" className="text-sm text-danger">
          {pageError}
        </p>
      </AppShell>
    )
  }

  return (
    <AppShell title="竞品文章">
      {fieldError && (
        <p role="alert" className="mb-3 text-sm text-danger">
          {fieldError}
        </p>
      )}
      {!isNew && detail && (
        <div className="mb-3 flex justify-end">
          <button
            type="button"
            onClick={() => void remove()}
            className="rounded border border-line px-3 py-1.5 text-sm text-sub hover:bg-bg hover:text-danger"
          >
            删除
          </button>
        </div>
      )}

      {/* 卡片 1 · 基础信息 */}
      <section className="rounded border border-line bg-surface p-5 shadow-card">
        <h2 className="text-sm font-semibold text-ink">基础信息</h2>
        <div className="mt-3 grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm text-ink" htmlFor="c-title">
              标题 <span className="text-danger">*</span>
            </label>
            <input
              id="c-title"
              className="mt-1 w-full rounded border border-line px-3 py-2 text-sm focus:border-primary focus:outline-none"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-sm text-ink" htmlFor="c-account">
              对标账号 <span className="text-danger">*</span>
            </label>
            <input
              id="c-account"
              className="mt-1 w-full rounded border border-line px-3 py-2 text-sm focus:border-primary focus:outline-none"
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-sm text-ink" htmlFor="c-url">
              原文链接 <span className="text-danger">*</span>
            </label>
            <input
              id="c-url"
              className="mt-1 w-full rounded border border-line px-3 py-2 text-sm focus:border-primary focus:outline-none"
              value={sourceUrl}
              placeholder="https://xhslink.com/…"
              onChange={(e) => setSourceUrl(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-sm text-ink" htmlFor="c-date">
              发布时间
            </label>
            <input
              id="c-date"
              type="date"
              className="mt-1 w-full rounded border border-line px-3 py-2 text-sm focus:border-primary focus:outline-none"
              value={publishedDate}
              onChange={(e) => setPublishedDate(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-sm text-ink" htmlFor="c-type">
              类型标签 <span className="text-danger">*</span>
            </label>
            <select
              id="c-type"
              className="mt-1 w-full rounded border border-line px-2 py-2 text-sm"
              value={typeId ?? ''}
              onChange={(e) => setTypeId(e.target.value === '' ? null : Number(e.target.value))}
            >
              <option value="">请选择</option>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <p className="text-sm text-ink">
              互动数据 <span className="text-xs text-sub">（选填，强烈建议填）</span>
            </p>
            <div className="mt-1 flex items-center gap-2">
              <input
                aria-label="点赞"
                placeholder="点赞"
                className="w-24 rounded border border-line px-2 py-2 text-sm"
                value={likes}
                onChange={(e) => setLikes(e.target.value)}
              />
              <span className="text-sub">·</span>
              <input
                aria-label="收藏"
                placeholder="收藏"
                className="w-24 rounded border border-line px-2 py-2 text-sm"
                value={collects}
                onChange={(e) => setCollects(e.target.value)}
              />
              <span className="text-sub">·</span>
              <input
                aria-label="评论"
                placeholder="评论"
                className="w-24 rounded border border-line px-2 py-2 text-sm"
                value={comments}
                onChange={(e) => setComments(e.target.value)}
              />
            </div>
          </div>
        </div>
      </section>

      {/* 卡片 2 · 文章内容 */}
      <section className="mt-5 rounded border border-line bg-surface p-5 shadow-card">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink">文章内容</h2>
          <p className="text-xs text-sub">粘贴原文即可，不需要人工拆段</p>
        </div>
        <label className="mt-3 block text-sm text-ink" htmlFor="c-content">
          正文 <span className="text-danger">*</span>
        </label>
        <textarea
          id="c-content"
          rows={12}
          className="mt-1 w-full rounded border border-line px-3 py-2 text-sm leading-6 focus:border-primary focus:outline-none"
          value={content}
          onChange={(e) => setContent(e.target.value)}
        />
      </section>

      {/* 卡片 3 · 模型分析（四层，只读） */}
      <div className="mt-5">
        {isNew && !detail ? (
          <p className="rounded border border-line bg-surface p-5 text-sm text-sub shadow-card">
            保存后系统会自动做「爆款四层拆解」（hook / structure / evidence / conversion）
          </p>
        ) : detail ? (
          <DeconstructCard
            mode="competitor"
            deconstruct={detail.deconstruct}
            status={detail.deconstruct_status}
            queued={detail.deconstruct_queued}
            error={detail.deconstruct_error}
            onReanalyze={() => void reanalyze()}
            busy={busy}
          />
        ) : null}
      </div>

      {/* 卡片 4 · 引用记录 */}
      <section className="mt-5 rounded border border-line bg-surface p-5 shadow-card">
        <h2 className="text-sm font-semibold text-ink">引用记录</h2>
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
      </section>

      {/* 吸底条 */}
      <div className="sticky bottom-0 mt-5 flex justify-end gap-2 border-t border-line bg-bg py-3">
        <button
          type="button"
          onClick={() => void save(false)}
          disabled={busy}
          className="rounded border border-primary px-5 py-2 text-sm font-medium text-primary hover:bg-primary/5 disabled:opacity-50"
        >
          保存
        </button>
        <button
          type="button"
          onClick={() => void save(true)}
          disabled={busy}
          className="rounded bg-primary px-5 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
        >
          保存并去选题
        </button>
      </div>

      {toast && (
        <div
          role="status"
          data-testid="toast"
          className="fixed bottom-20 right-6 rounded border border-success/30 bg-surface px-4 py-2 text-sm text-success shadow-card"
        >
          {toast}
        </div>
      )}
    </AppShell>
  )
}
