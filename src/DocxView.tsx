import { useEffect, useState } from 'react'
import LiveFrame from './LiveFrame'
import { useAssetBlob } from './useAsset'
import { docxDocument } from './docView'
import type { Evidence } from './types'

/** docx 在渲染时用 mammoth 转成 HTML，原件留在 IndexedDB */
export default function DocxView({ e, pinId }: { e: Evidence; pinId: string }) {
  const blob = useAssetBlob(e.asset.ref)
  const [doc, setDoc] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!blob) return
    let alive = true
    setDoc(null)
    setError(null)
    void docxDocument(blob, e.source.title, 'DOCX · 本地文件')
      .then((html) => {
        if (alive) setDoc(html)
      })
      .catch((err) => {
        if (alive) setError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      alive = false
    }
  }, [blob, e.source.title])

  if (error) return <div className="pdf-note is-error">docx 解析失败：{error}</div>
  if (!doc) return <div className="pdf-note">正在解析 docx…</div>
  return <LiveFrame doc={doc} title={e.source.title} pinId={pinId} trusted />
}
