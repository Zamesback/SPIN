import { useEffect, useMemo, useRef, useState } from 'react'
import { useAnno } from './AnnoContext'
import { mergeLineRects, rectFromPoints } from './annotate'

/**
 * 一页自包含 HTML（抓来的网页 / markdown / docx）统一走这里。
 *
 * 两个硬知道的坑：
 * 1. sandbox 只给 allow-same-origin、**不给 allow-scripts** ——
 *    父页面能读它的 DOM（标注必需），内部脚本依然跑不了（隔离没丢）。
 * 2. **在这个 iframe 里拖动会卡死渲染进程**（实测：关闭标注也一样卡）。
 *    所以注入 user-select:none 掐掉划选，标注用父层盖一条「采集层」来拖框。
 *
 * 高亮层注入到 iframe 自己的文档里，滚动时跟着内容走，不会错位。
 */
export default function LiveFrame({
  doc,
  title,
  pinId,
  trusted = false,
  zoom = 1,
}: {
  doc: string
  title: string
  pinId: string
  /**
   * true = 我们自己生成的文档（markdown / docx，已消毒）
   *        → 开 allow-scripts + allow-same-origin，能注入高亮层、能标注
   * false = 抓来的网页
   *        → 只开 allow-scripts（不透明源），拿不到 DOM，但也拿不到我们
   */
  trusted?: boolean
  /** 内容缩放：1 = 按卡片宽度原样排版 */
  zoom?: number
}) {
  const ref = useRef<HTMLIFrameElement | null>(null)
  const capRef = useRef<HTMLDivElement | null>(null)
  const anno = useAnno()
  const [ready, setReady] = useState(false)

  const enabled = trusted && !!anno?.enabled
  const mine = useMemo(
    () => (anno ? anno.list.filter((a) => a.pinId === pinId && a.page === 0) : []),
    [anno, pinId],
  )
  const sig = useMemo(
    () => mine.map((a) => a.id + a.color + a.rects.join(',')).join('|'),
    [mine],
  )

  useEffect(() => {
    const f = ref.current
    if (!f) return
    const onLoad = () => setReady(true)
    f.addEventListener('load', onLoad)
    return () => f.removeEventListener('load', onLoad)
  }, [])

  /* 掐掉 iframe 内部的划选 —— 否则一拖就卡死 */
  useEffect(() => {
    const f = ref.current
    if (!f || !ready || !trusted) return
    const d = f.contentDocument
    if (!d) return
    /* 视觉细节：默认选区颜色太蓝，会盖住荧光笔 */
    const st = d.createElement('style')
    st.textContent = '::selection{background:rgba(240,180,40,.35)}'
    d.head?.appendChild(st)
  }, [ready, trusted])

  /* 画高亮（纯渲染，不接任何交互） */
  useEffect(() => {
    const f = ref.current
    if (!f || !ready || !trusted) return
    const d = f.contentDocument
    const root = d?.documentElement
    const body = d?.body
    if (!d || !root || !body) return

    let layer = d.getElementById('spin-hl')
    if (!layer) {
      layer = d.createElement('div')
      layer.id = 'spin-hl'
      body.appendChild(layer)
    }
    const W = root.scrollWidth
    const H = root.scrollHeight
    layer.setAttribute(
      'style',
      `position:absolute;left:0;top:0;width:${W}px;height:${H}px;` +
        `z-index:2147483647;pointer-events:none;`,
    )
    layer.textContent = ''
    for (const a of mine) {
      const bg =
        a.color === 'amber' ? '#f7c948' : a.color === 'red' ? '#f0685a' : '#5cc08a'
      for (const r of a.rects) {
        const el = d.createElement('div')
        el.setAttribute(
          'style',
          `position:absolute;left:${r[0] * 100}%;top:${r[1] * 100}%;` +
            `width:${(r[2] - r[0]) * 100}%;height:${(r[3] - r[1]) * 100}%;` +
            `background:${bg};opacity:.55;border-radius:2px;mix-blend-mode:multiply;`,
        )
        layer.appendChild(el)
      }
    }
  }, [ready, sig, mine])

  /* 采集层：标注态盖住 iframe，拖框由父层接管 */
  useEffect(() => {
    const cap = capRef.current
    const f = ref.current
    if (!cap || !f || !enabled) return

    let start: { x: number; y: number } | null = null
    let ghost: HTMLDivElement | null = null

    const down = (e: PointerEvent) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      start = { x: e.clientX, y: e.clientY }
    }
    const move = (e: PointerEvent) => {
      if (!start) return
      const r = cap.getBoundingClientRect()
      if (!ghost) {
        ghost = document.createElement('div')
        ghost.className = 'hl-marquee'
        cap.appendChild(ghost)
      }
      ghost.style.left = `${Math.min(start.x, e.clientX) - r.left}px`
      ghost.style.top = `${Math.min(start.y, e.clientY) - r.top}px`
      ghost.style.width = `${Math.abs(e.clientX - start.x)}px`
      ghost.style.height = `${Math.abs(e.clientY - start.y)}px`
    }
    const up = (e: PointerEvent) => {
      if (!start) return
      const capRect = cap.getBoundingClientRect()
      const local = rectFromPoints(start, { x: e.clientX, y: e.clientY }, capRect)
      start = null
      ghost?.remove()
      ghost = null
      if (!local.length) return
      /* 可见视口坐标 → 文档坐标，滚动时才不会跑偏 */
      const w = f.contentWindow
      const d = f.contentDocument
      if (!w || !d) return
      const root = d.documentElement
      const W = root.scrollWidth
      const H = root.scrollHeight
      const viewW = capRect.width
      const viewH = capRect.height
      if (!W || !H) return
      const rects = local.map((r) => [
        (r[0] * viewW + w.scrollX) / W,
        (r[1] * viewH + w.scrollY) / H,
        (r[2] * viewW + w.scrollX) / W,
        (r[3] * viewH + w.scrollY) / H,
      ])
      anno?.add(pinId, {
        page: 0,
        rects: mergeLineRects(
          rects.map((r) => [
            Math.max(0, Math.min(1, r[0])),
            Math.max(0, Math.min(1, r[1])),
            Math.max(0, Math.min(1, r[2])),
            Math.max(0, Math.min(1, r[3])),
          ]),
        ),
        color: anno.color,
      })
    }

    cap.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => {
      cap.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      ghost?.remove()
    }
  }, [enabled, anno, pinId])

  return (
    <div className="web-live-wrap">
      <iframe
        ref={ref}
        className="web-live"
        style={{ ['--live-z' as string]: String(zoom) }}
        sandbox={trusted ? 'allow-same-origin allow-scripts' : 'allow-scripts'}
        title={title}
        srcDoc={doc}
      />
      <div
        ref={capRef}
        className={'web-capture' + (enabled ? ' is-on' : '')}
      />
    </div>
  )
}
