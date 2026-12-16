/** P03 类型标签管理：列表 + 提示条 + 新建/编辑 modal + 空态。
 * 类型仅归类不影响生成（PRD §4.3.1）；删除在编辑 modal 内、被引用时禁用。 */
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'

import { api, ApiError } from '../api/client'
import type { ArticleType } from '../api/types'
import AppShell from '../components/AppShell'
import Ellipsis from '../components/Ellipsis'

export default function TypesPage() {
  const [types, setTypes] = useState<ArticleType[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  // modal 状态：null=关闭；{id:null}=新建；{id}=编辑
  const [editing, setEditing] = useState<{ id: number | null; name: string; remark: string } | null>(null)
  const [modalError, setModalError] = useState('')
  const [busy, setBusy] = useState(false)

  const reload = () =>
    api
      .listTypes()
      .then(setTypes)
      .catch((err) => setError(err instanceof ApiError ? err.message : '加载失败'))
      .finally(() => setLoading(false))

  useEffect(() => {
    reload()
  }, [])

  const showToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(''), 2500)
  }

  const openCreate = () => setEditing({ id: null, name: '', remark: '' })
  const openEdit = (t: ArticleType) => setEditing({ id: t.id, name: t.name, remark: t.remark })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!editing) return
    if (!editing.name.trim()) {
      setModalError('标签名不能为空')
      return
    }
    setModalError('')
    setBusy(true)
    try {
      if (editing.id === null) {
        await api.createType(editing.name.trim(), editing.remark.trim())
        showToast('类型标签已创建')
      } else {
        await api.patchType(editing.id, { name: editing.name.trim(), remark: editing.remark.trim() })
        showToast('类型标签已保存')
      }
      setEditing(null)
      reload()
    } catch (err) {
      setModalError(err instanceof ApiError ? err.message : '保存失败')
    } finally {
      setBusy(false)
    }
  }

  const toggleStatus = async (t: ArticleType) => {
    const next = t.status === 'active' ? 'inactive' : 'active'
    if (next === 'inactive' && !window.confirm(`确定停用「${t.name}」？停用后不可再被新文章选择`)) return
    try {
      await api.patchType(t.id, { status: next })
      reload()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '操作失败')
    }
  }

  const remove = async (t: ArticleType) => {
    if (t.usage_count > 0) return // 按钮已禁用，双保险
    if (!window.confirm(`确定删除「${t.name}」？该操作不可恢复`)) return
    try {
      await api.deleteType(t.id)
      setEditing(null)
      showToast('类型标签已删除')
      reload()
    } catch (err) {
      setModalError(err instanceof ApiError ? err.message : '删除失败')
    }
  }

  return (
    <AppShell title="类型标签" wide>
      <div className="mb-3 flex items-center justify-between">
        <p className="rounded bg-bg px-3 py-2 text-xs text-sub">
          V3.0 阶段类型仅用于归类与筛选，不影响生成内容与评分
        </p>
        <button
          type="button"
          onClick={openCreate}
          className="rounded bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90"
        >
          新建类型
        </button>
      </div>

      {error && (
        <p role="alert" className="mb-3 text-sm text-danger">
          {error}
        </p>
      )}

      <div className="overflow-x-auto rounded border border-line bg-surface shadow-card">
        {loading ? (
          <p className="p-8 text-center text-sm text-sub">加载中…</p>
        ) : types.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16" data-testid="types-empty">
            <p className="text-sm text-sub">还没有任何类型标签。你写什么、怎么写，先从手建 3–5 个标签开始</p>
            <button
              type="button"
              onClick={openCreate}
              className="mt-4 rounded bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90"
            >
              新建类型
            </button>
          </div>
        ) : (
          <table className="w-full text-sm" data-testid="types-table">
            <thead>
              <tr className="border-b border-line text-left text-xs text-sub">
                <th className="px-4 py-2 whitespace-nowrap font-medium">标签名</th>
                <th className="px-4 py-2 font-medium">备注</th>
                <th className="px-4 py-2 whitespace-nowrap text-right font-medium">被引用次数</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">状态</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {types.map((t) => (
                <tr key={t.id} className="border-b border-line/60 last:border-0">
                  <td className="max-w-[14rem] whitespace-nowrap px-4 py-2.5 text-ink">
                    <Ellipsis text={t.name} />
                  </td>
                  <td className="max-w-[28rem] px-4 py-2.5 text-sub">
                    <Ellipsis text={t.remark || '—'} />
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono tabular-nums">{t.usage_count}</td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <span
                      className={`rounded px-2 py-0.5 text-xs ${
                        t.status === 'active'
                          ? 'bg-success/10 text-success'
                          : 'bg-bg text-sub'
                      }`}
                    >
                      {t.status === 'active' ? '启用' : '停用'}
                    </span>
                  </td>
                  <td className="w-[1%] whitespace-nowrap px-4 py-2.5">
                    <button type="button" className="text-primary hover:underline" onClick={() => openEdit(t)}>
                      编辑
                    </button>
                    <button
                      type="button"
                      className="ml-3 text-sub hover:text-danger"
                      onClick={() => void toggleStatus(t)}
                    >
                      {t.status === 'active' ? '停用' : '启用'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {editing && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/50">
          <form
            className="w-[480px] rounded-lg border border-line bg-surface p-6 shadow-card"
            onSubmit={submit}
            data-testid="type-modal"
          >
            <h2 className="text-base font-semibold text-ink">
              {editing.id === null ? '新建类型' : '编辑类型'}
            </h2>
            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-sm text-ink" htmlFor="type-name">
                  名称 <span className="text-danger">*</span>
                </label>
                <input
                  id="type-name"
                  className="mt-1 w-full rounded border border-line px-3 py-2 text-sm focus:border-primary focus:outline-none"
                  value={editing.name}
                  maxLength={20}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-sm text-ink" htmlFor="type-remark">
                  备注（选填）
                </label>
                <input
                  id="type-remark"
                  className="mt-1 w-full rounded border border-line px-3 py-2 text-sm focus:border-primary focus:outline-none"
                  value={editing.remark}
                  maxLength={100}
                  onChange={(e) => setEditing({ ...editing, remark: e.target.value })}
                />
              </div>
              {modalError && (
                <p role="alert" className="text-sm text-danger">
                  {modalError}
                </p>
              )}
            </div>
            <div className="mt-5 flex items-center justify-between">
              <p className="text-xs text-sub">
                {editing.id !== null && (
                  <>
                    <button
                      type="button"
                      className="text-danger hover:underline disabled:cursor-not-allowed disabled:text-sub/50 disabled:no-underline"
                      disabled={(types.find((t) => t.id === editing.id)?.usage_count ?? 0) > 0}
                      title={
                        (types.find((t) => t.id === editing.id)?.usage_count ?? 0) > 0
                          ? '该类型已被文章引用，请先解绑或停用'
                          : undefined
                      }
                      onClick={() => {
                        const t = types.find((x) => x.id === editing.id)
                        if (t) void remove(t)
                      }}
                    >
                      删除
                    </button>
                  </>
                )}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="rounded border border-line px-4 py-2 text-sm text-sub hover:bg-bg"
                  onClick={() => {
                    setEditing(null)
                    setModalError('')
                  }}
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
                >
                  保存
                </button>
              </div>
            </div>
            <p className="mt-3 text-xs text-sub">更多约束能力（结构偏好、证据要求、评分权重）将在后续版本开放</p>
          </form>
        </div>
      )}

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
