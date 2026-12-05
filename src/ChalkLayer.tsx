import { useCallback, useEffect, useRef } from 'react'
import type { PointerEvent as RPointerEvent } from 'react'
import type { ChalkStroke, ChalkTool } from './types'

type Bounds = { x: number; y: number; w: number; h: number }

type Props = {
  strokes: ChalkStroke[]
  drawing: boolean
  tool: ChalkTool
  color: string
  width: number
  bounds: Bounds
  toWorld: (clientX: number, clientY: number) => { x: number; y: number }
  onCommit: (s: ChalkStroke) => void
}

/** 确定性随机：同一条笔画重绘不会闪 */
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function seedOf(id: string) {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** 把折线走成平滑曲线（中点二次），手画的圈才不会是一圈多边形 */
function tracePath(ctx: CanvasRenderingContext2D, pts: number[], ox: number, oy: number) {
  const n = pts.length
  ctx.beginPath()
  ctx.moveTo(pts[0] + ox, pts[1] + oy)
  if (n <= 4) {
    ctx.lineTo(pts[n - 2] + ox, pts[n - 1] + oy)
    return
  }
  for (let i = 2; i < n - 2; i += 2) {
    const xc = (pts[i] + pts[i + 2]) / 2
    const yc = (pts[i + 1] + pts[i + 3]) / 2
    ctx.quadraticCurveTo(pts[i] + ox, pts[i + 1] + oy, xc + ox, yc + oy)
  }
  ctx.lineTo(pts[n - 2] + ox, pts[n - 1] + oy)
}

/** 粉笔笔触：三遍抖动描边 + 沿线的颗粒，模拟粉笔在粗糙板面上的挂粉 */
function paint(ctx: CanvasRenderingContext2D, s: ChalkStroke, bounds: Bounds) {
  const pts = s.pts
  if (pts.length < 4) return
  const rnd = mulberry32(seedOf(s.id))
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, -bounds.x, -bounds.y)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  if (s.tool === 'erase') {
    ctx.globalCompositeOperation = 'destination-out'
    ctx.globalAlpha = 1
    ctx.strokeStyle = '#000'
    ctx.lineWidth = s.width * 3
    tracePath(ctx, pts, 0, 0)
    ctx.stroke()
    ctx.restore()
    return
  }

  if (s.tool === 'mark') {
    /* 高亮在深色板上要「发光」，用 lighter 叠加 */
    ctx.globalCompositeOperation = 'lighter'
    for (let p = 0; p < 2; p++) {
      ctx.globalAlpha = p === 0 ? 0.1 : 0.07
      ctx.strokeStyle = s.color
      ctx.lineWidth = s.width * (p === 0 ? 3.6 : 2.4)
      tracePath(ctx, pts, 0, 0)
      ctx.stroke()
    }
    ctx.restore()
    return
  }

  for (let p = 0; p < 3; p++) {
    const ox = (rnd() - 0.5) * 2.4
    const oy = (rnd() - 0.5) * 2.4
    ctx.globalAlpha = p === 0 ? 0.2 : p === 1 ? 0.15 : 0.1
    ctx.strokeStyle = s.color
    ctx.lineWidth = s.width * (0.55 + rnd() * 0.7)
    tracePath(ctx, pts, ox, oy)
    ctx.stroke()
  }

  // 颗粒：粉笔的边缘是被碾碎的，不是干净的
  ctx.globalAlpha = 1
  ctx.fillStyle = s.color
  for (let i = 0; i < pts.length - 2; i += 2) {
    const x = pts[i]
    const y = pts[i + 1]
    const x2 = pts[i + 2]
    const y2 = pts[i + 3]
    const len = Math.hypot(x2 - x, y2 - y) || 1
    const n = Math.min(8, Math.max(1, Math.round(len / 4)))
    for (let k = 0; k < n; k++) {
      const t = k / n
      const rr = rnd()
      ctx.globalAlpha = 0.04 + rr * 0.34
      const rad = 0.4 + rnd() * 1.5
      ctx.beginPath()
      ctx.arc(
        x + (x2 - x) * t + (rnd() - 0.5) * s.width * 1.8,
        y + (y2 - y) * t + (rnd() - 0.5) * s.width * 1.8,
        rad,
        0,
        Math.PI * 2,
      )
      ctx.fill()
    }
  }
  ctx.restore()
}

export default function ChalkLayer({
  strokes,
  drawing,
  tool,
  color,
  width,
  bounds,
  toWorld,
  onCommit,
}: Props) {
  const baseRef = useRef<HTMLCanvasElement | null>(null)
  const liveRef = useRef<HTMLCanvasElement | null>(null)
  const curRef = useRef<ChalkStroke | null>(null)

  /* 已提交笔画：全量重绘 */
  useEffect(() => {
    const c = baseRef.current
    if (!c) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, c.width, c.height)
    for (const s of strokes) paint(ctx, s, bounds)
  }, [strokes, bounds])

  const clearLive = useCallback(() => {
    const c = liveRef.current
    if (!c) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, c.width, c.height)
  }, [])

  const repaintLive = useCallback(() => {
    if (!curRef.current) return
    clearLive()
    const c = liveRef.current
    const ctx = c?.getContext('2d')
    if (!ctx) return
    paint(ctx, curRef.current, bounds)
  }, [bounds, clearLive])

  const onDown = (e: RPointerEvent<HTMLCanvasElement>) => {
    if (!drawing) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = toWorld(e.clientX, e.clientY)
    curRef.current = {
      id: 'k' + Math.random().toString(36).slice(2, 9),
      tool,
      color,
      width,
      pts: [p.x, p.y, p.x + 0.1, p.y + 0.1],
    }
    repaintLive()
  }

  const onMove = (e: RPointerEvent<HTMLCanvasElement>) => {
    if (!curRef.current) return
    const p = toWorld(e.clientX, e.clientY)
    const pts = curRef.current.pts
    const lx = pts[pts.length - 2]
    const ly = pts[pts.length - 1]
    if (Math.hypot(p.x - lx, p.y - ly) < 1.6) return
    pts.push(p.x, p.y)
    repaintLive()
  }

  const finish = () => {
    const s = curRef.current
    curRef.current = null
    clearLive()
    if (!s || s.pts.length < 4) return
    onCommit(s)
  }

  const size = { width: Math.round(bounds.w), height: Math.round(bounds.h) }

  return (
    <div
      className="chalk-layer"
      style={{ left: bounds.x, top: bounds.y, width: bounds.w, height: bounds.h }}
    >
      <canvas ref={baseRef} className="chalk-canvas" style={size} {...size} />
      <canvas
        ref={liveRef}
        className={'chalk-canvas chalk-live' + (drawing ? ' is-drawing' : '')}
        style={size}
        {...size}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={finish}
        onPointerCancel={finish}
      />
    </div>
  )
}
