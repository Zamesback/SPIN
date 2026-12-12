import { useEffect, useRef, useState } from 'react'
import type { AiAction } from './ai'

export interface ChatMsg {
  role: 'user' | 'assistant'
  content: string
  actions?: AiAction[]
  done?: string[]
}

export default function ChatPanel({
  messages,
  busy,
  error,
  onSend,
  onClose,
}: {
  messages: ChatMsg[]
  busy: boolean
  error: string | null
  onSend: (text: string) => void
  onClose: () => void
}) {
  const [text, setText] = useState('')
  const listRef = useRef<HTMLDivElement | null>(null)
  /* 自由摆放 + 改大小：位置和尺寸都记在本地 */
  const box = useRef<HTMLDivElement | null>(null)
  const [geom, setGeom] = useState(() => {
    try {
      const raw = localStorage.getItem('spin.chat.geom')
      if (raw) return JSON.parse(raw) as { x: number; y: number; w: number; h: number }
    } catch {
      /* ignore */
    }
    const w = 400
    const h = Math.min(560, Math.round(window.innerHeight * 0.6))
    return {
      x: Math.max(16, window.innerWidth - w - 320),
      y: Math.max(70, window.innerHeight - h - 90),
      w,
      h,
    }
  })
  const saveGeom = (g: { x: number; y: number; w: number; h: number }) => {
    setGeom(g)
    try {
      localStorage.setItem('spin.chat.geom', JSON.stringify(g))
    } catch {
      /* ignore */
    }
  }
  const dragRef = useRef<{ dx: number; dy: number } | null>(null)
  const sizeRef = useRef<{ sx: number; sy: number; w: number; h: number } | null>(
    null,
  )

  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, busy])

  /* 等待计时：让"没反应"变成"在等第几秒" */
  const [waited, setWaited] = useState(0)
  useEffect(() => {
    if (!busy) {
      setWaited(0)
      return
    }
    const t0 = Date.now()
    const id = window.setInterval(() => setWaited(Math.round((Date.now() - t0) / 1000)), 1000)
    return () => window.clearInterval(id)
  }, [busy])

  const send = () => {
    const t = text.trim()
    if (!t || busy) return
    setText('')
    onSend(t)
  }

  return (
    <div
      className="chat"
      ref={box}
      style={{
        left: geom.x,
        top: geom.y,
        width: geom.w,
        height: geom.h,
        right: 'auto',
        bottom: 'auto',
        maxHeight: 'none',
      }}
    >
      <header
        className="chat-head"
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return
          e.currentTarget.setPointerCapture(e.pointerId)
          dragRef.current = { dx: e.clientX - geom.x, dy: e.clientY - geom.y }
        }}
        onPointerMove={(e) => {
          const d = dragRef.current
          if (!d) return
          const x = Math.min(
            window.innerWidth - 200,
            Math.max(0, e.clientX - d.dx),
          )
          const y = Math.min(
            window.innerHeight - 80,
            Math.max(0, e.clientY - d.dy),
          )
          saveGeom({ ...geom, x, y })
        }}
        onPointerUp={(e) => {
          dragRef.current = null
          e.currentTarget.releasePointerCapture?.(e.pointerId)
        }}
      >
        <span className="chat-title">问 AI</span>
        <button className="chat-x" onClick={onClose} title="收起">
          ×
        </button>
      </header>

      <div className="chat-list" ref={listRef}>
        {messages.length === 0 && (
          <p className="chat-hint">
            可以问板上的事，也可以让它动手：
            <br />「这几份材料有什么矛盾」
            <br />「把材料库里的审计报告钉到板上」
            <br />「帮我加一张贴纸，写：结论待补充」
          </p>
        )}
        {messages.map((m, i) => (
          <div key={i} className={'chat-msg is-' + m.role}>
            <div className="chat-body">{m.content}</div>
            {m.actions && m.actions.length > 0 && (
              <ul className="chat-acts">
                {m.actions.map((a, k) => (
                  <li key={k}>
                    <span className="ca-type">
                      {a.type === 'sticky'
                        ? '贴纸'
                        : a.type === 'link'
                          ? '链接'
                          : '钉上板'}
                    </span>
                    {m.done?.[k] ?? (a.text || a.title || a.url || '')}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
        {busy && (
          <div className="chat-msg is-assistant is-busy">
            思考中… {waited > 0 ? `${waited}s` : ''}
            {waited >= 25 && (
              <span className="chat-wait-hint">
                （复杂问题/带搜索会比较慢，最多等 3 分钟）
              </span>
            )}
          </div>
        )}
        {error && <p className="chat-err">{error}</p>}
      </div>

      <div className="chat-input">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="问点什么，或者让它往板上加东西…"
          rows={2}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              send()
            }
          }}
        />
        <button onClick={send} disabled={busy || !text.trim()}>
          发送
        </button>
      </div>
      <div
        className="chat-grip"
        title="拖动调整大小"
        onPointerDown={(e) => {
          e.stopPropagation()
          e.currentTarget.setPointerCapture(e.pointerId)
          sizeRef.current = {
            sx: e.clientX,
            sy: e.clientY,
            w: geom.w,
            h: geom.h,
          }
        }}
        onPointerMove={(e) => {
          const s = sizeRef.current
          if (!s) return
          saveGeom({
            ...geom,
            w: Math.max(300, Math.min(720, s.w + (e.clientX - s.sx))),
            h: Math.max(280, Math.min(window.innerHeight - 120, s.h + (e.clientY - s.sy))),
          })
        }}
        onPointerUp={(e) => {
          sizeRef.current = null
          e.currentTarget.releasePointerCapture?.(e.pointerId)
        }}
      />
    </div>
  )
}
