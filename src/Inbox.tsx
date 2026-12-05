import type { Evidence } from './types'
import { KIND_COLOR, KIND_GLYPH, KIND_LABEL } from './kindMeta'

type Props = {
  evidence: Evidence[]
  selected: Set<string>
  onToggle: (id: string) => void
  onSelectAll: () => void
  onSpread: () => void
  onPeek: (id: string) => void
  onDelete: (ids: string[]) => void
}

export default function Inbox({
  evidence,
  selected,
  onToggle,
  onSelectAll,
  onSpread,
  onPeek,
  onDelete,
}: Props) {
  /* 只数当前真有的：选择集里可能残留已不存在的 id */
  const selCount = evidence.filter((e) => selected.has(e.id)).length
  const all = evidence.length > 0 && selCount === evidence.length

  return (
    <div className="inbox">
      <header className="inbox-head">
        <div>
          <h1>
            收件箱 <span className="count">{evidence.length}</span>
          </h1>
          <p className="hint">
            收集阶段不做任何决策 —— 只管进。时间和来源已经替你分好组了。
          </p>
        </div>
        <button className="btn ghost" onClick={onSelectAll}>
          {all ? '取消全选' : '全选'}
        </button>
      </header>

      <div className="inbox-grid">
        {evidence.map((e) => {
          const on = selected.has(e.id)
          return (
            <article
              key={e.id}
              className={'iv' + (on ? ' is-on' : '')}
              onClick={() => onToggle(e.id)}
            >
              <div className="iv-top">
                <span className="iv-kind" style={{ color: KIND_COLOR[e.kind] }}>
                  {KIND_GLYPH[e.kind]}
                </span>
                <span className="iv-klabel">{KIND_LABEL[e.kind]}</span>
                <span className="iv-origin">{e.source.origin}</span>
                <span className="iv-date">{e.source.publishedAt}</span>
                <span className={'iv-check' + (on ? ' on' : '')} />
              </div>
              <h3 className="iv-title">{e.source.title}</h3>
              {e.extracted?.quote && <p className="iv-quote">「{e.extracted.quote}」</p>}
              <div className="iv-foot">
                <span>{e.source.domain ?? e.source.origin}</span>
                {e.source.fidelity && <span className="iv-fid">{e.source.fidelity}</span>}
                <button
                  className="iv-peek"
                  onClick={(ev) => {
                    ev.stopPropagation()
                    onPeek(e.id)
                  }}
                >
                  打开
                </button>
                <button
                  className="iv-del"
                  title="从库里删掉"
                  onClick={(ev) => {
                    ev.stopPropagation()
                    onDelete([e.id])
                  }}
                >
                  删除
                </button>
              </div>
            </article>
          )
        })}
      </div>

      <div className="inbox-bar">
        <div className="inbox-bar-l">
          已选 <b>{selCount}</b> / {evidence.length}
          <span className="sep" />
          <span className="muted">摊开会按时间铺开，按类型分道</span>
        </div>
        <button
          className="btn ghost danger"
          disabled={!selCount}
          onClick={() =>
            onDelete(evidence.filter((e) => selected.has(e.id)).map((e) => e.id))
          }
        >
          删除所选（{selCount}）
        </button>
        <button className="btn primary" disabled={!selCount} onClick={onSpread}>
          一拍摊开 →
        </button>
      </div>
    </div>
  )
}
