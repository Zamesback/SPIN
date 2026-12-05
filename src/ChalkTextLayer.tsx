import { useEffect, useRef, useState } from 'react'
import type { ChalkText } from './types'
import { CHALK_FONTS } from './fonts'

const FONT_OF = (id?: string) => {
  const f = CHALK_FONTS.find((x) => x.id === id) ?? CHALK_FONTS[0]
  return f.stack
}

type Props = {
  items: ChalkText[]
  editingId: string | null
  onStartEdit: (id: string) => void
  onCommit: (id: string, text: string) => void
  onCancel: (id: string) => void
  /** 拖动改位置 */
  onMove?: (id: string, x: number, y: number) => void
  /** 改字体 / 字号 / 加粗 */
  onStyle?: (
    id: string,
    patch: { font?: string; size?: number; weight?: number; rotate?: number },
  ) => void
  interactive: boolean
}

/** 打字的粉笔字：内容是可编辑文本，呈现成手写粉笔 */
export default function ChalkTextLayer({
  items,
  editingId,
  onStartEdit,
  onCommit,
  onCancel,
  onMove,
  onStyle,
  interactive,
}: Props) {
  const [draft, setDraft] = useState('')
  const dragRef = useRef<{ id: string; dx: number; dy: number } | null>(null)
  const ref = useRef<HTMLTextAreaElement | null>(null)

  const editing = items.find((t) => t.id === editingId) ?? null

  useEffect(() => {
    if (!editing) return
    setDraft(editing.text)
    const id = window.setTimeout(() => ref.current?.focus(), 20)
    return () => window.clearTimeout(id)
  }, [editing])

  return (
    <div className="chalk-text-layer">
      {items.map((t) =>
        t.id === editingId ? (
          <textarea
            key={t.id}
            ref={ref}
            className="chalk-input"
            style={{
              left: t.x,
              top: t.y,
              fontSize: t.size,
              color: t.color,
              transform: `rotate(${t.rotate}deg)`,
            }}
            value={draft}
            spellCheck={false}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                onCommit(t.id, draft)
              } else if (e.key === 'Escape') {
                e.preventDefault()
                onCancel(t.id)
              }
            }}
            onBlur={() => onCommit(t.id, draft)}
          />
        ) : (
          <div
            key={t.id}
            className="chalk-text is-object"
            style={{
              left: t.x,
              top: t.y,
              fontSize: t.size,
              color: t.color,
              fontFamily: FONT_OF(t.font),
              fontWeight: t.weight ?? 400,
              transform: `rotate(${t.rotate}deg)`,
              pointerEvents: interactive ? 'auto' : 'none',
            }}
            onPointerDown={(e) => {
              if (!onMove || !interactive) return
              e.stopPropagation()
              ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
              dragRef.current = {
                id: t.id,
                dx: e.clientX - t.x,
                dy: e.clientY - t.y,
              }
            }}
            onPointerMove={(e) => {
              const d = dragRef.current
              if (!d || d.id !== t.id || !onMove) return
              onMove(t.id, e.clientX - d.dx, e.clientY - d.dy)
            }}
            onPointerUp={(e) => {
              dragRef.current = null
              ;(e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId)
            }}
            onDoubleClick={(e) => {
              e.stopPropagation()
              onStartEdit(t.id)
            }}
          >
            {t.text}
            {interactive && onStyle && (
              <>
                <span
                  className="ct-grip"
                  title="拖动改大小"
                  onPointerDown={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    const s0 = t.size
                    const r0 = t.rotate
                    const sx = e.clientX
                    const sy = e.clientY
                    const move = (ev: PointerEvent) => {
                      const k = Math.max(
                        0.3,
                        Math.min(
                          3,
                          1 + (ev.clientX - sx + (ev.clientY - sy)) / 260,
                        ),
                      )
                      onStyle(t.id, { size: Math.round(s0 * k) })
                    }
                    const up = () => {
                      void r0
                      window.removeEventListener('pointermove', move)
                      window.removeEventListener('pointerup', up)
                    }
                    window.addEventListener('pointermove', move)
                    window.addEventListener('pointerup', up)
                  }}
                />
                <span
                  className="ct-rotgrip"
                  title="拖动旋转（双击归零）"
                  onPointerDown={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    const box = (e.currentTarget as HTMLElement).closest(
                      '.chalk-text',
                    ) as HTMLElement | null
                    if (!box) return
                    const r = box.getBoundingClientRect()
                    const cx = r.left + r.width / 2
                    const cy = r.top + r.height / 2
                    const start = Math.atan2(e.clientY - cy, e.clientX - cx)
                    const base = t.rotate
                    const move = (ev: PointerEvent) => {
                      const a = Math.atan2(ev.clientY - cy, ev.clientX - cx)
                      onStyle(t.id, {
                        rotate: base + ((a - start) * 180) / Math.PI,
                      })
                    }
                    const up = () => {
                      window.removeEventListener('pointermove', move)
                      window.removeEventListener('pointerup', up)
                    }
                    window.addEventListener('pointermove', move)
                    window.addEventListener('pointerup', up)
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    onStyle(t.id, { rotate: 0 })
                  }}
                />
              </>
            )}
            {interactive && onStyle && (
              <span
                className="ct-tools"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  title="逆时针转 8°"
                  onClick={() =>
                    onStyle(t.id, { rotate: Math.round(t.rotate - 8) })
                  }
                >
                  ⟲
                </button>
                <button
                  title="顺时针转 8°"
                  onClick={() =>
                    onStyle(t.id, { rotate: Math.round(t.rotate + 8) })
                  }
                >
                  ⟳
                </button>
                <button
                  title="换字体"
                  onClick={() => {
                    const order = CHALK_FONTS.map((f) => f.id)
                    const i = order.indexOf(t.font ?? order[0])
                    onStyle(t.id, { font: order[(i + 1) % order.length] })
                  }}
                >
                  字
                </button>
                <button
                  title="缩小"
                  onClick={() =>
                    onStyle(t.id, { size: Math.max(14, Math.round(t.size * 0.88)) })
                  }
                >
                  A−
                </button>
                <button
                  title="放大"
                  onClick={() =>
                    onStyle(t.id, { size: Math.min(120, Math.round(t.size * 1.14)) })
                  }
                >
                  A+
                </button>
                <button
                  title={t.weight && t.weight >= 700 ? '取消加粗' : '加粗'}
                  className={t.weight && t.weight >= 700 ? 'on' : ''}
                  onClick={() =>
                    onStyle(t.id, { weight: t.weight && t.weight >= 700 ? 400 : 700 })
                  }
                >
                  B
                </button>
              </span>
            )}
          </div>
        ),
      )}
    </div>
  )
}
