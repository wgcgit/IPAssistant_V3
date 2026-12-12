/** P02 账号档案：区块 A（基本口径）+ 区块 B（个人合规规则）。
 * PUT 全量语义：前端先完整校验，必填缺失拦截并定位，不发必然 422 的请求；
 * 无档案名输入框、无版本历史列表（1:1 口径，验收 §7-19）。 */
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'

import { api, ApiError } from '../api/client'
import type { MixedField, ProfileData } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import AppShell from '../components/AppShell'

const EMPTY: ProfileData = {
  track: '',
  audience: '',
  positioning: '',
  boundary: { text: '', tags: [] },
  language_habits: { text: '', tags: [] },
  banned_words: [],
  values_bottomline: '',
  sensitive_topics: [],
  speed_wpm: 260,
  max_sentence_len: 30,
  series_hooks: '',
}

/** 客户端完整校验（与服务端 7 项必填口径同源）；返回 {字段: 错误文案} */
function validate(data: ProfileData): Record<string, string> {
  const errors: Record<string, string> = {}
  if (!data.track.trim()) errors.track = '赛道/领域不能为空'
  if (!data.audience.trim()) errors.audience = '目标人群不能为空'
  if (!data.positioning.trim()) errors.positioning = '账号定位与差异化不能为空'
  if (!data.boundary.text.trim() && data.boundary.tags.length === 0)
    errors.boundary = '内容边界需填写说明或至少一个标签'
  if (!data.language_habits.text.trim() && data.language_habits.tags.length === 0)
    errors.language_habits = '语言习惯需填写说明或至少一个标签'
  if (data.speed_wpm < 50 || data.speed_wpm > 500) errors.speed_wpm = '实测语速需在 50–500 之间'
  if (data.max_sentence_len < 10 || data.max_sentence_len > 100)
    errors.max_sentence_len = '单句上限需在 10–100 之间'
  return errors
}

function FieldError({ msg }: { msg?: string }) {
  if (!msg) return null
  return (
    <p role="alert" className="mt-1 text-xs text-danger">
      {msg}
    </p>
  )
}

