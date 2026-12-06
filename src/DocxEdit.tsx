import { useEffect, useRef, useState } from 'react'
import { useAssetBlob } from './useAsset'
import { htmlToDocx } from './wordEdit'
import { safeName, saveBlob } from './exportDoc'
import type { Evidence } from './types'

/**
 * Word 轻编辑：docx → mammoth 转 HTML → contenteditable 里改 → 存 HTML / 导出 .docx
 * 不做全功能排版，只保证"文字、标题、列表、加粗、表格、图片"能改能带走。
 */
export default function DocxEdit({
  e,
  onSave,
  onClose,
}: {
  e: Evidence
  onSave: (id: string, html: string) => void
  onClose: () => void
}) {
  const blob = useAssetBlob(e.asset.ref)
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!blob) return
    let alive = true
    void (async () => {
      try {
        const mammoth = await import('mammoth')
        const { value } = await mammoth.convertToHtml(
          { arrayBuffer: await blob.arrayBuffer() },
          {
            styleMap: [
              "p[style-name='Title'] => h1:fresh",
              "p[style-name='Heading 1'] => h1:fresh",
              "p[style-name='Heading 2'] => h2:fresh",
              "p[style-name='Heading 3'] => h3:fresh",
            ],
          },
        )
        if (!alive || !hostRef.current) return
        hostRef.current.innerHTML = value || '<p><br></p>'
        setReady(true)
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : String(err))
      }
    })()
    return () => {
      alive = false
    }
  }, [blob])

  const exec = (cmd: string, val?: string) => {
    hostRef.current?.focus()
    document.execCommand(cmd, false, val)
  }

  const save = () => {
    const html = hostRef.current?.innerHTML ?? ''
    onSave(e.id, html)
    onClose()
  }

  const exportDocx = async () => {
    if (!hostRef.current) return
    setBusy(true)
    try {
      const blobOut = await htmlToDocx(hostRef.current.innerHTML)
      const name = safeName(e.source.title, '文档')
      await saveBlob(blobOut, `${name}.docx`, [
        {
          description: 'Word 文档',
          accept: {
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
              ['.docx'],
          },
        },
      ])
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  if (error) return <div className="pdf-note is-error">Word 编辑失败：{error}</div>

  return (
    <div className="docx-edit">
      <div className="mde-bar">
        <button className="mde-save" onClick={save}>
          保存
        </button>
        <button onClick={onClose}>取消</button>
        <span className="mde-sep" />
        <button onClick={() => exec('bold')} title="加粗">
          <b>B</b>
        </button>
        <button onClick={() => exec('italic')} title="斜体">
          <i>I</i>
        </button>
        <button onClick={() => exec('underline')} title="下划线">
          <u>U</u>
        </button>
        <span className="mde-sep" />
        <button onClick={() => exec('formatBlock', 'h2')}>H2</button>
        <button onClick={() => exec('formatBlock', 'h3')}>H3</button>
        <button onClick={() => exec('formatBlock', 'p')}>正文</button>
        <button onClick={() => exec('insertUnorderedList')}>• 列表</button>
        <span className="mde-sep" />
        <button onClick={() => void exportDocx()} disabled={busy}>
          {busy ? '导出中…' : '导出 .docx'}
        </button>
        <span className="mde-meta">{ready ? '可直接改，像写文档一样' : '正在转换…'}</span>
      </div>
      <div
        ref={hostRef}
        className="docx-canvas"
        contentEditable
        suppressContentEditableWarning
        spellCheck={false}
        onPointerDown={(ev) => ev.stopPropagation()}
      />
    </div>
  )
}
