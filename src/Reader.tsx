import { useEffect } from 'react'
import type { Evidence } from './types'
import { withBase } from './capture'

type Props = {
  evidence: Evidence | null
  onClose: () => void
}

/** 全屏看一条抓到的网页：真的能滚、能点，只是不让它跑脚本 */
export default function Reader({ evidence, onClose }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  if (!evidence?.captured?.html) return null

  return (
    <div className="reader" onPointerDown={onClose}>
      <div className="reader-top">
        <span className="rd-title">{evidence.source.title}</span>
        <span className="rd-url">{evidence.source.url}</span>
        <button className="rd-close" onClick={onClose}>
          关闭 <kbd>Esc</kbd>
        </button>
      </div>
      <div className="reader-frame" onPointerDown={(e) => e.stopPropagation()}>
        <iframe
          className="reader-live"
          sandbox=""
          title={evidence.source.title}
          srcDoc={withBase(evidence.captured.html, evidence.source.url)}
        />
      </div>
    </div>
  )
}
