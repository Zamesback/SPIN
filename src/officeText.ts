/**
 * 从 OOXML（.docx / .pptx）里抠纯文本。
 *
 * 不引新依赖：这两个格式就是 zip，正文分别在 word/document.xml 和
 * ppt/slides/slideN.xml 里，用 JSZip 拆开 → DOMParser → 取文字节点。
 * 目的不是排版还原（那个交给 DocxView/DocView），而是让 AI 读得到、卡片有摘要。
 */

import JSZip from 'jszip'

const NS_W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main'

const clip = (s: string, max = 120_000) =>
  s.length > max ? s.slice(0, max) + '\n\n（以下略）' : s

export async function docxText(buf: ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(buf)
  const file = zip.file('word/document.xml')
  if (!file) return ''
  const xml = await file.async('string')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')

  const out: string[] = []
  /* 按段落收集：w:p 里的 w:t 拼起来 */
  const paras = doc.getElementsByTagNameNS(NS_W, 'p')
  for (let i = 0; i < paras.length; i++) {
    const p = paras[i]
    const runs = p.getElementsByTagNameNS(NS_W, 't')
    let line = ''
    for (let k = 0; k < runs.length; k++) line += runs[k].textContent ?? ''
    line = line.trim()
    if (line) out.push(line)
  }
  /* 表格里的文字在 w:p 里也会被上面抓到，不必单独处理 */
  return clip(out.join('\n'))
}

export async function pptxText(buf: ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(buf)
  const slides = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => {
      const na = Number(a.match(/(\d+)/)?.[1] ?? 0)
      const nb = Number(b.match(/(\d+)/)?.[1] ?? 0)
      return na - nb
    })
  if (!slides.length) return ''

  const out: string[] = []
  for (let i = 0; i < slides.length; i++) {
    const xml = await zip.file(slides[i])!.async('string')
    const doc = new DOMParser().parseFromString(xml, 'application/xml')
    const ts = doc.getElementsByTagNameNS(NS_A, 't')
    const lines: string[] = []
    for (let k = 0; k < ts.length; k++) {
      const t = (ts[k].textContent ?? '').trim()
      if (t) lines.push(t)
    }
    if (lines.length) out.push(`【第 ${i + 1} 页】\n${lines.join('\n')}`)
  }
  return clip(out.join('\n\n'))
}

export async function pdfPageCount(buf: ArrayBuffer): Promise<number> {
  try {
    const zip = await JSZip.loadAsync(buf)
    void zip
  } catch {
    /* ignore */
  }
  return 0
}
