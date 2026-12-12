import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import type { CSSProperties } from 'react'
import type { Camera } from './types'

export const MIN_Z = 0.1
export const MAX_Z = 3.4
export const clampZ = (z: number) => Math.min(MAX_Z, Math.max(MIN_Z, z))

type Props = {
  camera: Camera
  onCamera: (c: Camera) => void
  /** 程序驱动的镜头（导演轨）走补间，用户操作走即时 */
  smooth?: boolean
  locked?: boolean
  /** 左侧被面板占掉时，把画面中心右移这么多像素 */
  offsetX?: number
  /**
   * true = 单击空白处**不**平移画布，必须双击后再拖。
   * 用来避免"拖贴纸"和"拖黑板"抢同一个手势。
   */
  panOnDoubleClick?: boolean
  children: ReactNode
}

/**
 * DOM + CSS transform 画布（架构文档第 11 节 · B 路线）
 * 整块板 = 一个 scale 的大 div，证据块 = 绝对定位子元素。
 * 富内容交互（滚动 / 翻页 / 点击）因此是浏览器原生行为。
 */
export default function Canvas({
  camera,
  onCamera,
  smooth,
  locked,
  offsetX = 0,
  panOnDoubleClick = false,
  children,
}: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  /* 渲染期就同步进 ref：滚轮事件是连续的，必须在这一帧就拦住 */
  const [vp, setVp] = useState({ w: 1440, h: 860 })
  const camRef = useRef(camera)
  /* 交互过程中镜头只在本地推进，不惊动 React —— 这是缩放流畅的关键 */
  const liveRef = useRef<Camera | null>(null)
  const rafRef = useRef(0)
  const syncRef = useRef(0)
  const worldRef = useRef<HTMLDivElement | null>(null)

  /* 外部镜头（补间 / 全览）变化时才回写本地 */
  useEffect(() => {
    if (liveRef.current) return
    camRef.current = camera
  }, [camera])
  camRef.current = liveRef.current ?? camera
  const drag = useRef<{
    id: number
    x: number
    y: number
    cx: number
    cy: number
    cz: number
  } | null>(null)
  const [dragging, setDragging] = useState(false)
  const lastDownRef = useRef<{ t: number; x: number; y: number } | null>(null)

  useEffect(() => {
    const el = hostRef.current
    if (!el) return
    const sync = () => {
      const r = el.getBoundingClientRect()
      setVp({ w: Math.max(1, Math.round(r.width)), h: Math.max(1, Math.round(r.height)) })
    }
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  /* 把一次镜头变化直接写进 DOM，并标记「正在动」 */
  const flush = useCallback(
    (c: Camera) => {
      const el = worldRef.current
      if (el) {
        el.style.transform = `translate3d(${vp.w / 2 + offsetX - c.x * c.z}px, ${
          vp.h / 2 - c.y * c.z
        }px, 0) scale(${c.z})`
        /* 手柄用它换算成"屏幕恒定大小"（见 styles.css 里的 / var(--camz)） */
        el.style.setProperty('--camz', String(c.z))
      }
    },
    [vp.w, vp.h, offsetX],
  )

  const pushLive = useCallback(
    (c: Camera) => {
      liveRef.current = c
      camRef.current = c
      hostRef.current?.classList.add('is-moving')
      if (rafRef.current) return
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0
        if (liveRef.current) flush(liveRef.current)
      })
      /* 停下来 140ms 后再同步给 React，避免每帧重渲染 14 张卡 */
      if (syncRef.current) window.clearTimeout(syncRef.current)
      syncRef.current = window.setTimeout(() => {
        const c = liveRef.current
        liveRef.current = null
        hostRef.current?.classList.remove('is-moving')
        if (c) onCamera(c)
      }, 140)
    },
    [flush, onCamera],
  )

  useEffect(() => {
    const el = hostRef.current
    if (!el || locked) return
    const onWheel = (e: WheelEvent) => {
      /* 聚焦中的卡片要能在框内滚动，所以让它自己吃掉滚轮 */
      if ((e.target as HTMLElement).closest('.sheet.is-focus')) return
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const mx = e.clientX - r.left - r.width / 2
      const my = e.clientY - r.top - r.height / 2
      const c = camRef.current
      const wx = c.x + mx / c.z
      const wy = c.y + my / c.z
      const nz = clampZ(c.z * Math.exp(-e.deltaY * 0.0016))
      pushLive({ x: wx - mx / nz, y: wy - my / nz, z: nz })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [locked, pushLive])

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (locked) return
    const t = e.target as HTMLElement
    if (t.closest('[data-pin]')) return
    if (e.button !== 0) return

    /* 双击才拖板：第一次按下只记录，不开始平移 */
    if (panOnDoubleClick) {
      const now = performance.now()
      const prev = lastDownRef.current
      const isDouble =
        !!prev &&
        now - prev.t < 360 &&
        Math.abs(e.clientX - prev.x) < 12 &&
        Math.abs(e.clientY - prev.y) < 12
      lastDownRef.current = { t: now, x: e.clientX, y: e.clientY }
      if (!isDouble) return
      lastDownRef.current = null
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      cx: camRef.current.x,
      cy: camRef.current.y,
      cz: camRef.current.z,
    }
    setDragging(true)
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const z = d.cz
    pushLive({ x: d.cx - (e.clientX - d.x) / z, y: d.cy - (e.clientY - d.y) / z, z })
  }

  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.id === e.pointerId) {
      drag.current = null
      setDragging(false)
    }
  }

  return (
    <div
      ref={hostRef}
      className={
        'canvas' + (dragging ? ' is-dragging' : '') + (locked ? ' is-locked' : '')
      }
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      <div
        ref={worldRef}
        className={'world' + (smooth ? ' is-smooth' : '')}
        style={
          {
            transform: `translate(${vp.w / 2 + offsetX - camera.x * camera.z}px, ${
              vp.h / 2 - camera.y * camera.z
            }px) scale(${camera.z})`,
            /* 手柄按这个值换算成屏幕恒定大小 */
            ['--camz' as string]: String(camera.z),
          } as CSSProperties
        }
      >
        {children}
      </div>
      <div className="vignette" />
    </div>
  )
}
