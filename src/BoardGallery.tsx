import { useMemo } from 'react'
import type { Board, Evidence } from './types'
import { KIND_COLOR } from './kindMeta'

/** 用板上的真实布局画一张极小预览 */
function Preview({ board }: { board: Board }) {
  const box = useMemo(() => {
    if (!board.pins.length) return null
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (const p of board.pins) {
      x0 = Math.min(x0, p.placement.x)
      y0 = Math.min(y0, p.placement.y)
      x1 = Math.max(x1, p.placement.x + p.placement.w)
      y1 = Math.max(y1, p.placement.y + p.placement.h)
    }
    return { x0, y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) }
  }, [board.pins])

  if (!box) return <div className="bg-preview is-empty">空板</div>

  const scale = Math.min(300 / box.w, 170 / box.h)
  return (
    <div className="bg-preview">
      {board.pins.map((p) => {
        const ev = p.evidenceId
        const kind =
          (p as unknown as { kind?: string }).kind ??
          undefined
        void ev
        void kind
        return (
          <span
            key={p.id}
            className="bg-paper"
            style={{
              left: (p.placement.x - box.x0) * scale,
              top: (p.placement.y - box.y0) * scale,
              width: Math.max(5, p.placement.w * scale),
              height: Math.max(6, p.placement.h * scale),
              transform: `rotate(${p.placement.rotation * 0.4}deg)`,
            }}
          />
        )
      })}
    </div>
  )
}

export default function BoardGallery({
  boards,
  currentId,
  evMap,
  onOpen,
  onNew,
  onDelete,
  onGoInbox,
}: {
  boards: Board[]
  currentId: string | null
  evMap: Map<string, Evidence>
  onOpen: (id: string) => void
  onNew: () => void
  onDelete: (id: string) => void
  onGoInbox: () => void
}) {
  return (
    <div className="gallery">
      <header className="gal-head">
        <div>
          <h1>我的板</h1>
          <p>一块板 = 一个项目。点开就进去。</p>
        </div>
        <button className="gal-inbox" onClick={onGoInbox}>
          收件箱
        </button>
      </header>

      {boards.length === 0 && (
        <div className="gal-empty">
          <p>还没有板。</p>
          <p className="gal-empty-sub">
            一块板 = 一个项目。新建之后，把文件拖进去或者点右上角「＋ 导入文件」。
          </p>
          <button onClick={onNew}>＋ 新建第一块板</button>
        </div>
      )}

      <div className="gal-grid">
        {boards.map((b) => {
          const kinds = b.pins
            .map((p) => evMap.get(p.evidenceId)?.kind)
            .filter(Boolean) as string[]
          const uniq = [...new Set(kinds)]
          return (
            <div
              key={b.id}
              className={'gal-card' + (b.id === currentId ? ' is-current' : '')}
              onClick={() => onOpen(b.id)}
            >
              <Preview board={b} />
              <div className="gal-body">
                <div className="gal-title">{b.title}</div>
                <div className="gal-meta">
                  {b.pins.length} 块证据
                  {b.relations.length ? ` · ${b.relations.length} 条连线` : ''}
                  {b.tracks.length ? ` · ${b.tracks.length} 个脚本` : ''}
                </div>
                <div className="gal-kinds">
                  {uniq.slice(0, 6).map((k) => (
                    <i
                      key={k}
                      style={{ background: KIND_COLOR[k as keyof typeof KIND_COLOR] }}
                    />
                  ))}
                  {b.summary.length > 0 && (
                    <span className="gal-dot-n">{b.summary.length} 条要点</span>
                  )}
                </div>
              </div>
              <button
                className="gal-del"
                title="删除这块板"
                onClick={(e) => {
                  e.stopPropagation()
                  onDelete(b.id)
                }}
              >
                ×
              </button>
            </div>
          )
        })}

        <button className="gal-new" onClick={onNew}>
          <span>＋</span>
          新建一块板
        </button>
      </div>
    </div>
  )
}
