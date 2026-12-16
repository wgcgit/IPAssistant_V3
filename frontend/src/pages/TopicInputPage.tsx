/** P12 选题工作台·输入：竞品多选 → 已发布避让开关 → 类型/账号/方向/卡数 → 成本估算 → 启动。
 * 竞品 <3 琥珀提示（照跑但置信度降级）；必填缺失前端拦截不发 POST（规格 §6）。
 * 验收优化（2026-12-13）：历史文章不再手选——开关决定是否自动避开全部已发布内容主题。
 * 竞品选择器优化（2026-12-14）：服务端分页（每页 10 篇）+ 对标账号下拉筛选 + 标题/账号模糊搜索
 *   + 已选竞品在卡片顶部以标签呈现（× 可取消，列表复选框同步变未选）。 */
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { ArticleListItem, ArticleType } from '../api/types'
import AppShell from '../components/AppShell'

const STEPS = ['选竞品', '避让设置', '定口径', '确认启动']
const PAGE_SIZE = 10

export default function TopicInputPage() {
  const navigate = useNavigate()
  const [types, setTypes] = useState<ArticleType[]>([])
  const [accounts, setAccounts] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // 竞品列表（服务端分页 + 筛选）
  const [compItems, setCompItems] = useState<ArticleListItem[]>([])
  const [compTotal, setCompTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [listLoading, setListLoading] = useState(true)
  const [keywordInput, setKeywordInput] = useState('')
  const [keyword, setKeyword] = useState('')
  // 对标账号下该账号的活跃竞品篇数（会自动投喂，提示用）
  const [accountCompTotal, setAccountCompTotal] = useState<number | null>(null)

  // 已选竞品（唯一真源：选中项整条留存，标签与复选框都从这里派生）
  const [selected, setSelected] = useState<ArticleListItem[]>([])

  const [avoidPublished, setAvoidPublished] = useState(true)
  const [typeId, setTypeId] = useState<number | null>(null)
  const [account, setAccount] = useState('')
  const [direction, setDirection] = useState('')
  const [cardCount, setCardCount] = useState(10)
  const [starting, setStarting] = useState(false)
  const [formError, setFormError] = useState('')

  const compIds = useMemo(() => selected.map((a) => a.id), [selected])
  const totalPages = Math.max(1, Math.ceil(compTotal / PAGE_SIZE))

  useEffect(() => {
    Promise.all([api.listTypes('active'), api.listAccounts()])
      .then(([t, acc]) => {
        setTypes(t)
        setAccounts(acc.items)
        if (t.length > 0) setTypeId(t[0].id)
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : '加载失败'))
      .finally(() => setLoading(false))
  }, [])

  // 搜索防抖：输入停止 300ms 后才查库；只有关键词真的变了才把页码拨回第 1 页
  useEffect(() => {
    const next = keywordInput.trim()
    if (next === keyword) return
    const timer = setTimeout(() => {
      setKeyword(next)
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [keywordInput, keyword])

  // 竞品列表：服务端分页（每页 10）+ 对标账号精确筛选 + 标题/账号模糊搜索
  useEffect(() => {
    let cancelled = false
    setListLoading(true)
    api
      .listArticles({
        origin: 'competitor',
        page,
        page_size: PAGE_SIZE,
        account: account || undefined,
        q: keyword || undefined,
      })
      .then((res) => {
        if (cancelled) return
        setCompItems(res.items)
        setCompTotal(res.total)
        // 筛选后总页数变少时把页码夹回有效范围
        const pages = Math.max(1, Math.ceil(res.total / PAGE_SIZE))
        if (page > pages) setPage(pages)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : '竞品列表加载失败')
      })
      .finally(() => {
        if (!cancelled) setListLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [page, account, keyword])

  // 对标账号：该账号下的活跃竞品篇数（会自动投喂，提示用）
  useEffect(() => {
    if (!account) {
      setAccountCompTotal(null)
      return
    }
    let cancelled = false
    api
      .listArticles({ origin: 'competitor', account, page_size: 1 })
      .then((res) => {
        if (!cancelled) setAccountCompTotal(res.total)
      })
      .catch(() => {
        if (!cancelled) setAccountCompTotal(null)
      })
    return () => {
      cancelled = true
    }
  }, [account])

  const toggle = (a: ArticleListItem) => {
    setSelected((list) =>
      list.some((x) => x.id === a.id) ? list.filter((x) => x.id !== a.id) : [...list, a],
    )
  }

  const removeSelected = (id: number) => {
    setSelected((list) => list.filter((x) => x.id !== id))
  }

  const cost = 4 + compIds.length
  const compHintOk = compIds.length >= 3

  const start = async () => {
    if (compIds.length === 0) {
      setFormError('请至少选择 1 篇竞品文章')
      return
    }
    if (typeId === null) {
      setFormError('请选择类型标签')
      return
    }
    setFormError('')
    setStarting(true)
    try {
      const out = await api.startRun({
        competitor_ids: compIds,
        avoid_published: avoidPublished,
        type_id: typeId,
        account: account.trim(),
        direction: direction.trim(),
        card_count: cardCount,
      })
      navigate(`/workbench/topic/run/${out.id}`)
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : '启动失败')
      setStarting(false)
    }
  }

  return (
    <AppShell title="选题工作台">
      {error && (
        <p role="alert" className="mb-3 text-sm text-danger">
          {error}
        </p>
      )}

      {/* 4 步步骤条 */}
      <ol className="mb-5 flex items-center gap-2 text-xs text-sub" data-testid="topic-steps">
        {STEPS.map((s, i) => (
          <li key={s} className="flex items-center gap-2">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/10 font-medium text-primary">
              {i + 1}
            </span>
            {s}
            {i < STEPS.length - 1 && <span className="text-line">→</span>}
          </li>
        ))}
      </ol>

      {loading ? (
        <p className="p-8 text-center text-sm text-sub">加载中…</p>
      ) : (
        <div className="space-y-5">
          {/* 第 1 步 · 竞品多选 */}
          <section className="rounded border border-line bg-surface p-4 shadow-card" data-testid="comp-picker">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink">投喂竞品（必选）</h2>
              {compIds.length > 0 && !compHintOk && (
                <p className="text-xs text-unpub" data-testid="comp-warn">
                  建议至少 3 篇，不足会降低置信度
                </p>
              )}
              {compHintOk && (
                <p className="text-xs text-success" data-testid="comp-ok">
                  已选 {compIds.length} 篇，置信度足够
                </p>
              )}
            </div>

            {/* 工具条：模糊搜索 + 对标账号筛选 */}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                type="search"
                data-testid="comp-search"
                aria-label="搜索竞品"
                className="min-w-[12rem] flex-1 rounded border border-line px-3 py-2 text-sm"
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
                placeholder="搜索竞品标题或账号…"
              />
              <select
                data-testid="comp-account-filter"
                aria-label="对标账号"
                className="rounded border border-line px-3 py-2 text-sm"
                value={account}
                onChange={(e) => {
                  setAccount(e.target.value)
                  setPage(1)
                }}
              >
                <option value="">全部账号</option>
                {accounts.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
              <span className="text-xs text-sub" data-testid="comp-total">
                共 {compTotal} 篇
              </span>
            </div>
            {account && (
              <div className="mt-2 text-xs text-sub" data-testid="account-autofeed">
                <p>
                  {accountCompTotal === null
                    ? `「${account}」的竞品文章会自动投喂到本轮素材`
                    : `「${account}」的 ${accountCompTotal} 篇竞品文章会自动投喂到本轮素材（不用手动勾）`}
                </p>
                <p className="mt-0.5 text-sub/80">
                  并写进本轮口径：选题卡必须与该账号角度不同、不得照搬其主张；上方列表也只显示该账号的竞品
                </p>
              </div>
            )}

            {/* 已选竞品：顶部标签，× 取消选择（列表复选框同步变未选） */}
            {selected.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5" data-testid="selected-tags">
                <span className="text-xs text-sub">已选：</span>
                {selected.map((a) => (
                  <span
                    key={a.id}
                    className="inline-flex max-w-[14rem] items-center gap-1 rounded-full bg-primary/10 px-2 py-1 text-xs text-primary"
                    data-testid={`selected-tag-${a.id}`}
                  >
                    <span className="truncate" title={a.title}>
                      {a.title}
                    </span>
                    <button
                      type="button"
                      aria-label={`移除 ${a.title}`}
                      data-testid={`remove-tag-${a.id}`}
                      className="rounded-full px-1 leading-none hover:bg-primary/20"
                      onClick={() => removeSelected(a.id)}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}

            {compTotal === 0 && !listLoading ? (
              <p className="mt-3 text-sm text-sub" data-testid="comp-empty">
                {account || keyword ? (
                  '没有匹配的竞品，换个关键词或账号试试'
                ) : (
                  <>
                    还没有竞品文章。先去
                    <a className="text-primary hover:underline" href="/competitor">
                      竞品文章
                    </a>
                    录入对标内容
                  </>
                )}
              </p>
            ) : (
              <ul className="mt-3 grid grid-cols-2 gap-2" data-testid="comp-list">
                {compItems.map((a) => (
                  <li key={a.id}>
                    <label className="flex cursor-pointer items-start gap-2 rounded border border-line px-3 py-2 text-sm hover:bg-bg">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={compIds.includes(a.id)}
                        onChange={() => toggle(a)}
                        aria-label={`竞品 ${a.title}`}
                        data-testid={`comp-check-${a.id}`}
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-ink">{a.title}</span>
                        <span className="block text-xs text-sub">
                          {a.type_name ? (
                            <span
                              className="mr-1.5 rounded bg-primary/10 px-1.5 py-0.5 text-xs text-primary"
                              data-testid={`comp-type-${a.id}`}
                            >
                              {a.type_name}
                            </span>
                          ) : (
                            <span className="mr-1.5 rounded bg-sub/10 px-1.5 py-0.5 text-xs text-sub">未分类</span>
                          )}
                          {a.account_name || '未知账号'} · {a.word_count} 字
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}

            {/* 分页：服务端分页，每页最多 10 篇 */}
            {totalPages > 1 && (
              <div className="mt-3 flex items-center justify-between border-t border-line pt-3 text-xs" data-testid="comp-pagination">
                <button
                  type="button"
                  data-testid="comp-prev"
                  aria-label="上一页"
                  disabled={page <= 1}
                  className="rounded border border-line px-2.5 py-1 text-ink hover:bg-bg disabled:opacity-40"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  上一页
                </button>
                <span className="text-sub" data-testid="comp-page-info">
                  第 {page} / {totalPages} 页
                </span>
                <button
                  type="button"
                  data-testid="comp-next"
                  aria-label="下一页"
                  disabled={page >= totalPages}
                  className="rounded border border-line px-2.5 py-1 text-ink hover:bg-bg disabled:opacity-40"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  下一页
                </button>
              </div>
            )}
          </section>

          {/* 第 2 步 · 已发布避让开关（验收优化 2026-12-13） */}
          <section className="rounded border border-line bg-surface p-4 shadow-card">
            <h2 className="text-sm font-semibold text-ink">避开已发布内容</h2>
            <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm" data-testid="avoid-toggle">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={avoidPublished}
                onChange={(e) => setAvoidPublished(e.target.checked)}
                aria-label="避开已发布内容"
              />
              <span className="min-w-0">
                <span className="block text-ink">生成选题时避开全部历史文章与已发布备选稿的主题（推荐开启）</span>
                <span className="block text-xs text-sub">
                  {avoidPublished
                    ? '开启中：新选题不会与你已发布的内容重复'
                    : '已关闭：可能生成与已发内容相近的主题'}
                </span>
              </span>
            </label>
          </section>

          {/* 第 3 步 · 定口径 */}
          <section className="rounded border border-line bg-surface p-4 shadow-card">
            <h2 className="text-sm font-semibold text-ink">本轮口径</h2>
            <div className="mt-3 grid grid-cols-1 gap-4 max-w-md">
              <div>
                <label className="block text-sm text-ink" htmlFor="topic-type">
                  类型标签 <span className="text-danger">*</span>
                </label>
                <select
                  id="topic-type"
                  className="mt-1 w-full rounded border border-line px-3 py-2 text-sm"
                  value={typeId ?? ''}
                  onChange={(e) => setTypeId(e.target.value ? Number(e.target.value) : null)}
                >
                  <option value="" disabled>
                    选择类型…
                  </option>
                  {types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="mt-4">
              <label className="block text-sm text-ink" htmlFor="topic-direction">
                选题方向（选填）
              </label>
              <textarea
                id="topic-direction"
                className="mt-1 w-full rounded border border-line px-3 py-2 text-sm"
                rows={2}
                maxLength={1000}
                value={direction}
                onChange={(e) => setDirection(e.target.value)}
                placeholder="例：AI 工具在周报场景的提效"
              />
              <p className="mt-1 text-right text-xs text-sub" data-testid="direction-count">
                {direction.length}/1000
              </p>
            </div>
          </section>

          {/* 第 4 步 · 卡数 + 启动 */}
          <section className="rounded border border-line bg-surface p-4 shadow-card">
            <label className="block text-sm font-semibold text-ink" htmlFor="topic-cards">
              本轮卡数
            </label>
            <div className="mt-2 flex items-center gap-3">
              <button
                type="button"
                aria-label="减少卡数"
                className="h-8 w-8 rounded border border-line text-ink hover:bg-bg disabled:opacity-40"
                disabled={cardCount <= 8}
                onClick={() => setCardCount((c) => Math.max(8, c - 1))}
              >
                −
              </button>
              <span className="w-10 text-center font-mono tabular-nums" data-testid="card-count">
                {cardCount}
              </span>
              <button
                type="button"
                aria-label="增加卡数"
                className="h-8 w-8 rounded border border-line text-ink hover:bg-bg disabled:opacity-40"
                disabled={cardCount >= 12}
                onClick={() => setCardCount((c) => Math.min(12, c + 1))}
              >
                +
              </button>
              <span className="text-xs text-sub">8–12 张</span>
            </div>
          </section>

          {formError && (
            <p role="alert" className="text-sm text-danger" data-testid="form-error">
              {formError}
            </p>
          )}

          {/* 吸底启动条 */}
          <div className="sticky bottom-0 flex items-center justify-between border-t border-line bg-bg py-3">
            <p className="text-xs text-sub" data-testid="cost-estimate">
              本次将消耗约 {cost} 次模型调用（评分与闸门为规则引擎，不占调用）
            </p>
            <button
              type="button"
              data-testid="start-run"
              disabled={starting || loading}
              className="rounded bg-primary px-6 py-2.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
              onClick={() => void start()}
            >
              {starting ? '启动中…' : '开始生成选题'}
            </button>
          </div>
        </div>
      )}
    </AppShell>
  )
}
