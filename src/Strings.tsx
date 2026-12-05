import { useMemo, useState } from 'react'
import type { Anchor, Pinned, Relation } from './types'
import { RELATION_COLOR, RELATION_LABEL } from './kindMeta'

type Props = {
  pins: Pinned[]
  relations: Relation[]
  /** 导演轨当前步点名要亮的线；为 undefined 表示全部正常显示 */
  lit?: Set<string> | null
  /** 只画这些（用于在聚光罩之上再补一层，让点亮的线不被压暗） */
  only?: Set<string>
  labels?: boolean
  /** 聚焦某一块时把其余连线压暗 */
  dim?: boolean
  selectedId?: string | null
  onSelect?: (relId: string) => void
  /** AI 建议的线：画成虚线，等用户逐条采用 */
  previewIds?: Set<string>
  /** 点标签就地改字 */
  onEditLabel?: (relId: string, text: string) => void
}

type Pt = { x: number; y: number }

const center = (p: Pinned): Pt => ({
  x: p.placement.x + p.placement.w / 2,
  y: p.placement.y + p.placement.h / 2,
})

const qPoint = (a: Pt, c: Pt, b: Pt, t: number): Pt => {
  const u = 1 - t
  return {
    x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
    y: u * u * a.y + 2 * u * t * c.y + t * t * b.y,
  }
}

/** 标签别压在卡片上 —— 沿曲线找一个空位 */
function labelSpot(a: Pt, c: Pt, b: Pt, pins: Pinned[]): Pt {
  const busy = (p: Pt) =>
    pins.some(
      (pin) =>
        p.x > pin.placement.x - 58 &&
        p.x < pin.placement.x + pin.placement.w + 58 &&
        p.y > pin.placement.y - 14 &&
        p.y < pin.placement.y + pin.placement.h + 14,
    )
  for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.22, 0.78]) {
    const p = qPoint(a, c, b, t)
    const shifted = { x: p.x, y: p.y + 13 }
    if (!busy(shifted)) return shifted
  }
  const p = qPoint(a, c, b, 0.5)
  return { x: p.x, y: p.y + 13 }
}

/** 锚点优先（连到元素内部某一段），否则取朝对方向的边框交点 */
function anchorPoint(p: Pinned, a: Anchor | undefined, toward: Pt): Pt {
  const { x, y, w, h } = p.placement
  if (a?.rect) {
    const [nx, ny, nw, nh] = a.rect
    return { x: x + (nx + nw / 2) * w, y: y + (ny + nh / 2) * h }
  }
  const c = center(p)
  const dx = toward.x - c.x
  const dy = toward.y - c.y
  if (dx === 0 && dy === 0) return c
  const sx = dx === 0 ? Number.POSITIVE_INFINITY : w / 2 / Math.abs(dx)
  const sy = dy === 0 ? Number.POSITIVE_INFINITY : h / 2 / Math.abs(dy)
  const s = Math.min(sx, sy)
  return { x: c.x + dx * s, y: c.y + dy * s }
}

/** 一条线在画面上的「中点」——选择工具条和标签都用它，避免压在卡片上 */
export function relationMid(pins: Pinned[], rel: Relation): Pt | null {
  const byId = new Map(pins.map((p) => [p.id, p]))
  const pa = byId.get(rel.fromPin)
  const pb = byId.get(rel.toPin)
  if (!pa || !pb) return null
  const a0 = center(pa)
  const b0 = center(pb)
  const a = anchorPoint(pa, rel.fromAnchor, b0)
  const b = anchorPoint(pb, rel.toAnchor, a0)
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy) || 1
  const sag = Math.min(72, 0.07 * len) + 10
  const sway = (((rel.id.charCodeAt(rel.id.length - 1) || 5) % 5) - 2) * 6
  const nx = -dy / len
  const ny = dx / len
  const c: Pt = {
    x: (a.x + b.x) / 2 + nx * sway,
    y: (a.y + b.y) / 2 + ny * sway + sag,
  }
  return labelSpot(a, c, b, pins)
}

type Piece = {
  rel: Relation
  a: Pt
  b: Pt
  c: Pt
  color: string
  mid: Pt
}

