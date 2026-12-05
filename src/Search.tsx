import { useEffect, useMemo, useRef, useState } from 'react'
import type { Board, Evidence } from './types'
import { KIND_COLOR, KIND_GLYPH, KIND_LABEL } from './kindMeta'

/**
 * 全局搜索：在材料库里按标题 / 来源 / 网址 / 正文找东西，
 * 顺便告诉你它现在在哪几块板上。
 */
function haystack(e: Evidence): string {
  return [
    e.source.title,
    e.source.origin,
    e.source.domain ?? '',
    e.source.url ?? '',
    e.extracted?.text ?? '',
    e.extracted?.quote ?? '',
    e.file?.name ?? '',
  ]
    .join(' ')
    .toLowerCase()
}

export default function Search({
  library,
  boards,
  currentId,
  onPick,
  onClose,
}: {
  library: Evidence[]
  boards: Board[]
  currentId: string | null
  onPick: (evidenceId: string) => void
  onClose: () => void
}) {
  const [q, setQ] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    inputRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const index = useMemo(
    () => library.map((e) => ({ e, text: haystack(e) })),
    [library],
  )

  const hits = useMemo(() => {
    const k = q.trim().toLowerCase()
    if (!k) return []
    const words = k.split(/\s+/).filter(Boolean)
    return index
      .filter(({ text }) => words.every((w) => text.includes(w)))
      .slice(0, 40)
      .map(({ e }) => e)
  }, [q, index])

  const boardsOf = (id: string) =>
    boards.filter((b) => b.pins.some((p) => p.evidenceId === id))

  return (
    <>
      <div className="menu-veil" style={{ zIndex: 2400 }} onClick={onClose} />
      <div className="search-panel">
        <div className="sp-bar">
          <span className="sp-glyph">⌕</span>
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜材料：标题、来源、网址、正文…"
            spellCheck={false}
          />
          <span className="sp-count">
            {q.trim() ? `${hits.length} 条` : `${library.length} 份材料`}
          </span>
        </div>

        {q.trim() && hits.length === 0 && (
          <p className="sp-empty">没有匹配的材料</p>
        )}

        <div className="sp-list">
          {hits.map((e) => {
            const on = boardsOf(e.id)
            return (
              <button
                key={e.id}
                className="sp-row"
                onClick={() => {
                  onPick(e.id)
                  onClose()
                }}
              >
                <span className="sp-kind" style={{ color: KIND_COLOR[e.kind] }}>
                  {KIND_GLYPH[e.kind]}
                </span>
                <span className="sp-main">
                  <span className="sp-title">{e.source.title}</span>
                  <span className="sp-meta">
                    {KIND_LABEL[e.kind]} · {e.source.origin}
                    {on.length
                      ? ` · 在 ${on.map((b) => (b.id === currentId ? '本板' : b.title)).join('、')}`
                      : ' · 未上板'}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </>
  )
}
