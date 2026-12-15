/** 选题状态口径的唯一来源（列表页与详情页共用，别各写一份）。
 *
 * 口径（2026-12-15 定，§技术实现约定 §11）：
 * - `status='generating'` → 生成中（写稿 Run 在跑）；
 * - `generated_count > 0` → 「已生成 N 篇」—— **按采纳稿数算**，不是按 status 算；
 * - 其余 → 「未生成」。
 *
 * 🔴 为什么不能按 status 判「已生成」：`status='generated'` 只表示「写稿跑过」，
 * 一篇都没采纳时它仍然是 'generated' 但 generated_count=0 → 按 status 筛会把
 * 这种话题误判成「已生成」（T-001 就是这么被漏掉的）。
 */

export interface TopicStatusLike {
  status: string
  generated_count: number
}

export function topicStatusLabel(t: TopicStatusLike): string {
  if (t.status === 'generating') return '生成中'
  if (t.generated_count > 0) return `已生成 ${t.generated_count} 篇`
  return '未生成'
}
