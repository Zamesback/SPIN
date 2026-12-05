import type { Annotation, AnnotationColor } from './types'

export const ANNO_COLORS: { key: AnnotationColor; label: string; css: string }[] = [
  { key: 'amber', label: '提亮', css: '#f0b429' },
  { key: 'red', label: '强调', css: '#e2564a' },
  { key: 'green', label: '待查', css: '#4fb07a' },
]

export const newAnnoId = () =>
  'an-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

/**
 * 把屏幕矩形换算成相对某个盒子的归一化坐标。
 * 传进来的 DOMRect 是视口坐标，box 也是 —— 相减即可。
 */
export function normalizeRects(rects: DOMRect[], box: DOMRect): number[][] {
  const out: number[][] = []
  for (const r of rects) {
    if (r.width < 1.5 || r.height < 1.5) continue
    const x0 = clamp01((r.left - box.left) / box.width)
    const x1 = clamp01((r.right - box.left) / box.width)
    const y0 = clamp01((r.top - box.top) / box.height)
    const y1 = clamp01((r.bottom - box.top) / box.height)
    if (x1 - x0 < 0.002 || y1 - y0 < 0.002) continue
    out.push([x0, y0, x1, y1])
  }
  return out
}

/** 一个拖动产生的框 */
export function rectFromPoints(
  a: { x: number; y: number },
  b: { x: number; y: number },
  box: DOMRect,
): number[][] {
  const x0 = clamp01((Math.min(a.x, b.x) - box.left) / box.width)
  const x1 = clamp01((Math.max(a.x, b.x) - box.left) / box.width)
  const y0 = clamp01((Math.min(a.y, b.y) - box.top) / box.height)
  const y1 = clamp01((Math.max(a.y, b.y) - box.top) / box.height)
  if (x1 - x0 < 0.004 || y1 - y0 < 0.004) return []
  return [[x0, y0, x1, y1]]
}

/**
 * 同一行里被浏览器切成好几段的矩形，合并成一个，看起来才像荧光笔。
 * 判定：竖直方向重叠超过 60%。
 */
export function mergeLineRects(rects: number[][]): number[][] {
  const sorted = [...rects].sort((a, b) => a[1] - b[1] || a[0] - b[0])
  const out: number[][] = []
  for (const r of sorted) {
    const last = out[out.length - 1]
    if (last) {
      const vOverlap =
        Math.min(last[3], r[3]) - Math.max(last[1], r[1])
      const minH = Math.min(last[3] - last[1], r[3] - r[1])
      if (minH > 0 && vOverlap / minH > 0.6 && r[0] <= last[2] + 0.02) {
        last[2] = Math.max(last[2], r[2])
        last[3] = Math.max(last[3], r[3])
        continue
      }
    }
    out.push([...r])
  }
  return out
}

/** 同一页上的标注合并成一组，方便渲染 */
export function byPage(list: Annotation[], page: number): Annotation[] {
  return list.filter((a) => a.page === page)
}
