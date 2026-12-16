/** P10 备选文章库（M5 拍板④⑤）：列表 adopted/published；页头状态说明；标记已发布行内二次确认；
 * 操作：查看/修订（P11）、标记已发布、导出提词卡（P19）。 */
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import type { ArticleListItem } from '../api/types'
import AppShell from '../components/AppShell'
import Ellipsis from '../components/Ellipsis'

export default function BackupListPage() {
  const [items, setItems] = useState<ArticleListItem[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const [publishing, setPublishing] = useState<ArticleListItem | null>(null)
  const [busy, setBusy] = useState(false)

  const reload = () => {
    return api
      .listArticles({ origin: 'generated', page_size: 100 })
      .then((out) => {
        setItems(out.items)
        setTotal(out.total)
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : '加载失败'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    void reload()
  }, [])

  const showToast = (msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(''), 2500)
  }

  const confirmPublish = async () => {
    if (!publishing) return
    setBusy(true)
    try {
      await api.publishArticle(publishing.id)
      showToast(`已标记发布 ${publishing.display_no}，已进入历史文章视图`)
      setPublishing(null)
      void reload()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '标记失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AppShell title="生成口播稿库" wide>
      {error && (
        <p role="alert" className="mb-3 text-sm text-danger">
          {error}
        </p>
      )}
      <p className="mb-3 text-xs text-sub" data-testid="status-note">
        已采纳 = 合格稿；标记已发布后进入历史文章视图，仍是同一条目
      </p>

      {loading ? (
        <p className="p-8 text-center text-sm text-sub">加载中…</p>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded border border-line bg-surface py-16 shadow-card" data-testid="backup-empty">
          <p className="text-sm text-sub">备选文章库还是空的。写稿运行采纳后，稿件会沉淀在这里</p>
          <Link to="/workbench/script" className="mt-4 rounded bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90">
            去写一轮稿
          </Link>
        </div>
      ) : (
        <div className="overflow-x-auto rounded border border-line bg-surface shadow-card">
          <table className="w-full text-sm" data-testid="backup-table">
            <thead>
              <tr className="border-b border-line text-left text-xs text-sub">
                <th className="px-4 py-2 whitespace-nowrap font-medium">S 编号</th>
                <th className="px-4 py-2 font-medium">标题</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">类型</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">来源选题</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">当前版本</th>
                <th className="px-4 py-2 whitespace-nowrap text-right font-medium">字数</th>
                <th className="px-4 py-2 whitespace-nowrap text-right font-medium">时长</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">状态</th>
                <th className="px-4 py-2 whitespace-nowrap font-medium">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((a) => (
                <tr key={a.id} className="border-b border-line/60 last:border-0" data-testid={`backup-row-${a.id}`}>
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-sub">{a.display_no}</td>
                  <td className="max-w-[24rem] px-4 py-2.5 text-ink">
                    <Link to={`/backup/${a.id}`} className="block hover:text-primary hover:underline">
                      <Ellipsis text={a.title} />
                    </Link>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-sub">{a.type_name ?? '—'}</td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    {a.topic_id ? (
                      <Link to={`/topics/${a.topic_id}`} className="font-mono text-xs text-primary hover:underline">
                        T-{a.topic_id.toString().padStart(3, '0')}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-sub">v{a.version_no ?? 1}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">{a.word_count}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">{a.est_duration_sec}s</td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <span
                      className={`rounded px-2 py-0.5 text-xs ${
                        a.status === 'published' ? 'bg-success/10 text-success' : 'bg-unpub/10 text-unpub'
                      }`}
                      data-testid={`status-${a.id}`}
                    >
                      {a.status === 'published' ? '已发布' : '已采纳'}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs">
                    <Link to={`/backup/${a.id}`} className="text-primary hover:underline">
                      查看
                    </Link>
                    <Link to={`/backup/${a.id}?edit=1`} className="ml-2 text-primary hover:underline">
                      修订
                    </Link>
                    {a.status === 'published' ? (
                      <span className="ml-2 cursor-not-allowed text-sub/50" title="已发布">
                        已发布
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="ml-2 text-primary hover:underline"
                        data-testid={`publish-btn-${a.id}`}
                        onClick={() => setPublishing(a)}
                      >
                        标记已发布
                      </button>
                    )}
                    <Link to={`/articles/${a.id}/card`} className="ml-2 text-primary hover:underline">
                      导出提词卡
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!loading && items.length > 0 && <p className="mt-2 text-xs text-sub">共 {total} 条</p>}

      {/* 标记已发布二次确认弹层（拍板④：只改状态，不产生新版本） */}
      {publishing && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/50">
          <div className="w-[420px] rounded-lg border border-line bg-surface p-6 shadow-card" data-testid="publish-modal">
            <h2 className="text-base font-semibold text-ink">将把这条稿件标记为已发布</h2>
            <ul className="mt-3 space-y-1 text-sm text-sub">
              <li>· 正文不变，不产生新版本</li>
              <li>· 会同时出现在「历史文章」视图里，供以后选题与写稿参考</li>
            </ul>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className="rounded border border-line px-4 py-2 text-sm text-sub hover:bg-bg"
                onClick={() => setPublishing(null)}
              >
                取消
              </button>
              <button
                type="button"
                disabled={busy}
                className="rounded bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
                data-testid="confirm-publish"
                onClick={() => void confirmPublish()}
              >
                确认标记
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div role="status" data-testid="toast" className="fixed bottom-6 right-6 rounded border border-success/30 bg-surface px-4 py-2 text-sm text-success shadow-card">
          {toast}
        </div>
      )}
    </AppShell>
  )
}
