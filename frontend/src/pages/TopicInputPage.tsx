/** P12 选题工作台·输入：竞品/历史多选 → 类型/账号/方向/卡数 → 成本估算 → 启动。
 * 竞品 <3 琥珀提示（照跑但置信度降级）；必填缺失前端拦截不发 POST（规格 §6）。 */
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { ArticleListItem, ArticleType } from '../api/types'
import AppShell from '../components/AppShell'

const STEPS = ['选竞品', '选历史', '定口径', '确认启动']

export default function TopicInputPage() {
  const navigate = useNavigate()
  const [types, setTypes] = useState<ArticleType[]>([])
  const [competitors, setCompetitors] = useState<ArticleListItem[]>([])
  const [histories, setHistories] = useState<ArticleListItem[]>([])
  const [accounts, setAccounts] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [compIds, setCompIds] = useState<number[]>([])
  const [histIds, setHistIds] = useState<number[]>([])
  const [typeId, setTypeId] = useState<number | null>(null)
  const [account, setAccount] = useState('')
  const [direction, setDirection] = useState('')
  const [cardCount, setCardCount] = useState(10)
  const [starting, setStarting] = useState(false)
  const [formError, setFormError] = useState('')

  useEffect(() => {
    Promise.all([
      api.listTypes('active'),
      api.listArticles({ origin: 'competitor', page_size: 100 }),
      api.listArticles({ origin: 'history', page_size: 100 }),
      api.listAccounts(),
    ])
      .then(([t, comp, hist, acc]) => {
        setTypes(t)
        setCompetitors(comp.items)
        setHistories(hist.items)
        setAccounts(acc.items)
        if (t.length > 0) setTypeId(t[0].id)
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : '加载失败'))
      .finally(() => setLoading(false))
  }, [])

  const filteredAccounts = useMemo(
    () => accounts.filter((a) => a.includes(account.trim())),
    [accounts, account],
  )

  const toggle = (list: number[], setList: (v: number[]) => void, id: number) => {
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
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
        history_ids: histIds,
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
          <section className="rounded border border-line bg-surface p-4 shadow-card">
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
            {competitors.length === 0 ? (
              <p className="mt-3 text-sm text-sub">
                还没有竞品文章。先去<a className="text-primary hover:underline" href="/competitor">竞品文章</a>录入对标内容
              </p>
            ) : (
              <ul className="mt-3 grid grid-cols-2 gap-2" data-testid="comp-list">
                {competitors.map((a) => (
                  <li key={a.id}>
                    <label className="flex cursor-pointer items-start gap-2 rounded border border-line px-3 py-2 text-sm hover:bg-bg">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={compIds.includes(a.id)}
                        onChange={() => toggle(compIds, setCompIds, a.id)}
                        aria-label={`竞品 ${a.title}`}
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-ink">{a.title}</span>
                        <span className="block text-xs text-sub">
                          {a.account_name || '未知账号'} · {a.word_count} 字
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 第 2 步 · 历史多选（选填） */}
          <section className="rounded border border-line bg-surface p-4 shadow-card">
            <h2 className="text-sm font-semibold text-ink">带上历史（选填，用于差异度避让）</h2>
            {histories.length === 0 ? (
              <p className="mt-3 text-sm text-sub">还没有历史文章，可跳过</p>
            ) : (
              <ul className="mt-3 grid grid-cols-2 gap-2" data-testid="hist-list">
                {histories.map((a) => (
                  <li key={a.id}>
                    <label className="flex cursor-pointer items-start gap-2 rounded border border-line px-3 py-2 text-sm hover:bg-bg">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={histIds.includes(a.id)}
                        onChange={() => toggle(histIds, setHistIds, a.id)}
                        aria-label={`历史 ${a.title}`}
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-ink">{a.title}</span>
                        <span className="block text-xs text-sub">{a.word_count} 字</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 第 3 步 · 定口径 */}
          <section className="rounded border border-line bg-surface p-4 shadow-card">
            <h2 className="text-sm font-semibold text-ink">本轮口径</h2>
            <div className="mt-3 grid grid-cols-2 gap-4">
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
              <div>
                <label className="block text-sm text-ink" htmlFor="topic-account">
                  对标账号（联想）
                </label>
                <input
                  id="topic-account"
                  list="account-options"
                  className="mt-1 w-full rounded border border-line px-3 py-2 text-sm"
                  value={account}
                  maxLength={100}
                  onChange={(e) => setAccount(e.target.value)}
                  placeholder="从已录竞品中选择或输入"
                />
                <datalist id="account-options">
                  {filteredAccounts.map((a) => (
                    <option key={a} value={a} />
                  ))}
                </datalist>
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
                maxLength={200}
                value={direction}
                onChange={(e) => setDirection(e.target.value)}
                placeholder="例：AI 工具在周报场景的提效"
              />
              <p className="mt-1 text-right text-xs text-sub">{direction.length}/200</p>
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
