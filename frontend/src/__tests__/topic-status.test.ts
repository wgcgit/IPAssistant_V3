/** 选题状态口径（唯一来源 utils/topicStatus.ts）—— 2026-12-15。
 *
 * 🔴 回归点：`status='generated'` 只表示「写稿跑过」，一篇都没采纳时它仍是 'generated'
 * 但 generated_count=0 → 判「已生成」就会误标（T-001 就是这么漏的）。
 */
import { describe, expect, it } from 'vitest'

import { topicStatusLabel } from '../utils/topicStatus'

describe('topicStatusLabel', () => {
  it('写稿跑过但一篇没采纳 → 仍是「未生成」（不是「已生成」）', () => {
    expect(topicStatusLabel({ status: 'generated', generated_count: 0 })).toBe('未生成')
  })

  it('采纳 N 篇 → 「已生成 N 篇」', () => {
    expect(topicStatusLabel({ status: 'generated', generated_count: 1 })).toBe('已生成 1 篇')
    expect(topicStatusLabel({ status: 'generated', generated_count: 2 })).toBe('已生成 2 篇')
  })

  it('写稿中 → 「生成中」（盖过计数）', () => {
    expect(topicStatusLabel({ status: 'generating', generated_count: 0 })).toBe('生成中')
    expect(topicStatusLabel({ status: 'generating', generated_count: 3 })).toBe('生成中')
  })

  it('刚采纳进备选库、还没写稿 → 「未生成」', () => {
    expect(topicStatusLabel({ status: 'adopted', generated_count: 0 })).toBe('未生成')
  })
})
