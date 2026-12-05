import type { Evidence } from './types'
import { getAsset, hashOfRef } from './assets'

const MAX_CHARS = 14_000
const MAX_PDF_PAGES = 24

const clip = (t: string) => t.replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_CHARS)

function stripHtml(html: string): string {
  const tpl = document.createElement('template')
  tpl.innerHTML = html
  tpl.content.querySelectorAll('script,style,noscript').forEach((n) => n.remove())
  return (tpl.content.textContent || '').replace(/\s+\n/g, '\n')
}

async function pdfText(ref: string): Promise<string> {
  const hash = hashOfRef(ref)
  if (!hash) return ''
  const blob = await getAsset(hash)
  if (!blob) return ''
  const pdfjs = await import('pdfjs-dist')
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  const doc = await pdfjs.getDocument({ data: await blob.arrayBuffer() }).promise
  const out: string[] = []
  const n = Math.min(doc.numPages, MAX_PDF_PAGES)
  for (let i = 1; i <= n; i++) {
    const page = await doc.getPage(i)
    const tc = await page.getTextContent()
    let line = ''
    const parts: string[] = []
    for (const item of tc.items as { str?: string; hasEOL?: boolean }[]) {
      if (!item.str) continue
      line += item.str
      if (item.hasEOL) {
        parts.push(line)
        line = ''
      }
    }
    if (line) parts.push(line)
    out.push(`【第 ${i} 页】\n${parts.join('\n')}`)
    if (out.join('\n').length > MAX_CHARS) break
  }
  return clip(out.join('\n\n'))
}

async function docxText(ref: string): Promise<string> {
  const hash = hashOfRef(ref)
  if (!hash) return ''
  const blob = await getAsset(hash)
  if (!blob) return ''
  const mammoth = (await import('mammoth')).default
  const { value } = await mammoth.extractRawText({
    arrayBuffer: await blob.arrayBuffer(),
  })
  return clip(value)
}

/** 把一块证据变成可以喂给模型的纯文本 */
export async function extractText(e: Evidence): Promise<string> {
  switch (e.kind) {
    case 'markdown':
      return clip(e.extracted?.text ?? '')
    case 'office':
      return docxText(e.asset.ref)
    case 'pdf':
      return pdfText(e.asset.ref)
    case 'web':
      return clip(e.captured?.text ?? stripHtml(e.captured?.html ?? ''))
    case 'image':
      return ''
    default:
      return ''
  }
}

export const canSummarize = (e: Evidence): boolean => e.kind !== 'image'
