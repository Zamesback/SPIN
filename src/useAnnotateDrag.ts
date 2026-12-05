import { useEffect, type RefObject } from 'react'
import { mergeLineRects, rectFromPoints } from './annotate'

/**
 * 在一个盒子里拖出一块荧光笔。
 * 归一化坐标相对「这个盒子」，所以 PDF 每页、每张图各自独立。
 */
export function useAnnotateDrag(
  boxRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  onCommit: (rects: number[][]) => void,
) {
  useEffect(() => {
    const box = boxRef.current
    if (!box || !enabled) return

    let start: { x: number; y: number } | null = null
    let ghost: HTMLDivElement | null = null

    const down = (e: PointerEvent) => {
      if (e.button !== 0) return
      if ((e.target as HTMLElement)?.closest?.('.hl')) return
      e.preventDefault()
      e.stopPropagation()
      start = { x: e.clientX, y: e.clientY }
    }

    const move = (e: PointerEvent) => {
      if (!start) return
      const r = box.getBoundingClientRect()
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
      const r = box.getBoundingClientRect()
      const rects = rectFromPoints(start, { x: e.clientX, y: e.clientY }, r)
      start = null
      ghost?.remove()
      ghost = null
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
