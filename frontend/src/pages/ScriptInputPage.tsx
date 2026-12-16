/** P15 写稿工作台·输入：选题弹层选择 → 主张预览（可改写=拍板⑮①/④勾选）→ 时长与结构 →
 * 参考素材双弹层（历史文稿默认全选历史+备选 adopted，竞品文稿默认不选）→ 成本估算 → 启动（规格 §6）。 */
import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { ArticleListItem, ProfileData, TopicListItem } from '../api/types'
import AppShell from '../components/AppShell'

const STEPS = ['选择选题', '定配置', '运行中', '双稿裁决']

const STRUCTURES = [
  '痛点反转型',
  '亲历复盘型',
  '清单盘点型',
  '对比打脸型',
  '反常识论证型',
  '教程步骤型',
  '故事案例型',
  '问答对话型',
]

const DURATION_PRESETS = [60, 90, 120, 180, 240]

export default function ScriptInputPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [topics, setTopics] = useState<TopicListItem[]>([])
  const [histories, setHistories] = useState<ArticleListItem[]>([])
  const [competitors, setCompetitors] = useState<ArticleListItem[]>([])
  const [backupArticles, setBackupArticles] = useState<ArticleListItem[]>([])
  const [profile, setProfile] = useState<ProfileData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [topicId, setTopicId] = useState<number | null>(null)
  const [claim, setClaim] = useState('')
  const [forceClaim, setForceClaim] = useState(false)
  const [duration, setDuration] = useState<number>(120)
  const [customDuration, setCustomDuration] = useState('')
  const [structureMode, setStructureMode] = useState<'user' | 'random'>('user')
  const [structureType, setStructureType] = useState<string>('')
  const [assimIds, setAssimIds] = useState<number[]>([])
  const [contrastIds, setContrastIds] = useState<number[]>([])
  const [extraBrief, setExtraBrief] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [assimOpen, setAssimOpen] = useState(false)
  const [contrastOpen, setContrastOpen] = useState(false)
  // 弹层内的草稿选择：点「确认」才写回生效（取消/关闭则丢弃，2026-12-16 主理人口径）
  const [assimDraft, setAssimDraft] = useState<number[]>([])
  const [contrastDraft, setContrastDraft] = useState<number[]>([])
  const [starting, setStarting] = useState(false)
  const [formError, setFormError] = useState('')

  useEffect(() => {
    Promise.all([
      api.listTopics({ page_size: 100 }),
      api.listArticles({ origin: 'history', page_size: 100 }),
      api.listArticles({ origin: 'competitor', page_size: 100 }),
      api.listArticles({ origin: 'generated', page_size: 100 }),
      api.getProfile(),
    ])
      .then(([t, hist, comp, gen, prof]) => {
        setTopics(t.items)
        setCompetitors(comp.items)
        // 拍板⑤：历史文稿弹层=历史(已并入已发布稿) + 备选 adopted+published；published 在两列表都会出现 → 按 id 去重
        const backupAll = gen.items.filter((a) => a.status === 'adopted' || a.status === 'published')
        const seen = new Set(backupAll.map((a) => a.id))
        setBackupArticles(backupAll)
        setHistories(hist.items.filter((a) => !seen.has(a.id)))
        setProfile(prof)
        // 历史文稿区默认全选历史与备选（adopted+published，规格 §6）
        setAssimIds([...hist.items.filter((a) => !seen.has(a.id)).map((a) => a.id), ...backupAll.map((a) => a.id)])
        const fromUrl = Number(searchParams.get('topic'))
        if (fromUrl) applyTopic(fromUrl, t.items)
        // 拍板⑯：claim 查询参数回填（与 ?topic= 同时出现 → claim 优先，后写覆盖）
        const claimParam = searchParams.get('claim')
        if (claimParam) setClaim(claimParam)
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : '加载失败'))
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const applyTopic = (id: number, list?: TopicListItem[]) => {
    const pool = list ?? topics
    const hit = pool.find((t) => t.id === id)
    if (!hit) return
    setTopicId(id)
    setClaim(hit.claim) // 主张预览回填 topic.claim，可编辑=拍板⑮①
  }

  const selectedTopic = topics.find((t) => t.id === topicId) ?? null
  const speed = profile?.speed_wpm ?? 260
  const estimateWords = Math.round((duration / 60) * speed)

  const toggle = (list: number[], setList: (v: number[]) => void, id: number) => {
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  }

  // 打开弹层：草稿 = 当前已生效的选择（取消则原样保留）
  const openAssim = () => {
    setAssimDraft(assimIds)
    setAssimOpen(true)
  }

  const openContrast = () => {
    setContrastDraft(contrastIds)
    setContrastOpen(true)
  }

  const confirmAssim = () => {
    setAssimIds(assimDraft)
    setAssimOpen(false)
  }

  const confirmContrast = () => {
    setContrastIds(contrastDraft)
    setContrastOpen(false)
  }

  const pickCustomDuration = (raw: string) => {
    setCustomDuration(raw)
    const n = Number(raw)
    if (Number.isFinite(n) && raw !== '') {
      setDuration(Math.min(300, Math.max(30, Math.round(n)))) // 30–300 钳制
    }
  }

  const start = async () => {
    if (topicId === null) {
      setFormError('请先选择一条已采纳选题')
      return
    }
    if (!duration || duration < 30 || duration > 300) {
      setFormError('时长需在 30–300 秒之间')
      return
    }
    if (structureMode === 'user' && !structureType) {
      setFormError('请选择口播结构（或改用模型随机）')
      return
    }
    setFormError('')
    setStarting(true)
    try {
      const out = await api.startScriptRun({
        topic_id: topicId,
        duration_sec: duration,
        structure_mode: structureMode,
        structure_type: structureMode === 'user' ? structureType : null,
        refs_assimilation: assimIds,
        refs_contrast: contrastIds,
        extra_brief: extraBrief.trim(),
        claim: forceClaim ? null : claim.trim() || null, // ④ opt-in 时交后端重新立主张
        force_model_claim: forceClaim,
      })
      navigate(`/workbench/script/run/${out.id}`)
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : '启动失败')
      setStarting(false)
    }
  }

  return (
    <AppShell title="口播稿工作台">
      {error && (
        <p role="alert" className="mb-3 text-sm text-danger">
          {error}
        </p>
      )}

      {/* 4 步步骤条 */}
      <ol className="mb-5 flex items-center gap-2 text-xs text-sub" data-testid="script-steps">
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
          {/* 第 1 步 · 选题 */}
          <section className="rounded border border-line bg-surface p-4 shadow-card">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink">选择选题（必选）</h2>
              <button
                type="button"
                className="rounded border border-line px-3 py-1 text-xs text-primary hover:bg-bg"
                onClick={() => setPickerOpen(true)}
              >
                从选题库选择…
              </button>
            </div>
            {selectedTopic ? (
              <div className="mt-3 rounded bg-bg px-3 py-2" data-testid="topic-picked">
                <p className="text-sm text-ink">{selectedTopic.claim}</p>
                <p className="mt-0.5 text-xs text-sub">
                  {selectedTopic.type_name ?? '未分类'} · 已生成 {selectedTopic.generated_count} 篇
                </p>
              </div>
            ) : (
              <p className="mt-3 text-sm text-sub">
                还没有选定选题。去
                <a className="text-primary hover:underline" href="/workbench/topic">
                  选题工作台
                </a>
                跑一轮，或从选题库挑选
              </p>
            )}

            {/* 主张预览：回填可编辑 + ④ opt-in 勾选 */}
            <div className="mt-3">
              <label className="block text-sm text-ink" htmlFor="script-claim">
                本轮主张（可改写；改写后按你的版本写）
              </label>
              <textarea
                id="script-claim"
                className="mt-1 w-full rounded border border-line px-3 py-2 text-sm disabled:opacity-50"
                rows={2}
                maxLength={200}
                disabled={forceClaim}
                data-testid="claim-input"
                placeholder="先选选题，主张会自动回填；也可直接改写"
                value={claim}
                onChange={(e) => setClaim(e.target.value)}
              />
              <label className="mt-1 flex items-center gap-2 text-xs text-sub">
                <input
                  type="checkbox"
                  data-testid="force-claim"
                  checked={forceClaim}
                  onChange={(e) => setForceClaim(e.target.checked)}
                />
                让模型重新立主张（忽略上方文本，额外消耗 1 次调用）
              </label>
            </div>
          </section>

          {/* 第 2 步 · 时长 */}
          <section className="rounded border border-line bg-surface p-4 shadow-card">
            <h2 className="text-sm font-semibold text-ink">口播时长</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2" data-testid="duration-presets">
              {DURATION_PRESETS.map((d) => (
                <button
                  key={d}
                  type="button"
                  className={`rounded border px-3 py-1.5 text-sm ${
                    duration === d && !customDuration
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-line text-ink hover:bg-bg'
                  }`}
                  onClick={() => {
                    setDuration(d)
                    setCustomDuration('')
                  }}
                >
                  {d}s
                </button>
              ))}
              <input
                type="number"
                aria-label="自定义时长（秒）"
                data-testid="duration-custom"
                className="w-24 rounded border border-line px-2 py-1.5 text-sm"
                placeholder="自定义"
                min={30}
                max={300}
                value={customDuration}
                onChange={(e) => pickCustomDuration(e.target.value)}
              />
            </div>
            <p className="mt-2 text-xs text-sub" data-testid="estimate-words">
              预计字数 ≈ {estimateWords} 字（{speed} 字/分 × {duration}s）
            </p>
          </section>

          {/* 第 3 步 · 结构 */}
          <section className="rounded border border-line bg-surface p-4 shadow-card">
            <h2 className="text-sm font-semibold text-ink">口播结构（两篇强制不同结构）</h2>
            <div className="mt-2 grid grid-cols-3 gap-2" data-testid="structure-grid">
              <button
                type="button"
                data-testid="structure-random"
                className={`rounded border px-3 py-2 text-sm ${
                  structureMode === 'random'
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-line text-ink hover:bg-bg'
                }`}
                onClick={() => setStructureMode('random')}
              >
                模型随机（A/B 各选）
              </button>
              {STRUCTURES.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`rounded border px-3 py-2 text-sm ${
                    structureMode === 'user' && structureType === s
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-line text-ink hover:bg-bg'
                  }`}
                  onClick={() => {
                    setStructureMode('user')
                    setStructureType(s)
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
            {structureMode === 'random' && (
              <p className="mt-2 text-xs text-sub">模型按主张与时长为两篇各选一个结构（附理由）</p>
            )}
          </section>

          {/* 第 4 步 · 参考素材 */}
          <section className="rounded border border-line bg-surface p-4 shadow-card">
            <h2 className="text-sm font-semibold text-ink">参考素材（选填，默认已带历史）</h2>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="rounded border border-line p-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-ink">历史文稿参考（保持你的风格）</p>
                  <button
                    type="button"
                    className="text-xs text-primary hover:underline"
                    data-testid="open-assim"
                    onClick={openAssim}
                  >
                    选择（已选 {assimIds.length}）
                  </button>
                </div>
                <p className="mt-1 text-xs text-sub">保持你的语言风格，避免重复自己讲过的论点</p>
              </div>
              <div className="rounded border border-line p-3">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-ink">竞品文稿参考（借爆款骨架）</p>
                  <button
                    type="button"
                    className="text-xs text-primary hover:underline"
                    data-testid="open-contrast"
                    onClick={openContrast}
                  >
                    选择（已选 {contrastIds.length}）
                  </button>
                </div>
                <p className="mt-1 text-xs text-sub">借爆款骨架，避开它们已占的角度</p>
              </div>
            </div>
            <div className="mt-3">
              <label className="block text-sm text-ink" htmlFor="script-brief">
                补充口径（选填）
              </label>
              <textarea
                id="script-brief"
                className="mt-1 w-full rounded border border-line px-3 py-2 text-sm"
                rows={2}
                maxLength={100}
                value={extraBrief}
                onChange={(e) => setExtraBrief(e.target.value)}
                placeholder="本轮额外要求，如：多讲学生党场景"
              />
              <p className="mt-1 text-right text-xs text-sub">{extraBrief.length}/100</p>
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
              本次将消耗约 7–15 次模型调用（语言指标系统本地算，不占调用）
            </p>
            <button
              type="button"
              data-testid="start-script"
              disabled={starting || loading}
              className="rounded bg-primary px-6 py-2.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
              onClick={() => void start()}
            >
              {starting ? '启动中…' : '开始写稿'}
            </button>
          </div>
        </div>
      )}

      {/* 选题弹层 */}
      {pickerOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/50">
          <div className="w-[560px] rounded-lg border border-line bg-surface p-5 shadow-card" data-testid="topic-picker">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-ink">从选题库选择</h2>
              <button type="button" className="text-sm text-sub hover:text-ink" onClick={() => setPickerOpen(false)}>
                关闭
              </button>
            </div>
            {topics.length === 0 ? (
              <p className="mt-4 text-sm text-sub">选题库还是空的，先去选题工作台跑一轮</p>
            ) : (
              <ul className="mt-3 max-h-[380px] space-y-2 overflow-y-auto">
                {topics.map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      className="w-full rounded border border-line px-3 py-2 text-left text-sm hover:bg-bg"
                      onClick={() => {
                        applyTopic(t.id)
                        setPickerOpen(false)
                      }}
                    >
                      <span className="block truncate text-ink">{t.claim}</span>
                      <span className="mt-0.5 block text-xs text-sub">
                        {t.type_name ?? '未分类'} · 已生成 {t.generated_count} 篇
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* 历史文稿弹层：全部历史 + 备选 adopted */}
      {assimOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/50">
          <div className="w-[560px] rounded-lg border border-line bg-surface p-5 shadow-card" data-testid="assim-modal">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-ink">历史文稿参考（历史 + 已采纳/已发布备选）</h2>
              <button type="button" className="text-sm text-sub hover:text-ink" onClick={() => setAssimOpen(false)}>
                关闭
              </button>
            </div>
            <ul className="mt-3 max-h-[380px] space-y-2 overflow-y-auto">
              {histories.map((a) => (
                <li key={`h-${a.id}`}>
                  <label className="flex cursor-pointer items-start gap-2 rounded border border-line px-3 py-2 text-sm hover:bg-bg">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={assimDraft.includes(a.id)}
                      onChange={() => toggle(assimDraft, setAssimDraft, a.id)}
                      aria-label={`历史 ${a.title}`}
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-ink">{a.title}</span>
                      <span className="block text-xs text-sub">历史 · {a.word_count} 字</span>
                    </span>
                  </label>
                </li>
              ))}
              {backupArticles.map((a) => (
                <li key={`g-${a.id}`}>
                  <label className="flex cursor-pointer items-start gap-2 rounded border border-line px-3 py-2 text-sm hover:bg-bg">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={assimDraft.includes(a.id)}
                      onChange={() => toggle(assimDraft, setAssimDraft, a.id)}
                      aria-label={`备选 ${a.title}`}
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-ink">
                        {a.title}
                        {a.status === 'published' ? (
                          <span className="ml-2 rounded bg-sub/10 px-1.5 py-0.5 text-xs text-sub" data-testid="backup-status-tag">已发布</span>
                        ) : (
                          <span className="ml-2 rounded bg-unpub/10 px-1.5 py-0.5 text-xs text-unpub" data-testid="backup-status-tag">未发布</span>
                        )}
                      </span>
                      <span className="block text-xs text-sub">备选稿 · {a.word_count} 字</span>
                    </span>
                  </label>
                </li>
              ))}
              {histories.length === 0 && backupArticles.length === 0 && (
                <p className="text-sm text-sub">没有可选素材</p>
              )}
            </ul>
            {/* 确认条：草稿选择点「确认」才写回生效 */}
            <div className="mt-4 flex items-center justify-between border-t border-line pt-3">
              <p className="text-xs text-sub" data-testid="assim-count">
                已选 {assimDraft.length} 篇
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="rounded border border-line px-3 py-1.5 text-sm text-sub hover:bg-bg"
                  onClick={() => setAssimOpen(false)}
                >
                  取消
                </button>
                <button
                  type="button"
                  data-testid="confirm-assim"
                  className="rounded bg-primary px-4 py-1.5 text-sm font-medium text-white hover:opacity-90"
                  onClick={confirmAssim}
                >
                  确认（{assimDraft.length} 篇）
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 竞品文稿弹层：active 竞品，默认不选 */}
      {contrastOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/50">
          <div className="w-[560px] rounded-lg border border-line bg-surface p-5 shadow-card" data-testid="contrast-modal">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-ink">竞品文稿参考（active 竞品）</h2>
              <button type="button" className="text-sm text-sub hover:text-ink" onClick={() => setContrastOpen(false)}>
                关闭
              </button>
            </div>
            {competitors.length === 0 ? (
              <p className="mt-4 text-sm text-sub">还没有竞品文章</p>
            ) : (
              <ul className="mt-3 max-h-[380px] space-y-2 overflow-y-auto">
                {competitors.map((a) => (
                  <li key={a.id}>
                    <label className="flex cursor-pointer items-start gap-2 rounded border border-line px-3 py-2 text-sm hover:bg-bg">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={contrastDraft.includes(a.id)}
                        onChange={() => toggle(contrastDraft, setContrastDraft, a.id)}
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
            {/* 确认条：草稿选择点「确认」才写回生效 */}
            <div className="mt-4 flex items-center justify-between border-t border-line pt-3">
              <p className="text-xs text-sub" data-testid="contrast-count">
                已选 {contrastDraft.length} 篇
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="rounded border border-line px-3 py-1.5 text-sm text-sub hover:bg-bg"
                  onClick={() => setContrastOpen(false)}
                >
                  取消
                </button>
                <button
                  type="button"
                  data-testid="confirm-contrast"
                  className="rounded bg-primary px-4 py-1.5 text-sm font-medium text-white hover:opacity-90"
                  onClick={confirmContrast}
                >
                  确认（{contrastDraft.length} 篇）
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  )
}