function Chips({
  tags,
  onChange,
  danger,
  inputLabel,
}: {
  tags: string[]
  onChange: (tags: string[]) => void
  danger?: boolean
  inputLabel: string
}) {
  const [draft, setDraft] = useState('')
  const add = () => {
    const val = draft.trim()
    if (!val) return
    if (val.length > 20) return
    if (!tags.includes(val)) onChange([...tags, val])
    setDraft('')
  }
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {tags.map((tag) => (
          <span
            key={tag}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs ${
              danger
                ? 'border border-danger/30 bg-danger/5 text-danger'
                : 'border border-line bg-bg text-ink'
            }`}
          >
            {tag}
            <button
              type="button"
              aria-label={`删除标签 ${tag}`}
              className="text-sub hover:text-danger"
              onClick={() => onChange(tags.filter((t) => t !== tag))}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <input
        aria-label={inputLabel}
        className="mt-2 w-full rounded border border-line px-3 py-1.5 text-sm focus:border-primary focus:outline-none"
        placeholder={danger ? '输入后回车添加，单个不超过 20 字' : '输入后回车添加'}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            add()
          }
        }}
        onBlur={add}
      />
    </div>
  )
}

function setMixed(prev: MixedField, patch: Partial<MixedField>): MixedField {
  return { ...prev, ...patch }
}

export default function ProfilePage() {
  const { refresh } = useAuth()
  const [data, setData] = useState<ProfileData>(EMPTY)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState('')
  const [saveError, setSaveError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api
      .getProfile()
      .then(setData)
      .catch(() => setSaveError('档案加载失败，请刷新重试'))
      .finally(() => setLoading(false))
  }, [])

  const patch = (p: Partial<ProfileData>) => setData((prev) => ({ ...prev, ...p }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setSaveError('')
    // 全量语义：先完整校验，拦截必填缺失，不发必然 422 的请求
    const errs = validate(data)
    setErrors(errs)
    if (Object.keys(errs).length > 0) return
    setBusy(true)
    try {
      const saved = await api.putProfile(data)
      setData(saved)
      setToast('已保存账号档案配置')
      window.setTimeout(() => setToast(''), 2500)
      void refresh() // 完善度可能变化
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : '保存失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AppShell title="账号档案">
      {loading ? (
        <p className="text-sm text-sub">加载中…</p>
      ) : (
        <form className="space-y-6" onSubmit={submit} data-testid="profile-form">
          {/* 区块 A · 账号基本口径 */}
          <section className="rounded border border-line bg-surface p-5 shadow-card">
            <h2 className="text-sm font-semibold text-ink">账号基本口径</h2>
            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-sm text-ink">
                  赛道/领域 <span className="text-danger">*</span>
                </label>
                <input
                  aria-label="赛道/领域"
                  className={`mt-1 w-full rounded border px-3 py-2 text-sm focus:outline-none ${
                    errors.track ? 'border-danger' : 'border-line focus:border-primary'
                  }`}
                  value={data.track}
                  onChange={(e) => patch({ track: e.target.value })}
                />
                <FieldError msg={errors.track} />
              </div>
              <div>
                <label className="block text-sm text-ink">
                  目标人群 <span className="text-danger">*</span>
                </label>
                <textarea
                  aria-label="目标人群"
                  rows={3}
                  className={`mt-1 w-full rounded border px-3 py-2 text-sm focus:outline-none ${
                    errors.audience ? 'border-danger' : 'border-line focus:border-primary'
                  }`}
                  value={data.audience}
                  onChange={(e) => patch({ audience: e.target.value })}
                />
                <FieldError msg={errors.audience} />
              </div>
              <div>
                <label className="block text-sm text-ink">
                  账号定位与差异化 <span className="text-danger">*</span>
                </label>
                <textarea
                  aria-label="账号定位与差异化"
                  rows={3}
                  className={`mt-1 w-full rounded border px-3 py-2 text-sm focus:outline-none ${
                    errors.positioning ? 'border-danger' : 'border-line focus:border-primary'
                  }`}
                  value={data.positioning}
                  onChange={(e) => patch({ positioning: e.target.value })}
                />
                <FieldError msg={errors.positioning} />
              </div>
              <div>
                <label className="block text-sm text-ink">
                  内容边界 <span className="text-danger">*</span>
                </label>
                <textarea
                  aria-label="内容边界说明"
                  rows={2}
                  className={`mt-1 w-full rounded border px-3 py-2 text-sm focus:outline-none ${
                    errors.boundary ? 'border-danger' : 'border-line focus:border-primary'
                  }`}
                  placeholder="如：不接医疗广告、不谈未证实传闻"
                  value={data.boundary.text}
                  onChange={(e) => patch({ boundary: setMixed(data.boundary, { text: e.target.value }) })}
                />
                <div className="mt-2">
                  <Chips
                    tags={data.boundary.tags}
                    onChange={(tags) => patch({ boundary: setMixed(data.boundary, { tags }) })}
                    inputLabel="内容边界标签"
                  />
                </div>
                <FieldError msg={errors.boundary} />
              </div>
              <div>
                <label className="block text-sm text-ink">
                  语言习惯与口头禅 <span className="text-danger">*</span>
                </label>
                <textarea
                  aria-label="语言习惯说明"
                  rows={2}
                  className={`mt-1 w-full rounded border px-3 py-2 text-sm focus:outline-none ${
                    errors.language_habits ? 'border-danger' : 'border-line focus:border-primary'
                  }`}
                  placeholder="如：克制、客观、少用感叹号，偏好短句"
                  value={data.language_habits.text}
                  onChange={(e) =>
                    patch({ language_habits: setMixed(data.language_habits, { text: e.target.value }) })
                  }
                />
                <div className="mt-2">
                  <Chips
                    tags={data.language_habits.tags}
                    onChange={(tags) =>
                      patch({ language_habits: setMixed(data.language_habits, { tags }) })
                    }
                    inputLabel="语言习惯标签"
                  />
                </div>
                <FieldError msg={errors.language_habits} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm text-ink">
                    实测语速 <span className="text-danger">*</span>
                  </label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      aria-label="实测语速"
                      type="number"
                      className={`w-28 rounded border px-3 py-2 text-sm focus:outline-none ${
                        errors.speed_wpm ? 'border-danger' : 'border-line focus:border-primary'
                      }`}
                      value={data.speed_wpm}
                      onChange={(e) => patch({ speed_wpm: Number(e.target.value) })}
                    />
                    <span className="text-xs text-sub">字每分</span>
                    <button
                      type="button"
                      disabled
                      title="将在后续版本开放（M2 评审修正：语速反算推迟到 M6 拍板）"
                      className="rounded border border-line px-2 py-1 text-xs text-sub/50"
                    >
                      用历史文章反算
                    </button>
                  </div>
                  <FieldError msg={errors.speed_wpm} />
                </div>
                <div>
                  <label className="block text-sm text-ink">
                    单句上限 <span className="text-danger">*</span>
                  </label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      aria-label="单句上限"
                      type="number"
                      className={`w-28 rounded border px-3 py-2 text-sm focus:outline-none ${
                        errors.max_sentence_len ? 'border-danger' : 'border-line focus:border-primary'
                      }`}
                      value={data.max_sentence_len}
                      onChange={(e) => patch({ max_sentence_len: Number(e.target.value) })}
                    />
                    <span className="text-xs text-sub">字</span>
                  </div>
                  <FieldError msg={errors.max_sentence_len} />
                </div>
              </div>
              <div>
                <label className="block text-sm text-ink">系列钩子/固定栏目</label>
                <textarea
                  aria-label="系列钩子/固定栏目"
                  rows={2}
                  className="mt-1 w-full rounded border border-line px-3 py-2 text-sm focus:border-primary focus:outline-none"
                  value={data.series_hooks}
                  onChange={(e) => patch({ series_hooks: e.target.value })}
                />
              </div>
            </div>
          </section>

          {/* 区块 B · 个人合规规则 */}
          <section className="rounded border border-line bg-surface p-5 shadow-card">
            <h2 className="text-sm font-semibold text-ink">个人合规规则</h2>
            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-sm text-ink">禁用词</label>
                <Chips
                  danger
                  tags={data.banned_words}
                  onChange={(tags) => patch({ banned_words: tags })}
                  inputLabel="禁用词标签"
                />
              </div>
              <div>
                <label className="block text-sm text-ink">价值观底线</label>
                <textarea
                  aria-label="价值观底线"
                  rows={3}
                  className="mt-1 w-full rounded border border-line px-3 py-2 text-sm focus:border-primary focus:outline-none"
                  value={data.values_bottomline}
                  onChange={(e) => patch({ values_bottomline: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-sm text-ink">敏感话题清单</label>
                <Chips
                  danger
                  tags={data.sensitive_topics}
                  onChange={(tags) => patch({ sensitive_topics: tags })}
                  inputLabel="敏感话题标签"
                />
              </div>
            </div>
          </section>

          <section className="rounded border border-line bg-bg p-4 text-xs leading-5 text-sub">
            账号档案作为全局生成上下文，将自动注入选题评估、口播稿撰写与合规终审全流程，确保多篇内容保持一致的表达口径与安全边界。
            <br />• 赛道与定位 → 影响选题过滤与切入角度
            <br />• 语速与单句上限 → 影响口播稿节奏与分段
            <br />• 禁用词与合规规则 → 影响初稿生成与终审校验
          </section>

          {saveError && (
            <p role="alert" className="text-sm text-danger">
              {saveError}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="rounded bg-primary px-6 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              {busy ? '保存中…' : '保存'}
            </button>
          </div>
        </form>
      )}

      {toast && (
        <div
          role="status"
          data-testid="save-toast"
          className="fixed bottom-6 right-6 rounded border border-success/30 bg-surface px-4 py-2 text-sm text-success shadow-card"
        >
          {toast}
        </div>
      )}
    </AppShell>
  )
}
