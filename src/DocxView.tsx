import { useEffect, useRef, useState } from 'react'
import { useAssetBlob } from './useAsset'
import type { Evidence } from './types'
import DocxEdit from './DocxEdit'
import { sanitizeHtml } from './docView'

/**
 * Word 卡片：用 docx-preview 渲染，尽量保留原始版式。
 * 编辑过之后库里存的是 HTML（`captured.html`），就直接渲染那份。
 *
 * ⚠️ 所有 hook 必须在任何 return 之前 —— 否则切换编辑态时
 * React 会报 "Rendered fewer hooks than expected"。
 */
export default function DocxView({
  e,
  deep,
  onSaveHtml,
}: {
  e: Evidence
  deep?: boolean
  onSaveHtml?: (id: string, html: string) => void
}) {
  const blob = useAssetBlob(e.asset.ref)
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const editedHtml = e.captured?.html ?? ''
  const showEdited = editedHtml.trim().length > 20

  useEffect(() => {
    /* 编辑态 / 已编辑态都不需要 docx-preview */
    if (editing || showEdited) return
    if (!blob) return
    let alive = true
    setLoading(true)
    setError(null)
    const host = hostRef.current
    if (host) host.innerHTML = ''
    if (!host) return

    void (async () => {
      try {
        const { renderAsync } = await import('docx-preview')
        await renderAsync(blob, host, undefined, {
          className: 'docx',
          inWrapper: true,
          ignoreWidth: false,
          ignoreHeight: false,
          ignoreFonts: false,
          breakPages: true,
          experimental: true,
          useBase64URL: true,
          renderHeaders: true,
          renderFooters: true,
          renderFootnotes: true,
        })
        if (alive) setLoading(false)
      } catch (err) {
        if (alive) {
          setError(err instanceof Error ? err.message : String(err))
          setLoading(false)
        }
      }
    })()

    return () => {
      alive = false
    }
  }, [blob, editing, showEdited])

  if (editing && onSaveHtml) {
    return (
      <DocxEdit e={e} onSave={onSaveHtml} onClose={() => setEditing(false)} />
    )
  }

  if (showEdited) {
    return (
      <div className="docx-host">
        <div
          className="read-md md-inline"
          dangerouslySetInnerHTML={{ __html: sanitizeHtml(editedHtml) }}
        />
        {deep && onSaveHtml && (
          <button
            className="view-toggle docx-editbtn"
            onPointerDown={(ev) => ev.stopPropagation()}
            onClick={() => setEditing(true)}
          >
            继续编辑
          </button>
        )}
      </div>
    )
  }

  if (error) {
    return <div className="pdf-note is-error">Word 渲染失败：{error}</div>
  }

  return (
    <div className={'docx-host' + (deep ? ' is-deep' : '')}>
      {deep && onSaveHtml && (
        <button
          className="view-toggle docx-editbtn"
          onPointerDown={(ev) => ev.stopPropagation()}
          onClick={() => setEditing(true)}
        >
          编辑文字
        </button>
      )}
      {loading && <div className="pdf-note">正在渲染 Word…</div>}
      <div ref={hostRef} className="docx-holder" />
    </div>
  )
}
