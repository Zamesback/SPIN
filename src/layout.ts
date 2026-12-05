/**
 * 按关系重排黑板。
 *
 * 不让模型直接吐坐标 —— 它给的数字基本没法用（重叠、跑出黑板、缩放乱）。
 * 这里把「AI 找出的关系」当作约束，用一次小型力导向模拟排位置：
 *   · 所有卡片互相排斥（不重叠）
 *   · 有关系的卡片互相吸引（靠拢）
 *   · 轻微向中心收（不散成一盘沙）
 * 结果再夹回黑板可见范围内。
 */

import type { Pinned, Relation, RelationKind } from './types'

interface Box {
  x: number
  y: number
  w: number
  h: number
}

export function layoutByRelations(
  pins: Pinned[],
  relations: Relation[],
  frame: Box,
): Map<string, { x: number; y: number }> {
  const out = new Map<string, { x: number; y: number }>()
  if (pins.length === 0) return out

  const cx = frame.x + frame.w / 2
  const cy = frame.y + frame.h / 2
  const pad = 90

  /* 初始位置：围绕中心撒开，避免全部重合导致斥力爆炸 */
  const n = pins.length
  const nodes = pins.map((p, i) => {
    const a = (i / n) * Math.PI * 2
    const r = Math.min(frame.w, frame.h) * 0.28
    return {
      id: p.id,
      x: cx + Math.cos(a) * r,
      y: cy + Math.sin(a) * r,
      w: p.placement.w,
      h: p.placement.h,
      rot: p.placement.rotation,
    }
  })
  const index = new Map(nodes.map((x, i) => [x.id, i]))

  /* 关系的两端口 */
  const links = relations
    .map((r) => {
      const a = index.get(r.fromPin)
      const b = index.get(r.toPin)
      return a !== undefined && b !== undefined && a !== b
        ? { a, b, k: r.kind }
        : null
    })
    .filter((x): x is { a: number; b: number; k: RelationKind } => !!x)

  const ITER = 260
  for (let step = 0; step < ITER; step++) {
    const cool = 1 - step / ITER

    /* 排斥：按半宽高做矩形近似，避免卡片压在一起 */
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const A = nodes[i]
        const B = nodes[j]
        const minX = (A.w + B.w) / 2 + 34
        const minY = (A.h + B.h) / 2 + 30
        let dx = B.x - A.x
        let dy = B.y - A.y
        if (dx === 0 && dy === 0) {
          dx = (Math.random() - 0.5) * 10
          dy = (Math.random() - 0.5) * 10
        }
        const ox = minX - Math.abs(dx)
        const oy = minY - Math.abs(dy)
        if (ox > 0 && oy > 0) {
          /* 只沿重叠更浅的那个方向推开，卡片不会被推得乱飞 */
          if (ox / minX < oy / minY) {
            const push = (ox / 2) * (Math.sign(dx) || 1) * 0.6 * cool
            A.x -= push
            B.x += push
          } else {
            const push = (oy / 2) * (Math.sign(dy) || 1) * 0.6 * cool
            A.y -= push
            B.y += push
          }
        }
      }
    }

    /* 吸引：有关系的靠拢，矛盾关系稍微拉开（好让线看得见） */
    for (const L of links) {
      const A = nodes[L.a]
      const B = nodes[L.b]
      const dx = B.x - A.x
      const dy = B.y - A.y
      const dist = Math.hypot(dx, dy) || 1
      const want = L.k === 'contradiction' ? 520 : 380
      const f = ((dist - want) / dist) * 0.06 * cool
      const fx = dx * f
      const fy = dy * f
      A.x += fx
      A.y += fy
      B.x -= fx
      B.y -= fy
    }

    /* 向中心轻收 */
    for (const p of nodes) {
      p.x += (cx - p.x) * 0.004 * cool
      p.y += (cy - p.y) * 0.004 * cool
    }
  }

  /* 收尾：力导向难免还有残余重叠，这里硬性推开，直到两两不压 */
  const minGapX = 26
  const minGapY = 22
  for (let pass = 0; pass < 90; pass++) {
    let moved = false
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const A = nodes[i]
        const B = nodes[j]
        const needX = (A.w + B.w) / 2 + minGapX
        const needY = (A.h + B.h) / 2 + minGapY
        const dx = B.x - A.x
        const dy = B.y - A.y
        const ox = needX - Math.abs(dx)
        const oy = needY - Math.abs(dy)
        if (ox <= 0 || oy <= 0) continue
        moved = true
        /* 沿更浅的方向分开，各退一半 */
        if (ox < oy) {
          const s = (Math.sign(dx) || 1) * (ox / 2 + 1)
          A.x -= s
          B.x += s
        } else {
          const s = (Math.sign(dy) || 1) * (oy / 2 + 1)
          A.y -= s
          B.y += s
        }
      }
    }
    /* 推开后别跑出黑板 */
    for (const p of nodes) {
      p.x = Math.min(
        frame.x + frame.w - pad - p.w / 2,
        Math.max(frame.x + pad + p.w / 2, p.x),
      )
      p.y = Math.min(
        frame.y + frame.h - pad - p.h / 2,
        Math.max(frame.y + pad + p.h / 2, p.y),
      )
    }
    if (!moved) break
  }

  /* 夹回黑板范围，并把位置换算成左上角 */
  const left = frame.x + pad
  const right = frame.x + frame.w - pad
  const top = frame.y + pad
  const bottom = frame.y + frame.h - pad
  for (const p of nodes) {
    const x = Math.min(right, Math.max(left, p.x))
    const y = Math.min(bottom, Math.max(top, p.y))
    out.set(p.id, {
      x: Math.round(x - p.w / 2),
      y: Math.round(y - p.h / 2),
    })
  }
  return out
}
