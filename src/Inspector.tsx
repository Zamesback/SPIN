import type { Evidence } from './types'
import { withBase } from './capture'
import { KIND_COLOR, KIND_GLYPH, KIND_LABEL } from './kindMeta'

type Props = {
  evidence: Evidence | null
  onClose: () => void
  /** 这块证据当前钉在板上时，允许一键取下 */
  onRemove?: () => void
  /** 抓到的网页可以全屏打开 */
  onExpand?: () => void
}

export default function Inspector({
  evidence: e,
  onClose,
  onRemove,
  onExpand,
}: Props) {
  if (!e) return null
  return (
    <aside className="inspector">
      <header>
        <span className="ins-kind" style={{ color: KIND_COLOR[e.kind] }}>
          {KIND_GLYPH[e.kind]} {KIND_LABEL[e.kind]}
        </span>
        <button className="btn icon" onClick={onClose} aria-label="关闭">
          ✕
        </button>
      </header>

      <h2 className="ins-title">{e.source.title}</h2>

      <dl className="ins-meta">
        <div>
          <dt>来源</dt>
          <dd>{e.source.origin}</dd>
        </div>
        <div>
          <dt>发布</dt>
          <dd>{e.source.publishedAt}</dd>
        </div>
        <div>
          <dt>抓取</dt>
          <dd>
            {e.source.capturedAt} · {e.source.capturedBy}
          </dd>
        </div>
        {e.source.fidelity && (
          <div>
            <dt>保真</dt>
            <dd>{e.source.fidelity}</dd>
          </div>
        )}
        <div>
          <dt>指纹</dt>
          <dd className="mono">{e.asset.hash}</dd>
        </div>
      </dl>

      {e.source.url && <div className="ins-url">{e.source.url}</div>}

      {e.extracted?.quote && (
        <blockquote className="ins-quote">{e.extracted.quote}</blockquote>
      )}

      {e.captured?.html ? (
        <>
          <div className="ins-live">
            <iframe
              sandbox=""
              title={e.source.title}
              srcDoc={withBase(e.captured.html, e.source.url)}
            />
          </div>
          <button className="ins-expand" onClick={onExpand}>
            ⤢ 全屏打开（可滚动 / 可点击）
          </button>
        </>
      ) : e.extracted?.text ? (
        <pre className="ins-body">{e.extracted.text}</pre>
      ) : (
        <div className="ins-placeholder">
          <div className="ins-ph-img" />
          <p>
            原件已冻结存档（{Math.round(e.asset.bytes / 1024)} KB）。
            <br />
            L2 阶段这里会渲染成可滚动 / 可翻页的原件副本。
          </p>
        </div>
      )}

      {onRemove && (
        <button className="ins-remove" onClick={onRemove}>
          从板上取下
        </button>
      )}

      <footer className="ins-foot">
        内容副本 + 溯源指针 + 抓取元数据 —— 三者缺一不可。
      </footer>
    </aside>
  )
}
