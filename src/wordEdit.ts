/**
 * Word 轻编辑：不内置文字处理器，而是把 docx 转成**可编辑的 HTML**，
 * 改完再转回 .docx。
 *
 * 走这条路的好处：
 * - 编辑直接用浏览器的 contenteditable，零自研编辑器
 * - 加粗/斜体/列表/表格/图片都能保住（导出时按语义标签重建）
 *
 * 明确会丢：页眉页脚、页码、分栏、文本框、艺术字、批注、修订。
 */

import {
  AlignmentType,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx'

const PT = 11
const HEADING: Record<string, (typeof HeadingLevel)[keyof typeof HeadingLevel]> = {
  H1: HeadingLevel.HEADING_1,
  H2: HeadingLevel.HEADING_2,
  H3: HeadingLevel.HEADING_3,
  H4: HeadingLevel.HEADING_4,
  H5: HeadingLevel.HEADING_5,
  H6: HeadingLevel.HEADING_6,
}

/** 把一段 inline HTML 拆成 TextRun（保留粗体/斜体/下划线） */
function runsOf(node: Node): TextRun[] {
  const out: TextRun[] = []
  const walk = (n: Node, st: { bold?: boolean; italics?: boolean; underline?: boolean }) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const t = n.textContent ?? ''
      if (!t) return
      out.push(
        new TextRun({
          text: t,
          bold: st.bold,
          italics: st.italics,
          underline: st.underline ? {} : undefined,
          size: PT * 2,
          font: '等线',
        }),
      )
      return
    }
    if (n.nodeType !== Node.ELEMENT_NODE) return
    const el = n as HTMLElement
    const tag = el.tagName
    if (tag === 'BR') {
      out.push(new TextRun({ break: 1 }))
      return
    }
    const next = {
      bold: st.bold || tag === 'STRONG' || tag === 'B',
      italics: st.italics || tag === 'EM' || tag === 'I',
      underline: st.underline || tag === 'U',
    }
    for (const c of Array.from(el.childNodes)) walk(c, next)
  }
  for (const c of Array.from(node.childNodes)) walk(c, {})
  return out
}

function para(el: HTMLElement): Paragraph {
  const tag = el.tagName
  const heading = HEADING[tag]
  const isLi = tag === 'LI'
  const isQuote = tag === 'BLOCKQUOTE'
  return new Paragraph({
    children: runsOf(el),
    ...(heading ? { heading } : {}),
    ...(isLi ? { bullet: { level: 0 } } : {}),
    ...(isQuote ? { indent: { left: 480 } } : {}),
    spacing: { after: 120, line: 320 },
    ...(isQuote ? { alignment: AlignmentType.LEFT } : {}),
  })
}

async function imagePara(el: HTMLElement): Promise<Paragraph | null> {
  const src = el.getAttribute('src') ?? ''
  if (!src.startsWith('data:')) return null
  try {
    const bin = atob(src.split(',')[1] ?? '')
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const mime = /data:([^;]+)/.exec(src)?.[1] ?? 'image/png'
    const ext = mime.includes('jpeg') ? 'jpg' : mime.split('/')[1] ?? 'png'
    return new Paragraph({
      children: [
        new ImageRun({
          data: bytes,
          type: ext as 'png' | 'jpg' | 'gif' | 'bmp',
          transformation: { width: 420, height: 280 },
        }),
      ],
    })
  } catch {
    return null
  }
}

async function tableOf(el: HTMLElement): Promise<Table> {
  const rows: TableRow[] = []
  for (const tr of Array.from(el.querySelectorAll('tr'))) {
    const cells: TableCell[] = []
    for (const td of Array.from(tr.children) as HTMLElement[]) {
      cells.push(
        new TableCell({
          children: [para(td)],
          width: { size: 100 / Math.max(1, tr.children.length), type: WidthType.PERCENTAGE },
        }),
      )
    }
    if (cells.length) rows.push(new TableRow({ children: cells }))
  }
  return new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } })
}

/** 可编辑 HTML → .docx 的 Blob */
export async function htmlToDocx(html: string): Promise<Blob> {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const body = doc.body
  const children: (Paragraph | Table)[] = []

  const walk = async (el: Element) => {
    const tag = el.tagName
    if (HEADING[tag] || ['P', 'LI', 'BLOCKQUOTE', 'PRE'].includes(tag)) {
      children.push(para(el as HTMLElement))
      return
    }
    if (tag === 'IMG') {
      const p = await imagePara(el as HTMLElement)
      if (p) children.push(p)
      return
    }
    if (tag === 'TABLE') {
      children.push(await tableOf(el as HTMLElement))
      return
    }
    if (tag === 'UL' || tag === 'OL') {
      for (const li of Array.from(el.children)) {
        if (li.tagName === 'LI') children.push(para(li as HTMLElement))
      }
      return
    }
    if (tag === 'HR') {
      children.push(new Paragraph({ text: '' }))
      return
    }
    for (const c of Array.from(el.children)) await walk(c)
  }

  for (const c of Array.from(body.children)) await walk(c)
  if (!children.length) children.push(new Paragraph({ text: '' }))

  const document = new Document({
    styles: {
      default: {
        document: { run: { font: '等线', size: PT * 2 } },
      },
    },
    sections: [{ children }],
  })
  return Packer.toBlob(document)
}

/** 下载 Blob 到本地 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}
