import type { Evidence, EvidenceKind } from './types'
import { hashBuffer, idbRef, putAsset } from './assets'
import { docxText, pptxText } from './officeText'

const MAX_BYTES = 40 * 1024 * 1024

const EXT_KIND: Record<string, EvidenceKind> = {
  pdf: 'pdf',
  md: 'markdown',
  markdown: 'markdown',
  txt: 'markdown',
  docx: 'office',
  pptx: 'office',
  html: 'web',
  htm: 'web',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
  avif: 'image',
  svg: 'image',
}

const MIME_OF: Record<string, string> = {
  pdf: 'application/pdf',
  md: 'text/markdown',
  markdown: 'text/markdown',
  txt: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  html: 'text/html',
  htm: 'text/html',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
}

const extOf = (name: string) => {
  const i = name.lastIndexOf('.')
  return i >= 0 ? name.slice(i + 1).toLowerCase() : ''
}

export function kindOfFile(file: File): EvidenceKind | null {
  const byExt = EXT_KIND[extOf(file.name)]
  if (byExt) return byExt
  if (file.type === 'application/pdf') return 'pdf'
  if (file.type.startsWith('image/')) return 'image'
  if (file.type.startsWith('text/')) return 'markdown'
  return null
}

const today = () => new Date().toISOString().slice(0, 10)
const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ')

/** 把一个本地文件变成一条证据：原件进 IndexedDB，元数据进 Board/Evidence */
export async function evidenceFromFile(file: File): Promise<Evidence | null> {
  const kind = kindOfFile(file)
  if (!kind) return null
  if (file.size > MAX_BYTES) throw new Error(`${file.name} 太大（上限 40MB）`)

  const buf = await file.arrayBuffer()
  const hash = await hashBuffer(buf)
  const mime = file.type || MIME_OF[extOf(file.name)] || 'application/octet-stream'
  await putAsset(hash, new Blob([buf], { type: mime }))

  const id = 'f-' + hash
  const base = file.name.replace(/\.[^.]+$/, '')
  const ext = extOf(file.name)
  const meta =
    kind === 'pdf'
      ? 'PDF'
      : kind === 'office'
        ? ext === 'pptx'
          ? 'PPTX'
          : 'DOCX'
        : kind === 'image'
          ? 'IMAGE'
          : ext === 'html' || ext === 'htm'
            ? 'HTML'
            : 'MARKDOWN'

  const ev: Evidence = {
    id,
    kind,
    asset: { ref: idbRef(hash), mime, bytes: file.size, hash },
    source: {
      title: base || file.name,
      origin: '本地文件',
      publishedAt: today(),
      capturedAt: now(),
      capturedBy: 'upload',
      fidelity: 'L2',
    },
    createdAt: new Date().toISOString(),
    file: { name: file.name, mime, size: file.size, label: meta },
  }

  /* markdown / txt 的正文很小，直接存进快照，不用每次都读 IndexedDB */
  if (kind === 'markdown') {
    const text = await file.text()
    ev.extracted = { text: text.slice(0, 120_000), quote: firstLine(text) }
  }
  /* 本地 HTML：整篇塞进 captured.html，卡片用 LiveFrame 渲染 */
  if (kind === 'web' && (ext === 'html' || ext === 'htm')) {
    const text = await file.text()
    ev.captured = { html: text }
    ev.source.origin = '本地网页'
    ev.extracted = {
      text: text
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, '\n')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 1)
        .join('\n')
        .slice(0, 120_000),
    }
  }
  /* Word / PPT：必须当场把正文抠出来。
     以前只存原件不抽正文，于是卡片只有标题、AI 也读不到任何东西。 */
  if (kind === 'office') {
    try {
      const text =
        ext === 'pptx' ? await pptxText(buf) : await docxText(buf)
      if (text.trim()) {
        ev.extracted = {
          text,
          quote: firstLine(text),
          pages: (text.match(/【第 \d+ 页】/g) ?? []).length || undefined,
        }
      } else {
        ev.extracted = {
          text: '',
          quote: '（这份文件里没有可提取的文字，可能是扫描件或图片型幻灯片）',
        }
      }
    } catch {
      ev.extracted = { text: '', quote: '（这个文件读不出来，试试另存为 .docx / .pptx）' }
    }
  }
  return ev
}

function firstLine(text: string): string | undefined {
  for (const raw of text.split('\n')) {
    const line = raw.replace(/^#+\s*/, '').trim()
    if (line) return line.slice(0, 90)
  }
  return undefined
}

export async function evidenceFromFiles(
  files: FileList | File[],
): Promise<{ added: Evidence[]; skipped: string[]; errors: string[] }> {
  const added: Evidence[] = []
  const skipped: string[] = []
  const errors: string[] = []
  for (const file of Array.from(files)) {
    try {
      const ev = await evidenceFromFile(file)
      if (ev) added.push(ev)
      else skipped.push(file.name)
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err))
    }
  }
  return { added, skipped, errors }
}
