import { useState } from 'react'
import type { AiSummaryData } from './ai'

/** 打开后的第一页：AI 对这份材料的摘要 */
export default function SummaryPane({
  data,
  busy,
  error,
  onRun,
  noText,
  onAsk,
  title,
  model,
}: {
  data: AiSummaryData | null
  busy: boolean
  error: string | null
  onRun: () => void
  /** 这份材料没有可提取正文（试过了，别再自动重跑） */
  noText?: boolean
  /** 就这份材料追问；返回回答文本 */
  onAsk?: (q: string, history: { q: string; a: string }[]) => Promise<string>
  title: string
  model?: string
}) {
  const [q, setQ] = useState('')
  const [asking, setAsking] = useState(false)
  const [thread, setThread] = useState<{ q: string; a: string }[]>([])

  const ask = async () => {
    const text = q.trim()
    if (!text || asking || !onAsk) return
    setQ('')
    setAsking(true)
    try {
      const a = await onAsk(text, thread)
      setThread((t) => [...t, { q: text, a }])
    } catch (err) {
      setThread((t) => [...t, { q: text, a: '出错：' + (err as Error).message }])
    } finally {
      setAsking(false)
    }
  }
  return (
    <div className="summary-pane">
      <div className="sp-kicker">AI 摘要{model ? ` · ${model}` : ''}</div>
      <h2 className="sp-title">{title}</h2>

      {noText && !busy && (
        <p className="sp-note">
          这份材料只有网址、没有正文，AI 没法读。
          <br />
          想看摘要的话，用「打印 → 存 PDF」抓一次正文再拖进来；
          <button className="sp-retry" onClick={onRun}>
            也可以再试一次
          </button>
        </p>
      )}

      {busy && (
        <div className="sp-busy">
          <span className="sp-dot" />
          正在读这份材料…
        </div>
      )}

      {!busy && error && (
        <div className="sp-error">
          {error}
          <button className="sp-again" onClick={onRun}>
            重试
          </button>
        </div>
      )}

      {!busy && !error && !data && (
        <div className="sp-empty">
          <p>还没有摘要。点一下，让 AI 先把这份材料读一遍。</p>
          <button className="sp-run" onClick={onRun}>
            生成摘要
          </button>
        </div>
      )}

      {!busy && !error && data && (
        <>
          <p className="sp-summary">{data.summary}</p>
          {data.points.length > 0 && (
            <ul className="sp-points">
              {data.points.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          )}
          {data.holes.length > 0 && (
            <div className="sp-holes">
              <div className="sp-h">值得继续追</div>
              <ul>
                {data.holes.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="sp-foot">
            <span>{new Date(data.at).toLocaleString('zh-CN')}</span>
            <button className="sp-again" onClick={onRun} disabled={busy}>
              重新生成
            </button>
          </div>
        </>
      )}
      {onAsk && (
        <div className="sp-ask">
          {thread.map((t, i) => (
            <div key={i} className="sp-qa">
              <div className="sp-q">{t.q}</div>
              <div className="sp-a">{t.a}</div>
            </div>
          ))}
          <div className="sp-askrow">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="就这份材料追问一句…"
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void ask()
                }
              }}
            />
            <button onClick={() => void ask()} disabled={asking || !q.trim()}>
              {asking ? '…' : '问'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
