import type { Annotation } from './types'

/**
 * 画在我们的 DOM 里的一层荧光笔。
 * rects 是归一化的，所以父容器多大都对得上。
 */
export default function HighlightOverlay({
  list,
  onPick,
}: {
  list: Annotation[]
  onPick?: (id: string) => void
}) {
  if (!list.length) return null
  return (
    <div className="hl-layer">
      {list.map((a) =>
        a.rects.map((r, i) => (
          <span
            key={a.id + ':' + i}
            className={'hl hl--' + a.color}
            style={{
              left: `${r[0] * 100}%`,
              top: `${r[1] * 100}%`,
              width: `${(r[2] - r[0]) * 100}%`,
              height: `${(r[3] - r[1]) * 100}%`,
            }}
            title={a.text ? a.text.slice(0, 80) : '点一下删掉'}
            onClick={(e) => {
              e.stopPropagation()
              onPick?.(a.id)
            }}
          />
        )),
      )}
    </div>
  )
}
