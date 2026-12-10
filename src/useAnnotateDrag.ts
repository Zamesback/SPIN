import { useEffect, type RefObject } from 'react'
import { mergeLineRects, normalizeRects, rectFromPoints } from './annotate'

/**
 * 标注的两种取法：
 * 1. **选中文字**（PDF 有文本层时）→ 高亮跟着文字走，多行自动合并成一条
 * 2. **拖一个框**（扫描件 / 图片 / 没文字的地方）→ 老办法
 *
 * 判定在 pointerup：先看浏览器选区有没有内容，有就按选区提交，没有再退回拖框。
 */
export function useAnnotateDrag(
  boxRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  onCommit: (rects: number[][], text?: string) => void,
) {
  useEffect(() => {
    const box = boxRef.current
    if (!box || !enabled) return

    let start: { x: number; y: number } | null = null
    let ghost: HTMLDivElement | null = null

    const down = (e: PointerEvent) => {
      if (e.button !== 0) return
      if ((e.target as HTMLElement)?.closest?.('.hl')) return
      const inText = !!(e.target as HTMLElement)?.closest?.('.textLayer')
      /* 在文本层上按下：**不要** preventDefault，否则浏览器没法划选 */
      if (!inText) {
        e.preventDefault()
        e.stopPropagation()
      }
      start = { x: e.clientX, y: e.clientY }
    }

    const move = (e: PointerEvent) => {
      if (!start) return
      const r = box.getBoundingClientRect()
      const movedFar =
        Math.abs(e.clientX - start.x) > 4 || Math.abs(e.clientY - start.y) > 4
      if (!movedFar) return
      if (!ghost) {
        ghost = document.createElement('div')
        ghost.className = 'hl-marquee'
        box.appendChild(ghost)
      }
      const x = Math.min(start.x, e.clientX)
      const y = Math.min(start.y, e.clientY)
      ghost.style.left = `${x - r.left}px`
      ghost.style.top = `${y - r.top}px`
      ghost.style.width = `${Math.abs(e.clientX - start.x)}px`
      ghost.style.height = `${Math.abs(e.clientY - start.y)}px`
    }

    const up = (e: PointerEvent) => {
      if (!start) return
      const from = start
      const r = box.getBoundingClientRect()
      start = null
      ghost?.remove()
      ghost = null

      /* ① 先看浏览器选区（PDF 文本层上划选） */
      const sel = window.getSelection()
      if (sel && !sel.isCollapsed && sel.rangeCount) {
        const range = sel.getRangeAt(0)
        if (box.contains(range.commonAncestorContainer)) {
          const text = sel.toString().trim()
          const rects = mergeLineRects(
            normalizeRects(Array.from(range.getClientRects()), r),
          )
          sel.removeAllRanges()
          if (rects.length) {
            onCommit(rects, text)
            return
          }
        }
      }

      /* ② 没有选区 → 退回"拖一个框"（扫描件、图片、空白处） */
      const rects = rectFromPoints(from, { x: e.clientX, y: e.clientY }, r)
      if (rects.length) onCommit(mergeLineRects(rects))
    }

    box.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => {
      box.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      ghost?.remove()
    }
  }, [boxRef, enabled, onCommit])
}
