import { useEffect, useRef, useState } from 'react'
import { useAssetBlob } from './useAsset'
import type { Evidence } from './types'

/**
 * Word 卡片：用 docx-preview 渲染，**尽量保留原始版式**
 * （段落缩进、表格、图片、标题层级、字体）。
 *
 * 之前走 mammoth → 纯 HTML，样式全丢，出来就是一堆难看的字。
 */
export default function DocxView({
  e,
  deep,
}: {
  e: Evidence
  deep?: boolean
}) {
  const blob = useAssetBlob(e.asset.ref)
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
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
  }, [blob])

  if (error) {
    return <div className="pdf-note is-error">Word 渲染失败：{error}</div>
  }

  return (
    <div className={'docx-host' + (deep ? ' is-deep' : '')}>
      {loading && <div className="pdf-note">正在渲染 Word…</div>}
      <div ref={hostRef} className="docx-holder" />
    </div>
  )
}