export default function Strings({
  pins,
  relations,
  lit,
  only,
  labels = true,
  dim,
  selectedId,
  onSelect,
  previewIds,
  onEditLabel,
}: Props) {
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const { pieces, bounds } = useMemo(() => {
    const byId = new Map(pins.map((p) => [p.id, p]))
    const out: Piece[] = []
    for (const rel of relations) {
      if (only && !only.has(rel.id)) continue
      const pa = byId.get(rel.fromPin)
      const pb = byId.get(rel.toPin)
      if (!pa || !pb) continue

      const a0 = center(pa)
      const b0 = center(pb)
      const a = anchorPoint(pa, rel.fromAnchor, b0)
      const b = anchorPoint(pb, rel.toAnchor, a0)

      const dx = b.x - a.x
      const dy = b.y - a.y
      const len = Math.hypot(dx, dy) || 1
      // 下垂 + 轻微侧向，模拟真实棉线；长距离要封顶，否则会拉成大弧
      const sag = Math.min(72, 0.07 * len) + 10
      const sway = (((rel.id.charCodeAt(rel.id.length - 1) || 5) % 5) - 2) * 6
      const nx = -dy / len
      const ny = dx / len
      const c: Pt = {
        x: (a.x + b.x) / 2 + nx * sway,
        y: (a.y + b.y) / 2 + ny * sway + sag,
      }
      const mid: Pt = labelSpot(a, c, b, pins)
      out.push({
        rel,
        a,
        b,
        c,
        mid,
        color: RELATION_COLOR[rel.kind],
      })
    }

    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (const p of pins) {
      x0 = Math.min(x0, p.placement.x)
      y0 = Math.min(y0, p.placement.y)
      x1 = Math.max(x1, p.placement.x + p.placement.w)
      y1 = Math.max(y1, p.placement.y + p.placement.h)
    }
    if (!Number.isFinite(x0)) {
      x0 = 0
      y0 = 0
      x1 = 1000
      y1 = 1000
    }
    return {
      pieces: out,
      bounds: { x: x0 - 400, y: y0 - 300, w: x1 - x0 + 800, h: y1 - y0 + 700 },
    }
  }, [pins, relations, only])

  return (
    <>
      <svg
        className={"strings" + (dim ? " is-dim" : "")}
        style={{
          left: bounds.x,
          top: bounds.y,
          width: bounds.w,
          height: bounds.h,
        }}
        viewBox={`${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`}
      >
        {pieces.map(({ rel, a, b, c, color }) => {
          const on = !lit || lit.has(rel.id)
          const d = `M ${a.x} ${a.y} Q ${c.x} ${c.y} ${b.x} ${b.y}`
          return (
            <g
              key={rel.id}
              className={
                'string' +
                (on ? '' : ' is-off') +
                (selectedId === rel.id ? ' is-selected' : '')
              }
            >
              {onSelect && (
                <path
                  d={d}
                  className="string-hit"
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    onSelect(rel.id)
                  }}
                />
              )}
              {/* 线宽不随缩放变化：缩到 50% 时 1.6px 会变成 0.8px，
                  在深绿板上等于看不见（只剩标签浮着） */}
              <path
                d={d}
                className="string-shadow"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={d}
                className="string-line"
                vectorEffect="non-scaling-stroke"
                style={{
                  stroke: color,
                  ...(previewIds?.has(rel.id)
                    ? { strokeDasharray: '9 7', opacity: 0.85 }
                    : null),
                }}
              />
              <circle cx={a.x} cy={a.y} r={4.5} fill={color} className="string-dot" />
              <circle cx={b.x} cy={b.y} r={4.5} fill={color} className="string-dot" />
              <circle cx={a.x} cy={a.y} r={1.8} fill="#1c1512" />
              <circle cx={b.x} cy={b.y} r={1.8} fill="#1c1512" />
            </g>
          )
        })}
      </svg>

      {labels && pieces.map(({ rel, mid, color }) => {
        /* 这行字已经变成粉笔字对象了（能拖、能改字体），不再画胶囊 */
        if (rel.labelChalkId) return null
        const on = !lit || lit.has(rel.id)
        if (editing === rel.id) {
          return (
            <input
              key={'lbl-' + rel.id}
              className="string-label-edit"
              style={{ left: mid.x, top: mid.y }}
              value={draft}
              autoFocus
              onChange={(e) => setDraft(e.target.value)}
              onPointerDown={(e) => e.stopPropagation()}
              onBlur={() => {
                onEditLabel?.(rel.id, draft.trim())
                setEditing(null)
              }}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter') {
                  onEditLabel?.(rel.id, draft.trim())
                  setEditing(null)
                }
                if (e.key === 'Escape') setEditing(null)
              }}
            />
          )
        }
        return (
          <div
            key={'lbl-' + rel.id}
            className={
              'string-label' +
              (on ? '' : ' is-off') +
              (dim ? ' is-dim' : '') +
              (onEditLabel ? ' is-editable' : '')
            }
            style={{ left: mid.x, top: mid.y, borderColor: color, color }}
            title={onEditLabel ? '点一下改这行字' : undefined}
            onPointerDown={(e) => {
              if (!onEditLabel) return
              e.stopPropagation()
            }}
            onClick={(e) => {
              if (!onEditLabel) return
              e.stopPropagation()
              setDraft(rel.label ?? RELATION_LABEL[rel.kind])
              setEditing(rel.id)
            }}
          >
            {rel.label ?? RELATION_LABEL[rel.kind]}
          </div>
        )
      })}
    </>
  )
}
