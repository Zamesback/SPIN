/**
 * 形状工具：箭头 / 直线 / 圆。
 *
 * 不做矢量图元，而是**把形状栅格成一条粉笔折线**交给已有的 ChalkLayer：
 * 这样黑板擦、缩放、持久化、导出全部自动复用，不用新开一套数据。
 *
 * 手绘感来自两件事：
 * 1. 沿路径加低频扰动（不是随机噪点，是缓慢的晃动）
 * 2. 同一条线画两遍，第二遍略微偏移、透明度更低 —— 真粉笔一次画不实
 */

const rnd = (i: number, seed: number) => {
  const x = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453
  return x - Math.floor(x)
}

/** 低频晃动：让线条像手画的，而不是CAD 拉的 */
function wobble(i: number, seed: number, amp: number): number {
  return (
    Math.sin(i * 0.35 + seed) * amp * 0.6 + (rnd(i, seed) - 0.5) * amp * 0.8
  )
}

export type ShapeKind = 'arrow' | 'line' | 'ellipse'

/** 生成一条形状的粉笔折线（世界坐标扁平数组） */
export function shapePoints(
  kind: ShapeKind,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number[] {
  const pts: number[] = []
  const seed = (x1 + y1 + x2 + y2) % 97

  if (kind === 'line' || kind === 'arrow') {
    const dx = x2 - x1
    const dy = y2 - y1
    const len = Math.hypot(dx, dy) || 1
    const steps = Math.max(8, Math.min(140, Math.round(len / 6)))
    /* 垂直于线方向，用来做晃动 */
    const nx = -dy / len
    const ny = dx / len
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const w = wobble(i, seed, 2.2)
      pts.push(x1 + dx * t + nx * w, y1 + dy * t + ny * w)
    }
    if (kind === 'arrow') {
      /* 一笔画成：杆 → 回到箭尖 → 左翼 → 回箭尖 → 右翼。
         这样不用断笔，粉笔连得上，也像真人随手画的箭头。 */
      const head = Math.min(30, len * 0.3)
      const a = Math.atan2(dy, dx)
      for (const sign of [-1, 1]) {
        const ang = a + Math.PI + sign * 0.44
        const hx = x2 + Math.cos(ang) * head
        const hy = y2 + Math.sin(ang) * head
        const hs = Math.max(6, Math.round(head / 2.6))
        for (let i = 0; i <= hs; i++) {
          const t = i / hs
          pts.push(
            x2 + (hx - x2) * t + wobble(i, seed + sign * 11, 1.4),
            y2 + (hy - y2) * t,
          )
        }
        /* 回到箭尖 */
        for (let i = hs; i >= 0; i--) {
          const t = i / hs
          pts.push(
            x2 + (hx - x2) * t + wobble(i, seed + sign * 11, 1.4),
            y2 + (hy - y2) * t,
          )
        }
      }
    }
    return pts
  }

  /* 椭圆：从起点方向起笔，绕一圈多一点，像手画的圈没接严 */
  const cx = (x1 + x2) / 2
  const cy = (y1 + y2) / 2
  const rx = Math.abs(x2 - x1) / 2 || 1
  const ry = Math.abs(y2 - y1) / 2 || 1
  const steps = 96
  const over = 1.06 /* 多画一点，别严丝合缝 */
  const start = Math.atan2(y1 - cy, x1 - cx)
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2 * over
    const a = start + t
    const w = wobble(i, seed, 3.2)
    pts.push(
      cx + Math.cos(a) * (rx + w),
      cy + Math.sin(a) * (ry + w),
    )
  }
  return pts
}
