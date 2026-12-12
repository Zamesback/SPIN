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
  // 现在 Esc 也是"提交并退出"，onCancel 仅保留接口兼容

  onMove,
  onStyle,
  interactive,
}: Props) {
  const [draft, setDraft] = useState('')
  /* 拖动时不走 React 状态（每帧 commit 会卡）；
     直接改元素位置，松手才真正写进数据。 */
  const dragRef = useRef<{
    id: string
    el: HTMLElement
    startX: number
    startY: number
    origX: number
    origY: number
  } | null>(null)
  const ref = useRef<HTMLTextAreaElement | null>(null)

  void onCancel
  const editing = items.find((t) => t.id === editingId) ?? null

  useEffect(() => {
    if (!editing) return
    setDraft(editing.text)
    const id = window.setTimeout(() => {
      ref.current?.focus()
      autoGrow()
    }, 20)
    return () => window.clearTimeout(id)
  }, [editing])

  /** 输入框随内容长高，像 OneNote 那样撑开 */
  const autoGrow = () => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = el.scrollHeight + 'px'
  }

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
            onChange={(e) => {
              setDraft(e.target.value)
              autoGrow()
            }}
            onKeyDown={(e) => {
              /* 像 OneNote 的文本框：
                 Enter = 换行（默认行为，不拦）
                 Cmd/Ctrl + Enter = 结束编辑
                 Esc = 结束编辑（保留已输入内容） */
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                onCommit(t.id, draft)
              } else if (e.key === 'Escape') {
                e.preventDefault()
                onCommit(t.id, draft)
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
              const el = e.currentTarget as HTMLElement
              el.setPointerCapture(e.pointerId)
              dragRef.current = {
                id: t.id,
                el,
                startX: e.clientX,
                startY: e.clientY,
                origX: t.x,
                origY: t.y,
              }
            }}
            onPointerMove={(e) => {
              const d = dragRef.current
              if (!d || d.id !== t.id) return
              /* 直接改位置：跟手，没有 React 重渲染的顿挫 */
              d.el.style.left = d.origX + (e.clientX - d.startX) + 'px'
              d.el.style.top = d.origY + (e.clientY - d.startY) + 'px'
            }}
            onPointerUp={(e) => {
              const d = dragRef.current
              dragRef.current = null
              ;(e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId)
              if (!d || !onMove) return
              const dx = e.clientX - d.startX
              const dy = e.clientY - d.startY
              if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
                onMove(d.id, d.origX + dx, d.origY + dy)
              }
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
