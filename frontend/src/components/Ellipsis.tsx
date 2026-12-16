/** 表格长文本单元格：宽度不够时截断显示，鼠标悬停（或聚焦）用气泡显示全文。
 * 纯 CSS 实现（group-hover / group-focus-within），零 JS 依赖，不引入浮层库。
 * 气泡文案用 `content: attr(data-tip)` 渲染 ⇒ **DOM 里全文只出现一次** ✓
 * （否则 getByText 之类的查询会命中两处 ✓ 页面测试会被带偏 ✓）。
 * 用法：<Ellipsis text={a.title} className="text-ink" /> */

type Props = {
  text: string | null | undefined
  className?: string
  /** 气泡最大宽度，默认 32rem */
  bubbleMaxWidth?: string
  /** 空值占位文案 */
  empty?: string
}

export default function Ellipsis({
  text,
  className = '',
  bubbleMaxWidth = 'max-w-[32rem]',
  empty = '—',
}: Props) {
  const value = (text ?? '').trim()
  if (!value) {
    return <span className={`text-sub ${className}`}>{empty}</span>
  }
  return (
    <span className={`group relative inline-block max-w-full ${className}`}>
      <span className="block truncate" data-testid="ellipsis-text">
        {value}
      </span>
      <span
        aria-hidden
        data-testid="ellipsis-tip"
        data-tip={value}
        className={`pointer-events-none absolute left-0 top-full z-30 mt-1 hidden w-max ${bubbleMaxWidth} whitespace-pre-wrap break-words after:content-[attr(data-tip)] after:rounded after:bg-ink after:px-2.5 after:py-1.5 after:text-xs after:leading-relaxed after:text-white after:shadow-card group-hover:block group-focus-within:block`}
      />
    </span>
  )
}
